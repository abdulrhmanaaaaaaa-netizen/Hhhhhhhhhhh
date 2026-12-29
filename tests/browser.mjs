// اختبار متصفح حقيقي: يعترض طلبات Supabase والـ API ويرد ببيانات وهمية،
// يصوّر كل شاشة، ويسحب نص الصفحة كتأكيد أنها رُسمت فعلًا.
//
//   1) node --experimental-default-type=module dev-server.mjs
//   2) google-chrome --headless=new --remote-debugging-port=9222 --no-sandbox about:blank &
//   3) node tests/browser.mjs

import { writeFile, mkdir } from 'node:fs/promises';

const CDP = process.env.CDP || 'http://127.0.0.1:9222';
const SITE = process.env.SITE || 'http://127.0.0.1:3000';
const OUT = process.env.OUT || '/tmp/shots';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const iso = (minutesAgo) => new Date(Date.now() - minutesAgo * 60000).toISOString();

const PROFILE = { id: 'user-1', display_name: 'حيدر', role: 'developer', xp: 340, streak: 6, daily_goal: 3, onboarding_done: true };
const LESSONS = [
  { id: 'lesson-1', title: 'الخلية النباتية', subject: 'أحياء', score: 88, created_at: iso(60 * 26) },
  { id: 'lesson-2', title: 'الذرة والروابط', subject: 'كيمياء', score: 76, created_at: iso(60 * 20) },
  { id: 'lesson-3', title: 'الحرب العالمية الأولى', subject: 'تاريخ', score: 55, created_at: iso(60 * 12) },
  { id: 'lesson-4', title: 'المشتقات وقواعدها', subject: 'لغة عربية', score: null, created_at: iso(60 * 4) },
  { id: 'lesson-5', title: 'الطاقة والحركة', subject: 'فيزياء', score: null, created_at: iso(60 * 2) },
];
const LESSON_FULL = {
  ...LESSONS[0],
  source: 'image',
  extracted_text: 'تتكوّن الخلية النباتية من جدار خلوي وغشاء بلازمي وسيتوبلازم ونواة وبلاستيدات خضراء وفجوة عصارية كبيرة.',
  content: {
    title: 'الخلية النباتية',
    summary: 'الخلية النباتية وحدة البناء في النبات، وتتميّز بثلاثة عناصر لا توجد في الخلية الحيوانية: الجدار الخلوي، والبلاستيدات الخضراء، والفجوة العصارية الكبيرة.',
    lessonOverview: 'يفسّر الدرس كيف تحصل النباتات على غذائها، ولماذا تكون قادرة على الوقوف منتصبة دون هيكل عظمي.',
    deepExplanation: 'الجدار الخلوي غلاف خارجي من السليلوز يمنح الخلية شكلها ويحميها من التمزّق عند امتلائها بالماء.\nالبلاستيدات الخضراء عضيّات تحتوي الكلوروفيل، وهو الصبغ الذي يلتقط ضوء الشمس لتحويل الماء وثاني أكسيد الكربون إلى غذاء.\nالفجوة العصارية الكبيرة كيس مملوء بالعصارة الخلوية، يحفظ ضغط الامتلاء فتبقى الأوراق مشدودة.',
    sections: [
      { title: 'الجدار الخلوي', explanation: 'غلاف صلب نسبيًّا من السليلوز، يوجد خارج الغشاء البلازمي، ووظيفته الحماية والدعم.', keyTerms: ['السليلوز', 'الدعم'] },
      { title: 'البلاستيدات الخضراء', explanation: 'عضيّات تحتوي الكلوروفيل، وفيها يتم البناء الضوئي.', keyTerms: ['الكلوروفيل', 'البناء الضوئي'] },
      { title: 'الفجوة العصارية', explanation: 'تجمع الماء والأملاح، وتزيد حجم الخلية فتشدّ الأنسجة.', keyTerms: ['ضغط الامتلاء'] },
    ],
    keyPoints: [
      'الجدار الخلوي من السليلوز، ولا يوجد في الخلايا الحيوانية.',
      'البلاستيدات الخضراء موضع البناء الضوئي بفضل الكلوروفيل.',
      'الفجوة العصارية الكبيرة تحفظ ضغط الامتلاء فتبقى الأوراق مشدودة.',
      'النواة تحمل المادة الوراثية وتنظّم نشاط الخلية.',
    ],
    keyTerms: ['السليلوز', 'الكلوروفيل', 'ضغط الامتلاء', 'البناء الضوئي'],
  },
  quiz: [],
};

const SCHEDULE = [
  { id: 's1', title: 'مراجعة الأحياء', day: 0, start_time: '18:00:00', done: true },
  { id: 's2', title: 'حل مسائل كيمياء', day: 1, start_time: '17:30:00', done: false },
];
const NOTES = [
  { id: 'n1', title: 'جدار الخلية', body: 'الجدار الخلوي يمنح الخلية شكلها ويحميها، وهو من السليلوز في النبات.', tags: ['أحياء'], color: 'sage', pinned: true, lesson_id: 'lesson-1', created_at: iso(300), updated_at: iso(120) },
  { id: 'n2', title: 'الرابطة التساهمية', body: 'مشاركة إلكترونات بين ذرتين، وتكون قوية في الجزيئات.', tags: ['كيمياء', 'مراجعة'], color: 'sand', pinned: false, lesson_id: 'lesson-2', created_at: iso(600), updated_at: iso(500) },
  { id: 'n3', title: 'أسباب الحرب', body: 'التحالفات والسباق الاستعماري وتنامي القومية.', tags: ['تاريخ'], color: 'sky', pinned: false, lesson_id: 'lesson-3', created_at: iso(900), updated_at: iso(800) },
];
const FRIEND_ROWS = [
  { id: 'f1', display_name: 'مريم', xp: 720, streak: 12, status: 'accepted', direction: 'in', since: iso(5000) },
  { id: 'f2', display_name: 'يوسف', xp: 480, streak: 4, status: 'accepted', direction: 'out', since: iso(4000) },
  { id: 'f3', display_name: 'سلمى', xp: 260, streak: 9, status: 'accepted', direction: 'in', since: iso(3000) },
  { id: 'f4', display_name: 'عمر', xp: 610, streak: 2, status: 'pending', direction: 'in', since: iso(120) },
  { id: 'f5', display_name: 'نور', xp: 190, streak: 1, status: 'pending', direction: 'out', since: iso(240) },
];
const CONVS = [
  { id: 'c1', kind: 'group', title: 'مراجعة الأحياء', other_id: null, other_name: null, member_count: 4, last_body: 'نبدأ بالخلية النباتية؟', last_at: iso(9), unread: 2 },
  { id: 'c2', kind: 'dm', title: null, other_id: 'f1', other_name: 'مريم', member_count: 2, last_body: 'شكرًا على الملاحظات!', last_at: iso(45), unread: 0 },
  { id: 'c3', kind: 'dm', title: null, other_id: 'f2', other_name: 'يوسف', member_count: 2, last_body: 'أرسل لي تلخيص الكيمياء', last_at: iso(180), unread: 0 },
];
const MESSAGES = [
  { id: 'm1', body: 'أهلًا بالجميع، هل نبدأ بمراجعة الخلية النباتية؟', created_at: iso(120), sender: 'f1', sender_name: 'مريم' },
  { id: 'm2', body: 'فكرة ممتازة. أبدأ بالجدار الخلوي.', created_at: iso(110), sender: 'user-1', sender_name: 'حيدر' },
  { id: 'm3', body: 'أضفت ملاحظة عن البلاستيدات في صفحة الملاحظات.', created_at: iso(40), sender: 'f3', sender_name: 'سلمى' },
  { id: 'm4', body: 'نبدأ بالخلية النباتية؟', created_at: iso(9), sender: 'f1', sender_name: 'مريم' },
];
const NOTIFICATIONS = [
  { id: 'no1', kind: 'broadcast', title: 'تحديث جديد في المنصة', body: 'أضفنا مسار التعلّم وملاحظاتك وأصدقاءك. جرّبها الآن.', read: false, created_at: iso(30) },
  { id: 'no2', kind: 'friend', title: 'طلب صداقة من عمر', body: 'يريد عمر أن ينضم إلى قائمة أصدقائك.', read: false, created_at: iso(120) },
  { id: 'no3', kind: 'message', title: 'رسالة جديدة', body: 'مريم: نبدأ بالخلية النباتية؟', read: false, created_at: iso(9) },
  { id: 'no4', kind: 'achievement', title: 'وسام جديد', body: 'أتممت خمسة دروس هذا الشهر.', read: true, created_at: iso(2000) },
  { id: 'no5', kind: 'system', title: 'أهلًا بك في مِداد', body: 'حسابك جاهز. أضف درسك الأول.', read: true, created_at: iso(4000) },
];
const TRANSCRIPT = 'الخلية النباتية وحدة بناء النبات، وتتميّز بثلاثة عناصر: الجدار الخلوي من السليلوز، والبلاستيدات الخضراء التي تحتوي الكلوروفيل، والفجوة العصارية الكبيرة التي تحفظ ضغط الامتلاء.';
const AVATAR = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2C7450"/><stop offset="1" stop-color="#0F3B2A"/></linearGradient></defs><rect width="120" height="120" fill="url(#g)"/><circle cx="60" cy="46" r="21" fill="#F4EFE6"/><path d="M18 120c0-24 19-40 42-40s42 16 42 40z" fill="#F4EFE6" opacity=".92"/></svg>');
const CHAT_REPLY = 'الخلية النباتية تختلف عن الحيوانية في ثلاثة أمور: الجدار الخلوي، والبلاستيدات الخضراء، والفجوة العصارية الكبيرة. تحب أن أشرح كل واحدة بجملة؟';

const json = (data) => ({
  responseCode: 200,
  responseHeaders: [
    { name: 'Content-Type', value: 'application/json' },
    { name: 'Access-Control-Allow-Origin', value: '*' },
  ],
  body: Buffer.from(JSON.stringify(data)).toString('base64'),
});

function route(url) {
  if (url.includes('/api/lesson/chat')) return json({ reply: CHAT_REPLY });
  if (url.includes('/api/lesson/transcribe')) return json({ text: TRANSCRIPT });
  if (url.includes('/api/')) return json({ error: 'not mocked' });
  if (!url.includes('supabase.co')) return null;
  if (url.includes('/auth/v1/user')) return json({ id: 'user-1', email: 'student@example.com', created_at: '2026-11-01T00:00:00Z' });
  if (url.includes('/auth/v1/')) return json({ id: 'user-1', email: 'student@example.com', created_at: '2026-11-01T00:00:00Z' });
  if (url.includes('/rpc/attempts_left')) return json(3);
  if (url.includes('/rpc/sada_me')) return json([{ ...PROFILE, gems: 42, hearts: 3, plan: 'free', unlimited: false, plan_expires_at: null }]);
  if (url.includes('/rpc/sada_badges')) return json([{ friends: 3, requests: 2, messages: 2, notifications: 3 }]);
  if (url.includes('/rpc/sada_friend_list')) return json(FRIEND_ROWS);
  if (url.includes('/rpc/sada_search_users')) return json([
    { id: 'u9', display_name: 'خالد', xp: 150, streak: 3 },
    { id: 'u10', display_name: 'ليلى', xp: 430, streak: 7 },
  ]);
  if (url.includes('/rpc/sada_thread_list')) return json(CONVS);
  if (url.includes('/rpc/sada_thread_messages')) return json(MESSAGES);
  if (url.includes('/rpc/sada_open_dm')) return json('c2');
  if (url.includes('/rpc/sada_send_message')) return json('m9');
  if (url.includes('/rpc/sada_create_group')) return json('c9');
  if (url.includes('/rpc/sada_mark_read')) return json(null);
  if (url.includes('/rpc/sada_mark_notifications_read')) return json(null);
  if (url.includes('/rpc/sada_broadcast')) return json(128);
  if (url.includes('/rpc/sada_complete_onboarding')) return json(20);
  if (url.includes('/rpc/sada_respond_friend') || url.includes('/rpc/sada_remove_friend')) return json(true);
  if (url.includes('/rpc/sada_lose_heart')) return json(2);
  if (url.includes('/rpc/sada_spend_gems')) return json(30);
  if (url.includes('/rpc/sada_admin_grant')) return json('ok');
  if (url.includes('/rpc/leaderboard')) return json([{ id: 'f1', display_name: 'مريم', xp: 720, streak: 12 }, { id: 'user-1', display_name: 'حيدر', xp: 340, streak: 6 }]);
  if (url.includes('/rpc/public_profile')) return json([{ display_name: 'مريم', xp: 720, streak: 12, lessons: 14, joined: '2026-09-14T00:00:00Z', bio: 'طالبة ثانوية، أهتم بالأحياء والكيمياء', avatar_url: AVATAR }]);
  if (url.includes('/sada_profiles')) return json([{ ...PROFILE, bio: 'طالب ثانوي، أهتم بالأحياء والكيمياء', avatar_url: AVATAR, onboarding_done: true }]);
  if (url.includes('/sada_schedule')) return json(SCHEDULE);
  if (url.includes('/sada_lessons')) {
    const match = url.match(/id=eq\.([^&]+)/);
    if (match) return json([{ ...LESSON_FULL, id: decodeURIComponent(match[1]) }]);
    return json(LESSONS);
  }
  if (url.includes('/sada_notes')) return json(NOTES);
  if (url.includes('/sada_notifications')) return json(NOTIFICATIONS);
  if (url.includes('/sada_friendships')) return json(null);
  return json([]);
}

const pages = await (await fetch(`${CDP}/json/list`)).json();
const target = pages.find((t) => t.type === 'page');
const ws = new WebSocket(target.webSocketDebuggerUrl);
const pending = new Map();
const problems = [];
let counter = 0;

function send(method, params = {}) {
  const id = ++counter;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve) => pending.set(id, resolve));
}

ws.onmessage = async (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result); pending.delete(msg.id); return; }
  if (msg.method === 'Runtime.exceptionThrown') {
    const detail = msg.params?.exceptionDetails;
    problems.push(`exception: ${detail?.exception?.description || detail?.text}`);
    return;
  }
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    problems.push(`console: ${(msg.params.args || []).map((a) => a.value || a.description || '').join(' ')}`);
    return;
  }
  if (msg.method !== 'Fetch.requestPaused') return;
  const { requestId, request } = msg.params;
  if (request.method === 'OPTIONS') {
    await send('Fetch.fulfillRequest', {
      requestId, responseCode: 204,
      responseHeaders: [
        { name: 'Access-Control-Allow-Origin', value: '*' },
        { name: 'Access-Control-Allow-Headers', value: '*' },
        { name: 'Access-Control-Allow-Methods', value: '*' },
      ],
    });
    return;
  }
  const mocked = route(request.url);
  if (mocked) { await send('Fetch.fulfillRequest', { requestId, ...mocked }); return; }
  await send('Fetch.continueRequest', { requestId });
};

await new Promise((r) => { ws.onopen = r; });
await send('Page.enable');
await send('Runtime.enable');
await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
await mkdir(OUT, { recursive: true });

const SESSION = JSON.stringify({
  access_token: 'test-token', refresh_token: 'test-refresh',
  expires_at: Date.now() + 86400000,
  user: { id: 'user-1', email: 'student@example.com', created_at: '2026-11-01T00:00:00Z' },
});

let scriptId = null;
async function setSession(on, theme = 'light') {
  if (scriptId) { await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptId }); scriptId = null; }
  const source = on
    ? `localStorage.setItem('sada.session', ${JSON.stringify(SESSION)});sessionStorage.setItem('sada.splash','done');localStorage.setItem('sada.theme','${theme}');`
    : `localStorage.clear();sessionStorage.clear();localStorage.setItem('sada.theme','${theme}');`;
  scriptId = (await send('Page.addScriptToEvaluateOnNewDocument', { source })).identifier;
}

async function evaluate(expression) {
  const { result } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  return result?.value;
}

async function visit(path, { width = 1440, height = 1000, wait = 1800, expect = '' } = {}) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
  await send('Page.navigate', { url: SITE + path });
  await sleep(wait);
  const text = await evaluate('document.body.innerText.replace(/\\s+/g," ").trim()');
  if (/This site can’t be reached|ERR_CONNECTION_REFUSED|This webpage is not available/i.test(text || '')) {
    throw new Error(`المعاينة غير متاحة عند فتح ${SITE + path}.`);
  }
  if ((text || '').length < 30) throw new Error(`لم تُرسم واجهة كافية للمسار ${path}: ${text}`);
  if (expect && !text.includes(expect)) throw new Error(`المسار ${path} لا يحتوي «${expect}». النص: ${text.slice(0, 160)}`);
  return text;
}

async function shot(file, { path = null, width = 1440, height = 1000, wait = 1800, expect = '', full = false } = {}) {
  const text = path ? await visit(path, { width, height, wait, expect }) : await evaluate('document.body.innerText.replace(/\\s+/g," ").trim()');
  const params = { format: 'png' };
  if (full) params.captureBeyondViewport = true;
  const { data } = await send('Page.captureScreenshot', params);
  await writeFile(`${OUT}/${file}`, Buffer.from(data, 'base64'));
  console.log(`✓ ${file.padEnd(24)} ${(text || '').slice(0, 64)}`);
  return text;
}

async function click(selector, wait = 900) {
  const ok = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`);
  if (!ok) throw new Error(`لم يُوجد العنصر ${selector}`);
  await sleep(wait);
}

async function type(selector, value) {
  await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.focus(); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await sleep(200);
}

/* ------------------------------- الرحلات ------------------------------- */

await setSession(false, 'light');
await shot('01-login.png', { path: '/login', expect: 'مرحبًا بعودتك' });
await shot('02-signup.png', { path: '/signup', expect: 'أنشئ حسابك' });

await setSession(true, 'light');
await shot('03-home.png', { path: '/', expect: 'مسار التعلّم' });
await shot('04-home-path.png', { path: '/', expect: 'مهام اليوم' });
await shot('05-library.png', { path: '/library', expect: 'دروسي' });
await shot('06-new.png', { path: '/new', expect: 'ألقِ درسك' });
await click('.mode-card[data-mode="camera"]', 2200);
await shot('06a-new-camera.png', { expect: 'التقاط صورة الدرس' });
await click('[data-action="capture-photo"]', 1200);
await shot('06b-new-camera-review.png', { expect: 'استخدم الصورة' });
await click('[data-action="use-photo"]', 1200);
await shot('06b-new-preview.png', { expect: 'اشرح لي الدرس' });
await click('.mode-card[data-mode="voice"]', 900);
await click('[data-action="toggle-recording"]', 2600);
await shot('06c-new-voice.png', { expect: 'جارٍ التسجيل' });
await click('[data-action="toggle-recording"]', 2600);
await shot('06d-new-voice-done.png', { expect: 'تسجيلك جاهز' });
await click('.mode-card[data-mode="text"]', 700);
await shot('06e-new-text.png', { expect: 'نص الدرس' });
await shot('06f-new-mobile.png', { path: '/new', width: 390, height: 844, expect: 'ألقِ درسك' });
await shot('07-notes.png', { path: '/notes', expect: 'ملاحظاتي' });
await click('[data-action="open-note"]', 700);
await shot('08-note-editor.png', { expect: 'حفظ الملاحظة' });
await shot('09-friends.png', { path: '/friends', expect: 'الأصدقاء' });
await click('[data-action="friend-tab"][data-tab="requests"]', 600);
await shot('10-friends-requests.png', { expect: 'قبول' });
await shot('11-messages.png', { path: '/messages', expect: 'المحادثات' });
await click('[data-action="open-conv"]', 1400);
await shot('12-messages-thread.png', { expect: 'اكتب رسالة' });
await shot('13-notifications.png', { path: '/notifications', expect: 'الإشعارات' });
await shot('14-lesson.png', { path: '/lesson/lesson-1', expect: 'اسأل نُوّة' });
await click('[data-action="toggle-assistant"]', 900);
await click('[data-action="assistant-ask"]', 1800);
await shot('15-assistant.png', { expect: 'نُوّة' });
await click('[data-action="toggle-bell"]', 900);
await shot('16-bell.png', { expect: 'الإشعارات' });
await shot('17-profile.png', { path: '/profile', expect: 'لوحة المطوّر' });
await shot('17b-profile-public.png', { path: '/u/user-1', expect: 'ملف عام' });
await shot('17c-profile-mobile.png', { path: '/profile', width: 390, height: 844, expect: 'دواير التقدّم' });
await shot('18-progress.png', { path: '/progress', expect: 'تقدّمك بالأرقام' });
await shot('19-schedule.png', { path: '/schedule', expect: 'جدولك الدراسي' });
await shot('20-leaderboard.png', { path: '/leaderboard', expect: 'التصنيف' });

await setSession(true, 'light');
await shot('21-welcome.png', { path: '/welcome', expect: 'أهلًا بك في مِداد' });
await click('[data-action="onb-next"]', 700);
await shot('22-welcome-goal.png', { expect: 'تريد أن تنجز يوميًا' });

await shot('23-home-mobile.png', { path: '/', width: 390, height: 844, expect: 'مِداد' });
await shot('24-notes-mobile.png', { path: '/notes', width: 390, height: 844, expect: 'ملاحظاتي' });

await setSession(true, 'dark');
await shot('25-home-dark.png', { path: '/', expect: 'مسار التعلّم' });
await shot('26-messages-dark.png', { path: '/messages', expect: 'المحادثات' });

await setSession(true, 'light');
await shot('27-full-home.png', { path: '/', full: true, expect: 'مسار التعلّم' });

ws.close();
const unique = [...new Set(problems)];
if (unique.length) {
  console.log('\nمشاكل في المتصفح:');
  unique.slice(0, 20).forEach((problem) => console.log(' -', problem.slice(0, 200)));
}
console.log(`\nاللقطات في ${OUT}`);
process.exit(unique.length ? 1 : 0);
