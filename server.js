import { createServer } from "node:http";
import { readFile, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// تحميل إعدادات اختيارية من .env دون أي اعتماديات خارجية.
try {
  const envText = readFileSync(path.join(__dirname, ".env"), "utf8");
  for (const line of envText.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^['\"]|['\"]$/g, "");
  }
} catch { /* ملف .env اختياري. */ }
const PORT = Number(process.env.PORT || 3000);
const SUPABASE_BASE = (process.env.SUPABASE_URL || SUPABASE_URL).replace(/\/$/, "");
const SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || SUPABASE_PUBLISHABLE_KEY;
const AI_ENDPOINT = process.env.FAHEM_AI_ENDPOINT || "https://www.monte-dev.online/api/ai/gemini-chat";
const requestWindows = new Map();
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

function json(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
}
function text(res, status, body, type = "text/plain; charset=utf-8") {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(body);
}
function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error("حجم الطلب أكبر من الحد المسموح."), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}
function parseMultipart(buffer, contentType) {
  const boundary = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!boundary) throw Object.assign(new Error("صيغة رفع الصورة غير صالحة."), { statusCode: 400 });
  const marker = Buffer.from(`--${boundary[1] || boundary[2]}`);
  const fields = {};
  let file = null;
  let position = buffer.indexOf(marker);
  while (position !== -1) {
    position += marker.length;
    if (buffer.subarray(position, position + 2).toString() === "--") break;
    if (buffer.subarray(position, position + 2).toString() === "\r\n") position += 2;
    const headerEnd = buffer.indexOf(Buffer.from("\r\n\r\n"), position);
    if (headerEnd === -1) break;
    const headers = buffer.subarray(position, headerEnd).toString("latin1");
    const nextMarker = buffer.indexOf(marker, headerEnd + 4);
    if (nextMarker === -1) break;
    let dataEnd = nextMarker;
    if (buffer.subarray(dataEnd - 2, dataEnd).toString() === "\r\n") dataEnd -= 2;
    const part = buffer.subarray(headerEnd + 4, dataEnd);
    const disposition = headers.match(/content-disposition:\s*form-data;([^\r\n]+)/i)?.[1] || "";
    const name = disposition.match(/name="([^"]+)"/)?.[1];
    const filename = disposition.match(/filename="([^"]*)"/)?.[1];
    if (name && filename !== undefined && filename !== "") {
      const mimeType = headers.match(/content-type:\s*([^\r\n]+)/i)?.[1]?.trim() || "application/octet-stream";
      file = { fieldName: name, filename, mimeType, buffer: part };
    } else if (name) fields[name] = part.toString("utf8");
    position = nextMarker;
  }
  if (file && file.buffer.length > MAX_IMAGE_BYTES) throw Object.assign(new Error("حجم الصورة أكبر من الحد المسموح (12 ميجابايت)."), { statusCode: 413 });
  return { fields, file };
}
async function requireStudent(req) {
  if (!SUPABASE_BASE || !SUPABASE_KEY) throw Object.assign(new Error("إعداد Supabase غير مكتمل على الخادم."), { statusCode: 503 });
  const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) throw Object.assign(new Error("سجّل الدخول بحسابك قبل استخدام خدمات الذكاء الاصطناعي."), { statusCode: 401 });
  try {
    const check = await fetch(`${SUPABASE_BASE}/auth/v1/user`, {
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!check.ok) throw Object.assign(new Error("انتهت جلسة الدخول. سجّل الدخول مجددًا."), { statusCode: 401 });
    const user = await check.json();
    if (!user?.id) throw Object.assign(new Error("تعذر التحقق من حساب الطالب."), { statusCode: 401 });
    const now = Date.now();
    const current = requestWindows.get(user.id);
    if (!current || now - current.start > 600000) requestWindows.set(user.id, { start: now, count: 1 });
    else if (current.count >= 30) throw Object.assign(new Error("وصلت إلى حد الاستخدام المؤقت. جرّب بعد قليل."), { statusCode: 429 });
    else current.count += 1;
    return user.id;
  } catch (error) {
    if (error.statusCode) throw error;
    throw Object.assign(new Error("تعذر التحقق من جلسة الطالب مع Supabase."), { statusCode: 502 });
  }
}
function lessonPrompt(subject, level) {
  return `أنت مدرس عربي خبير في تحليل الصور الدراسية لأي مادة أو لغة. افحص الصورة بصدق، ولا تخترع نصًا غير ظاهر. المادة المختارة: ${subject || "اكتشف تلقائيًا"}. مستوى الشرح: ${level || "متوازن"}. أعد JSON فقط بهذه الحقول: {"title":"","subject":"","description":"","image_description":"","explanation":"","summary":"","key_points":[""],"terms":[{"term":"","definition":""}],"concept_map":{"root":"","branches":[{"title":"","children":[""]}]},"questions":[{"id":"q1","type":"fill|why|short|true_false|mcq","question":"","answer":"","explanation":"","options":[],"topic":""}]}. أنشئ 6-8 أسئلة متوازنة متصلة بالدرس، وأجب عنها بإجابات نموذجية. الأسئلة الحرة تقبل المعنى وليس الصياغة الحرفية. أجب بالعربية واشرح مستوى الثقة عند غموض الصورة.`;
}
function gradePrompt(question, answer, expected, context) {
  return `قيّم إجابة طالب مقارنة بالسؤال والإجابة النموذجية ومحتوى الدرس. قيّم المعنى لا التطابق الحرفي، واسمح بالمرادفات والاختلافات الصحيحة. لا تخمّن. أعد JSON فقط: {"verdict":"correct|partially_correct|incorrect|uncertain","score":0,"explanation":"","model_answer":""}. السؤال: ${question}\nإجابة الطالب: ${answer}\nالإجابة النموذجية: ${expected}\nمحتوى الدرس: ${context}`;
}
async function forward(prompt, file = null) {
  const form = new FormData();
  form.append("prompt", prompt);
  form.append("lang", "ar");
  if (file) form.append("image", new Blob([file.buffer], { type: file.mimeType }), file.filename || "lesson.jpg");
  const response = await fetch(AI_ENDPOINT, { method: "POST", body: form, signal: AbortSignal.timeout(90000) });
  const body = await response.text();
  if (!response.ok) throw new Error(`خدمة الذكاء الاصطناعي ردّت بحالة ${response.status}.`);
  let parsed;
  try { parsed = JSON.parse(body); } catch { throw new Error("استجابة خدمة الذكاء الاصطناعي ليست JSON صالحًا."); }
  if (parsed?.success === false || parsed?.error) throw new Error(String(parsed.error?.message || parsed.error || "تعذر تنفيذ الطلب."));
  const reply = parsed?.reply ?? parsed?.data?.reply ?? parsed?.choices?.[0]?.message?.content;
  if (!reply) throw new Error("لم تُرجع خدمة الذكاء الاصطناعي نتيجة قابلة للاستخدام.");
  return typeof reply === "string" ? reply : JSON.stringify(reply);
}
function safeJson(source) {
  const clean = source.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try { return JSON.parse(clean); }
  catch {
    const start = clean.indexOf("{");
    const end = clean.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(clean.slice(start, end + 1));
    throw new Error("تعذر قراءة بيانات الدرس التي أعادها النموذج.");
  }
}
async function handle(req, res) {
  const requestUrl = new URL(req.url, "http://localhost");
  const pathname = requestUrl.pathname;
  const apiAction = pathname === "/api/ai" ? requestUrl.searchParams.get("task") : pathname.startsWith("/api/ai/") ? pathname.split("/").at(-1) : null;
  if (req.method === "GET" && pathname === "/api/health") return json(res, 200, { ok: true, service: "fahem-web" });

  if (req.method === "POST" && apiAction === "analyze") {
    await requireStudent(req);
    const contentType = req.headers["content-type"] || "";
    if (!contentType.toLowerCase().startsWith("multipart/form-data")) return json(res, 415, { error: "ارفع الصورة بصيغة multipart/form-data." });
    const body = await readBody(req, MAX_IMAGE_BYTES + 256 * 1024);
    const { fields, file } = parseMultipart(body, contentType);
    if (!file || file.fieldName !== "image") return json(res, 400, { error: "اختر صورة واضحة للدرس أولًا." });
    if (!file.mimeType.startsWith("image/")) return json(res, 415, { error: "الملف المختار ليس صورة مدعومة." });
    try {
      const reply = await forward(lessonPrompt(String(fields.subject || ""), String(fields.level || "متوازن")), file);
      return json(res, 200, { data: safeJson(reply) });
    } catch (error) { return json(res, 502, { error: error.message || "تعذر تحليل الصورة الآن." }); }
  }

  if (req.method === "POST" && apiAction === "grade") {
    await requireStudent(req);
    const body = await readBody(req, 2 * 1024 * 1024);
    let input;
    try { input = JSON.parse(body.toString("utf8")); } catch { return json(res, 400, { error: "صيغة البيانات غير صحيحة." }); }
    const { question, answer, expected, context } = input || {};
    if (![question, answer, expected].every((value) => typeof value === "string" && value.trim())) return json(res, 400, { error: "السؤال والإجابة مطلوبان للتقييم." });
    try {
      const reply = await forward(gradePrompt(question, answer, expected, String(context || "")));
      const data = safeJson(reply);
      if (!["correct", "partially_correct", "incorrect", "uncertain"].includes(data.verdict)) throw new Error("قيمة الحكم غير معروفة.");
      data.score = Math.max(0, Math.min(100, Number(data.score) || 0));
      return json(res, 200, { data });
    } catch (error) { return json(res, 502, { error: error.message || "تعذر تقييم الإجابة الآن." }); }
  }

  if (req.method === "POST" && apiAction === "chat") {
    await requireStudent(req);
    const body = await readBody(req, 2 * 1024 * 1024);
    let input;
    try { input = JSON.parse(body.toString("utf8")); } catch { return json(res, 400, { error: "صيغة البيانات غير صحيحة." }); }
    const { question, context } = input || {};
    if (typeof question !== "string" || !question.trim()) return json(res, 400, { error: "اكتب سؤالك أولًا." });
    try {
      const reply = await forward(`أنت لوز رفيق طالب عربي ودود. أجب بوضوح اعتمادًا على محتوى الدرس التالي، وإذا تجاوزت المحتوى فنبّه الطالب. استخدم لغة بسيطة ولا تطل بلا داعٍ.\nمحتوى الدرس: ${String(context || "").slice(0, 12000)}\nسؤال الطالب: ${question}`);
      return json(res, 200, { reply });
    } catch (error) { return json(res, 502, { error: error.message || "تعذر إرسال السؤال الآن." }); }
  }

  const files = {
    "/": ["index.html", "text/html; charset=utf-8"],
    "/styles.css": ["styles.css", "text/css; charset=utf-8"],
    "/app.js": ["app.js", "text/javascript; charset=utf-8"],
    "/config.js": ["config.js", "text/javascript; charset=utf-8"],
    "/loz.webp": ["loz.webp", "image/webp"],
    "/favicon.svg": ["favicon.svg", "image/svg+xml"],
  };
  if (req.method === "GET" && files[pathname]) {
    const [filename, contentType] = files[pathname];
    return readFile(path.join(__dirname, filename), (error, data) => {
      if (error) return text(res, 404, "الملف غير موجود");
      res.writeHead(200, { "Content-Type": contentType, "Cache-Control": filename === "index.html" ? "no-cache" : "public, max-age=3600" });
      res.end(data);
    });
  }
  return text(res, 404, "الصفحة غير موجودة");
}

const server = createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Permissions-Policy", "camera=(self), microphone=(self), geolocation=()");
  try { await handle(req, res); }
  catch (error) {
    if (res.headersSent || res.destroyed) return;
    json(res, error.statusCode || 500, { error: error.message || "حدث خطأ غير متوقع في الخادم." });
  }
});
server.listen(PORT, "0.0.0.0", () => console.log(`Fahem Web listening on port ${PORT}`));
