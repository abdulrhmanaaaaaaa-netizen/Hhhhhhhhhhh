import test from 'node:test';
import assert from 'node:assert/strict';

/* ------------------------- محاكي الشبكة ------------------------- */

const calls = [];
let routes = {};

function setRoutes(map) { routes = map; calls.length = 0; }

globalThis.fetch = async (url, options = {}) => {
  const href = typeof url === 'string' ? url : url.toString();
  calls.push({ href, options });
  for (const [pattern, handler] of Object.entries(routes)) {
    if (href.includes(pattern)) {
      const result = typeof handler === 'function' ? await handler(href, options) : handler;
      return new Response(JSON.stringify(result.body ?? result), {
        status: result.status ?? 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }
  return new Response(JSON.stringify({ error: `unmocked: ${href}` }), { status: 599 });
};

const { parseJsonReply, askText, AIError } = await import('../functions/_shared/ai.js');
const { requireUser } = await import('../functions/_shared/supabase.js');
const { onRequestPost: analyze } = await import('../functions/api/lesson/analyze.js');

/* --------------------------- الاختبارات --------------------------- */

test('parseJsonReply بيشيل أسوار الماركداون', () => {
  const parsed = parseJsonReply('```json\n{"title":"الخلية"}\n```');
  assert.equal(parsed.title, 'الخلية');
});

test('parseJsonReply بيستخرج JSON من وسط كلام', () => {
  const parsed = parseJsonReply('تمام، دي النتيجة: {"title":"الذرة"} وشكراً');
  assert.equal(parsed.title, 'الذرة');
});

test('parseJsonReply بيرجع null على نص مش JSON', () => {
  assert.equal(parseJsonReply('مفيش JSON هنا'), null);
});

test('askText بيرجع من Gemini لو نجح', async () => {
  setRoutes({ 'api.theresav.eu': { body: { status: true, result: 'رد Gemini' } } });
  const text = await askText('سؤال قصير');
  assert.equal(text, 'رد Gemini');
  assert.equal(calls.length, 1);
});

test('askText بينزل على Nox لو Gemini فشل', async () => {
  setRoutes({
    'api.theresav.eu': { status: 500, body: { status: false } },
    'nox.bmg-inc.web.id': { body: { response: 'رد Nox' } },
  });
  const text = await askText('سؤال قصير');
  assert.equal(text, 'رد Nox');
  assert.equal(calls.length, 2);
});

test('askText بينزل على Nezuko لو الاتنين فشلوا', async () => {
  setRoutes({
    'api.theresav.eu': { status: 500, body: { status: false } },
    'nox.bmg-inc.web.id': { status: 500, body: {} },
    'api.nezuko-wa.web.id': { body: { success: true, reply: 'رد Nezuko' } },
  });
  const text = await askText('سؤال قصير');
  assert.equal(text, 'رد Nezuko');
  assert.equal(calls.length, 3);
});

test('askText بيرمي خطأ لو الكل فشل', async () => {
  setRoutes({
    'api.theresav.eu': { status: 500, body: {} },
    'nox.bmg-inc.web.id': { status: 500, body: {} },
    'api.nezuko-wa.web.id': { status: 500, body: {} },
  });
  await assert.rejects(() => askText('سؤال'), AIError);
});

test('askText بيتخطى Gemini لو البرومبت طويل (حد الـ GET)', async () => {
  setRoutes({ 'nox.bmg-inc.web.id': { body: { response: 'رد Nox' } } });
  const long = 'ا'.repeat(4000);
  const text = await askText(long);
  assert.equal(text, 'رد Nox');
  assert.ok(!calls.some((c) => c.href.includes('theresav')), 'لازم يتخطى theresav');
});

test('requireUser بيرجع null من غير توكن', async () => {
  const request = new Request('http://x/api', { headers: {} });
  assert.equal(await requireUser(request, {}), null);
});

test('requireUser بيرجع المعرف مع توكن صالح', async () => {
  setRoutes({ '/auth/v1/user': { body: { id: 'user-1' } } });
  const request = new Request('http://x/api', { headers: { authorization: 'Bearer abc' } });
  const user = await requireUser(request, {});
  assert.equal(user.id, 'user-1');
});

test('analyze: نص بيرجع درس محفوظ وعدد المحاولات', async () => {
  setRoutes({
    '/auth/v1/user': { body: { id: 'user-1' } },
    '/rpc/consume_attempt': { body: 4 },
    'api.theresav.eu': { body: { status: true, result: JSON.stringify({ title: 'الخلية النباتية', subject: 'أحياء', summary: 'ملخص', deepExplanation: 'شرح' }) } },
    '/rest/v1/sada_lessons': { status: 201, body: [{ id: 'lesson-1', title: 'الخلية النباتية' }] },
  });

  const request = new Request('http://x/api/lesson/analyze', {
    method: 'POST',
    headers: { authorization: 'Bearer abc', 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'الخلية النباتية فيها جدار خلوي وغشاء ونواة وبلاستيدات خضراء' }),
  });

  const response = await analyze({ request, env: {} });
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.lesson.id, 'lesson-1');
  assert.equal(payload.attempts_left, 4);
});

test('analyze: بيرفض من غير توكن', async () => {
  setRoutes({});
  const request = new Request('http://x/api/lesson/analyze', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'نص طويل بما يكفي للتحليل هنا' }),
  });
  const response = await analyze({ request, env: {} });
  assert.equal(response.status, 401);
});

test('analyze: بيرفض لما المحاولات تخلص', async () => {
  setRoutes({
    '/auth/v1/user': { body: { id: 'user-1' } },
    '/rpc/consume_attempt': { body: 0 },
  });
  const request = new Request('http://x/api/lesson/analyze', {
    method: 'POST',
    headers: { authorization: 'Bearer abc', 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'نص طويل بما يكفي للتحليل هنا' }),
  });
  const response = await analyze({ request, env: {} });
  assert.equal(response.status, 429);
});

test('analyze: بيرفض النص القصير', async () => {
  setRoutes({
    '/auth/v1/user': { body: { id: 'user-1' } },
    '/rpc/consume_attempt': { body: 4 },
  });
  const request = new Request('http://x/api/lesson/analyze', {
    method: 'POST',
    headers: { authorization: 'Bearer abc', 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'قصير' }),
  });
  const response = await analyze({ request, env: {} });
  assert.equal(response.status, 400);
});
