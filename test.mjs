import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { constants } from "node:fs";
import { Readable } from "node:stream";
import handler from "./api/ai.js";
import { readServiceJson } from "./response-utils.mjs";

const [html, css, js, sql, ai, vercel, manifest] = await Promise.all([
  readFile(new URL("./index.html", import.meta.url), "utf8"),
  readFile(new URL("./styles.css", import.meta.url), "utf8"),
  readFile(new URL("./app.js", import.meta.url), "utf8"),
  readFile(new URL("./database.sql", import.meta.url), "utf8"),
  readFile(new URL("./api/ai.js", import.meta.url), "utf8"),
  readFile(new URL("./vercel.json", import.meta.url), "utf8"),
  readFile(new URL("./manus-routes.json", import.meta.url), "utf8"),
]);
assert.deepEqual(await readServiceJson(new Response('{"ok":true}', { status: 200 }), "تعذر إتمام العملية."), { ok: true });
await assert.rejects(
  readServiceJson(new Response("<!doctype html><title>Gateway</title>", { status: 502 }), "تعذر إتمام العملية."),
  (error) => error.message === "تعذر إتمام العملية. (502)" && !/JSON|position|line|column/i.test(error.message),
);
await assert.rejects(
  readServiceJson(new Response("{\"error\":\"Expected ',' or '}' after property value in JSON at position 328\"}", { status: 502 }), "تعذر تحليل الصورة."),
  (error) => error.message === "تعذر تحليل الصورة. (502)",
);
await assert.rejects(
  readServiceJson(new Response('{"error":"مفتاح Nox غير مضبوط على الخادم."}', { status: 503 }), "تعذر تحليل الصورة."),
  (error) => error.message === "مفتاح Nox غير مضبوط على الخادم.",
);
await assert.rejects(
  readServiceJson(new Response('{"error_description":"بيانات تسجيل الدخول غير صحيحة."}', { status: 400 }), "تعذر إتمام الطلب."),
  (error) => error.message === "بيانات تسجيل الدخول غير صحيحة.",
);
assert.match(html, /<html lang="ar" dir="rtl">/);
assert.match(html, /id="main-sidebar"/);
assert.match(html, /class="mobile-nav" aria-label="تنقّل سريع"/);
assert.match(html, /id="loz-image-input"/);
assert.match(html, /id="loz-attachment-preview"/);
assert.match(js, /let page = "login"/);
assert.match(js, /function renderProfile\(\)/);
assert.match(js, /body\.append\("image", uploadFile/);
assert.match(js, /function clearChatAttachment\(\)/);
assert.match(css, /\.chat-image-preview/);
assert.match(css, /prefers-reduced-motion:reduce/);
assert.match(css, /\.upload-actions/);
assert.match(ai, /requireStudent/);
assert.match(ai, /auth\/v1\/user/);
assert.match(ai, /image-analysis-tool/);
assert.match(ai, /api\/v1\/ai\/gemini/);
assert.match(ai, /process\.env\.NOX_API_KEY/);
assert.doesNotMatch(ai, /form\.append\("image"/);
assert.match(sql, /enable row level security/i);
assert.match(vercel, /maxDuration/);
assert.deepEqual(JSON.parse(manifest).routes.map((route) => route.path), ["/"]);
assert.equal(JSON.parse(manifest).routes[0].title, html.match(/<title>(.*?)<\/title>/)?.[1]);
const uploadInput = js.match(/<input id="lesson-image" type="file"[^>]*>/)?.[0];
const cameraInput = js.match(/<input id="lesson-camera" type="file"[^>]*>/)?.[0];
assert.ok(uploadInput, "منتقي صور الملفات موجود");
assert.ok(cameraInput, "منتقي الكاميرا مستقل");
assert.doesNotMatch(uploadInput, /capture=/, "منتقي الملفات لا يفرض فتح الكاميرا");
assert.match(cameraInput, /capture="environment"/, "منتقي الكاميرا يطلب الكاميرا الخلفية");
assert.match(js, /اختيار من الجهاز/);
assert.match(js, /التقاط صورة/);
assert.match(js, /readServiceJson\(response, "تعذّر إتمام الطلب الآن\."\)/, "تستخدم استجابات الحساب المحلّل الآمن");
assert.doesNotMatch(html, /id="loz-hint"/, "لا تظهر تلميحات عائمة فوق المحتوى");
assert.doesNotMatch(await readFile(new URL("./config.js", import.meta.url), "utf8"), /NOX_API_KEY/);
assert.doesNotMatch(js, /NOX_API_KEY/);
await assert.rejects(access(new URL("./package.json", import.meta.url)));
await assert.rejects(access(new URL("./node_modules", import.meta.url)));
await access(new URL("./loz.webp", import.meta.url), constants.R_OK);

const boundary = "----test-boundary";
const field = (name, value) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`);
const imagePart = (bytes) => Buffer.concat([
  Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="study.png"\r\nContent-Type: image/png\r\n\r\n`),
  bytes,
  Buffer.from("\r\n"),
]);
const multipart = (...parts) => Buffer.concat([...parts, Buffer.from(`--${boundary}--\r\n`)]);
const imageBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
function createRequest(url, body = Buffer.alloc(0), contentType = "application/json") {
  const req = Readable.from([body]);
  req.method = "POST";
  req.url = url;
  req.headers = { authorization: "Bearer test-token", "content-type": contentType };
  return req;
}
function createResponse() {
  return { status: 0, body: "", writeHead(status) { this.status = status; }, end(data) { this.body = String(data ?? ""); } };
}
function installProviderMocks(geminiResponse) {
  const calls = [];
  const originalFetch = globalThis.fetch;
  process.env.NOX_API_KEY = "test-nox-key";
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: "student-1" }), { status: 200 });
    calls.push({ url: target, options });
    assert.equal(options.headers?.Authorization || options.headers?.authorization, "Bearer test-nox-key");
    if (target.endsWith("/api/v1/ai/image-analysis-tool")) {
      assert.equal(options.headers["Content-Type"], "application/json");
      const input = JSON.parse(options.body);
      assert.match(input.image, /^data:image\/png;base64,/);
      assert.match(input.prompt, /الصورة/);
      return new Response(JSON.stringify({ success: true, reply: "تُظهر الصورة صفحة من درس العلوم." }), { status: 200 });
    }
    if (target.endsWith("/api/v1/ai/gemini")) {
      assert.equal(calls.at(-2)?.url.endsWith("/api/v1/ai/image-analysis-tool"), true, "يجب تحليل الصورة قبل Gemini");
      const input = JSON.parse(options.body);
      assert.equal(Object.hasOwn(input, "image"), false, "Gemini يستقبل تحليل Nox لا ملف الصورة");
      assert.match(input.prompt, /تُظهر الصورة صفحة من درس العلوم/);
      assert.ok(input.instruction);
      return new Response(JSON.stringify({ success: true, response: geminiResponse }), { status: 200 });
    }
    throw new Error(`استدعاء مزود غير متوقع: ${target}`);
  };
  return { calls, restore() { globalThis.fetch = originalFetch; delete process.env.NOX_API_KEY; } };
}

// صورة في محادثة لوز: Nox يقرأها أولًا، ثم Gemini يجيب بالنص فقط.
{
  const lessonChatBody = multipart(field("prompt", "ما موضوع الدرس؟"), field("lang", "ar"), field("context", "درس علوم"), imagePart(imageBytes));
  const mocks = installProviderMocks("هذه إجابة لوز من Gemini.");
  const response = createResponse();
  try {
    await handler(createRequest("/api/ai?task=chat", lessonChatBody, `multipart/form-data; boundary=${boundary}`), response);
  } finally { mocks.restore(); }
  assert.equal(response.status, 200, response.body);
  assert.match(JSON.parse(response.body).reply, /إجابة لوز/);
  assert.deepEqual(mocks.calls.map((call) => call.url.split("/").slice(-1)[0]), ["image-analysis-tool", "gemini"]);
  assert.match(JSON.parse(mocks.calls[1].options.body).prompt, /ما موضوع الدرس/);
}

// الرسائل النصية وحدها تبقى على مزود النص الموجود ولا تحتاج مفتاح Nox.
{
  const originalFetch = globalThis.fetch;
  delete process.env.NOX_API_KEY;
  let providerForm;
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: "student-1" }), { status: 200 });
    providerForm = options.body;
    return new Response(JSON.stringify({ success: true, reply: "إجابة نصية من لوز." }), { status: 200 });
  };
  const response = createResponse();
  try {
    await handler(createRequest("/api/ai?task=chat", Buffer.from(JSON.stringify({ question: "اشرح الخلية", context: "درس علوم" }))), response);
  } finally { globalThis.fetch = originalFetch; }
  assert.equal(response.status, 200, response.body);
  assert.match(JSON.parse(response.body).reply, /إجابة نصية/);
  assert.ok(providerForm instanceof FormData);
  assert.equal(providerForm.get("image"), null);
}

// صورة درس: النتيجة النهائية تبقى JSON متوافقة مع validateLesson.
{
  const lessonData = { title: "الخلية", subject: "العلوم", description: "مقدمة عن الخلية", image_description: "رسم لخلية", explanation: "شرح الخلية", summary: "وحدة بناء الكائن الحي", key_points: ["النواة"], terms: [{ term: "خلية", definition: "وحدة بناء الحياة" }], concept_map: { root: "الخلية", branches: [] }, questions: [{ id: "q1", type: "short", question: "ما الخلية؟", answer: "وحدة بناء الحياة" }] };
  const lessonBody = multipart(field("subject", "العلوم"), field("level", "متوازن"), imagePart(imageBytes));
  const mocks = installProviderMocks(JSON.stringify(lessonData));
  const response = createResponse();
  try {
    await handler(createRequest("/api/ai?task=analyze", lessonBody, `multipart/form-data; boundary=${boundary}`), response);
  } finally { mocks.restore(); }
  assert.equal(response.status, 200, response.body);
  assert.equal(JSON.parse(response.body).data.title, "الخلية");
  assert.equal(mocks.calls.length, 2);
  assert.match(JSON.parse(mocks.calls[1].options.body).prompt, /المادة المختارة: العلوم/);
}

// غياب المفتاح يفشل بوضوح ولا يسمح بمحاولة الاتصال بمزود خارجي.
{
  const originalFetch = globalThis.fetch;
  delete process.env.NOX_API_KEY;
  let providerCalled = false;
  globalThis.fetch = async (url) => {
    if (String(url).endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: "student-1" }), { status: 200 });
    providerCalled = true;
    throw new Error("لا ينبغي الاتصال بمزود عند غياب المفتاح");
  };
  const body = multipart(field("subject", "العلوم"), imagePart(imageBytes));
  const response = createResponse();
  try {
    await handler(createRequest("/api/ai?task=analyze", body, `multipart/form-data; boundary=${boundary}`), response);
  } finally { globalThis.fetch = originalFetch; }
  assert.equal(response.status, 503, response.body);
  assert.equal(providerCalled, false);
  assert.match(JSON.parse(response.body).error, /مفتاح Nox/);
}
console.log("نجحت الاختبارات: فصل منتقي الملفات والكاميرا، وتسلسل Nox ثم Gemini لصورة الدرس والدردشة، وحماية مفتاح Nox.");
