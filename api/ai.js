import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "../config.js";

const SUPABASE_BASE = (process.env.SUPABASE_URL || SUPABASE_URL).replace(/\/$/, "");
const SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || SUPABASE_PUBLISHABLE_KEY;
const AI_ENDPOINT = process.env.FAHEM_AI_ENDPOINT || "https://www.monte-dev.online/api/ai/gemini-chat";
const NOX_BASE = "https://nox.bmg-inc.web.id";
const NOX_API_KEY = "nox_OWTBt9ub5lsL7tvw3uozRQiDaxrIUSwDPb-KIQio9DfkX8z8Gs7F";
function getNoxApiKey() { return NOX_API_KEY; }
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_NOX_REQUEST_BYTES = 15 * 1024 * 1024;
const NOX_CALL_TIMEOUT_MS = 22000;
const NOX_IMAGE_PROMPT = "حلل الصورة التعليمية بدقة. استخرج النص والعناصر والرسوم والعلاقات الظاهرة، وبيّن مواضع عدم الوضوح. لا تخترع معلومات غير موجودة في الصورة. أجب بالعربية وصفًا منظمًا ومباشرًا.";
const requestWindows = new Map();

// نقرأ multipart وJSON بأنفسنا حتى لا نحتاج لأي مكتبات خارجية.
export const config = { api: { bodyParser: false } };

function json(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "DENY",
  });
  res.end(JSON.stringify(data));
}

function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    req.on("data", (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > maxBytes) {
        settled = true;
        reject(Object.assign(new Error("حجم الطلب أكبر من الحد المسموح. قلّل حجم الصورة وحاول مجددًا."), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    req.on("error", (error) => {
      if (!settled) { settled = true; reject(error); }
    });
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
  if (file && file.buffer.length > MAX_IMAGE_BYTES) {
    throw Object.assign(new Error("حجم الصورة بعد فكها أكبر من 10 ميجابايت. اختر صورة أصغر."), { statusCode: 413 });
  }
  return { fields, file };
}

async function requireStudent(req) {
  if (!SUPABASE_BASE || !SUPABASE_KEY) throw Object.assign(new Error("إعداد Supabase غير مكتمل."), { statusCode: 503 });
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
    // حد مؤقت best-effort؛ بيئة الوظائف قد تنشئ أكثر من نسخة للخادم.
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

function lessonPrompt(subject, level, imageAnalysis) {
  return `أنت مدرس عربي خبير. حوّل قراءة الصورة التالية إلى درس واضح، ولا تضف حقائق لا تسندها القراءة. المادة المختارة: ${subject || "اكتشف تلقائيًا"}. مستوى الشرح: ${level || "متوازن"}. قراءة Nox للصورة:\n${String(imageAnalysis || "").slice(0, 14000)}\nأعد JSON فقط بهذه الحقول: {"title":"","subject":"","description":"","image_description":"","explanation":"","summary":"","key_points":[""],"terms":[{"term":"","definition":""}],"concept_map":{"root":"","branches":[{"title":"","children":[""]}]},"questions":[{"id":"q1","type":"fill|why|short|true_false|mcq","question":"","answer":"","explanation":"","options":[],"topic":""}]}. اجعل image_description وصفًا موجزًا لما ظهر في الصورة، وأنشئ 6-8 أسئلة متوازنة وأجوبة نموذجية. الأسئلة الحرة تقبل المعنى لا التطابق الحرفي. أجب بالعربية، واذكر موضع الغموض إذا لم تحسمه قراءة الصورة.`;
}

function gradePrompt(question, answer, expected, context) {
  return `قيّم إجابة طالب مقارنة بالسؤال والإجابة النموذجية ومحتوى الدرس. قيّم المعنى لا التطابق الحرفي، واسمح بالمرادفات والاختلافات الصحيحة. لا تخمّن. أعد JSON فقط: {"verdict":"correct|partially_correct|incorrect|uncertain","score":0,"explanation":"","model_answer":""}. السؤال: ${question}\nإجابة الطالب: ${answer}\nالإجابة النموذجية: ${expected}\nمحتوى الدرس: ${context}`;
}

async function forward(prompt) {
  const form = new FormData();
  form.append("prompt", prompt);
  form.append("lang", "ar");
  const response = await fetch(AI_ENDPOINT, { method: "POST", body: form, signal: AbortSignal.timeout(55000) });
  const body = await response.text();
  if (!response.ok) throw new Error(`خدمة الذكاء الاصطناعي ردّت بحالة ${response.status}.`);
  let parsed;
  try { parsed = JSON.parse(body); } catch { throw new Error("استجابة خدمة الذكاء الاصطناعي ليست JSON صالحًا."); }
  if (parsed?.success === false || parsed?.error) throw new Error(String(parsed.error?.message || parsed.error || "تعذر تنفيذ الطلب."));
  const reply = parsed?.reply ?? parsed?.data?.reply ?? parsed?.choices?.[0]?.message?.content;
  if (!reply) throw new Error("لم تُرجع خدمة الذكاء الاصطناعي نتيجة قابلة للاستخدام.");
  return typeof reply === "string" ? reply : JSON.stringify(reply);
}

async function callNox(path, payload, deadline) {
  const key = getNoxApiKey();
  if (!key) throw Object.assign(new Error("مفتاح Nox غير مضبوط في ملف وظيفة Vercel."), { statusCode: 503 });
  const body = JSON.stringify(payload);
  if (Buffer.byteLength(body) > MAX_NOX_REQUEST_BYTES) {
    throw Object.assign(new Error("تجاوز طلب الصورة الحد الأقصى لخدمة Nox."), { statusCode: 413 });
  }
  const timeout = Math.min(NOX_CALL_TIMEOUT_MS, deadline - Date.now());
  if (timeout <= 0) throw Object.assign(new Error("انتهت مهلة معالجة الصورة."), { statusCode: 504 });
  let response;
  try {
    response = await fetch(`${NOX_BASE}${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body,
      signal: AbortSignal.timeout(timeout),
    });
  } catch (error) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    throw Object.assign(new Error(timedOut ? "انتهت مهلة الاتصال بخدمة Nox." : "تعذر الاتصال بخدمة Nox."), { statusCode: timedOut ? 504 : 502 });
  }
  let result;
  try { result = await response.json(); }
  catch { throw Object.assign(new Error("أعادت خدمة Nox استجابة غير صالحة."), { statusCode: 502 }); }
  if (!response.ok || result?.success === false || result?.error) {
    let message = `تعذر تنفيذ الطلب عبر Nox (${response.status}).`;
    if (response.status === 401) message = "رفضت Nox المفتاح الموجود في ملف وظيفة Vercel. تحقق من صلاحيته.";
    else if (response.status === 403) message = "المفتاح لا يملك صلاحية استخدام أداة تحليل الصور في Nox.";
    else if (response.status === 402) message = "رصيد حساب Nox غير كافٍ لتنفيذ الطلب.";
    else if (response.status === 429) message = "وصلت إلى حد طلبات Nox. انتظر قليلًا ثم حاول مجددًا.";
    throw Object.assign(new Error(message), { statusCode: response.status === 429 ? 429 : 502 });
  }
  return result;
}

async function analyzeImageWithNox(file, prompt, deadline) {
  if (!file || !["image/jpeg", "image/png", "image/webp"].includes(file.mimeType.toLowerCase())) {
    throw Object.assign(new Error("يدعم تحليل الصور صيغ JPG وPNG وWEBP فقط."), { statusCode: 415 });
  }
  if (file.buffer.length > MAX_IMAGE_BYTES) {
    throw Object.assign(new Error("حجم الصورة بعد فكها أكبر من 10 ميجابايت. اختر صورة أصغر."), { statusCode: 413 });
  }
  const image = `data:${file.mimeType.toLowerCase()};base64,${file.buffer.toString("base64")}`;
  const result = await callNox("/api/v1/ai/image-analysis-tool", { image, prompt }, deadline);
  if (typeof result.reply !== "string" || !result.reply.trim()) {
    throw Object.assign(new Error("لم تُرجع خدمة Nox وصفًا صالحًا للصورة."), { statusCode: 502 });
  }
  return result.reply.slice(0, 12000);
}

async function sendToNoxGemini(prompt, instruction, deadline) {
  if (typeof prompt !== "string" || !prompt.trim()) throw new Error("نص الطلب إلى Gemini فارغ.");
  if (prompt.length > 30000) throw Object.assign(new Error("تجاوز نص الطلب الحد المسموح لـ Gemini."), { statusCode: 413 });
  const result = await callNox("/api/v1/ai/gemini", { prompt, instruction }, deadline);
  if (typeof result.response !== "string" || !result.response.trim()) {
    throw Object.assign(new Error("لم تُرجع Gemini نتيجة قابلة للاستخدام."), { statusCode: 502 });
  }
  return result.response;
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

export default async function handler(req, res) {
  try {
    const requestUrl = new URL(req.url, "https://fahem.app");
    const action = requestUrl.searchParams.get("task") || requestUrl.pathname.split("/").filter(Boolean).at(-1);
    if (action === "health" && req.method === "GET") {
      return json(res, 200, {
        ok: true,
        service: "fahem-web-vercel",
        noxConfigured: Boolean(getNoxApiKey()),
      });
    }
    if (req.method !== "POST") return json(res, 405, { error: "الطريقة غير مسموحة." });
    await requireStudent(req);

    if (action === "analyze") {
      const contentType = req.headers["content-type"] || "";
      if (!contentType.toLowerCase().startsWith("multipart/form-data")) return json(res, 415, { error: "ارفع الصورة بصيغة multipart/form-data." });
      const body = await readBody(req, MAX_IMAGE_BYTES + 256 * 1024);
      const { fields, file } = parseMultipart(body, contentType);
      if (!file || file.fieldName !== "image") return json(res, 400, { error: "اختر صورة واضحة للدرس أولًا." });
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.mimeType.toLowerCase())) return json(res, 415, { error: "يدعم تحليل الصور صيغ JPG وPNG وWEBP فقط." });
      try {
        const deadline = Date.now() + 50000;
        const imageAnalysis = await analyzeImageWithNox(file, NOX_IMAGE_PROMPT, deadline);
        const prompt = lessonPrompt(String(fields.subject || ""), String(fields.level || "متوازن"), imageAnalysis);
        const reply = await sendToNoxGemini(prompt, "أعد كائن JSON صالحًا فقط، بالعربية، مطابقًا تمامًا للمفاتيح والأنواع المحددة في الطلب.", deadline);
        return json(res, 200, { data: safeJson(reply) });
      } catch (error) { return json(res, error.statusCode || 502, { error: error.message || "تعذر تحليل الصورة الآن." }); }
    }

    if (action === "grade") {
      const body = await readBody(req, 2 * 1024 * 1024);
      let input;
      try { input = JSON.parse(body.toString("utf8")); }
      catch { return json(res, 400, { error: "صيغة البيانات غير صحيحة." }); }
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

    if (action === "chat") {
      const contentType = req.headers["content-type"] || "";
      let input = {};
      let file = null;
      if (contentType.toLowerCase().startsWith("multipart/form-data")) {
        const body = await readBody(req, MAX_IMAGE_BYTES + 256 * 1024);
        const parsed = parseMultipart(body, contentType);
        input = parsed.fields;
        file = parsed.file;
        if (file && file.fieldName !== "image") return json(res, 400, { error: "اسم حقل الصورة غير صالح." });
        if (file && !file.mimeType.toLowerCase().startsWith("image/")) return json(res, 415, { error: "الملف المرفق ليس صورة مدعومة." });
      } else {
        const body = await readBody(req, 2 * 1024 * 1024);
        try { input = JSON.parse(body.toString("utf8")); }
        catch { return json(res, 400, { error: "صيغة البيانات غير صحيحة." }); }
      }
      const question = String(input.question || input.prompt || "").trim().slice(0, 8000);
      const context = String(input.context || "").slice(0, 8000);
      if (!question && !file) return json(res, 400, { error: "اكتب سؤالك أو أرفق صورة أولًا." });
      const taskPrompt = `أنت لوز، رفيق طالب عربي ودود. أجب بالعربية بوضوح وبساطة وباختصار مناسب. اعتمد على محتوى الدرس التالي عند صلته بالسؤال، وإذا تجاوزت المحتوى فنبّه الطالب.\nمحتوى الدرس: ${context || "لا يوجد درس مفتوح حاليًا."}\nسؤال الطالب: ${question || "صف محتوى الصورة المرفقة."}`;
      try {
        let reply;
        if (file) {
          const deadline = Date.now() + 50000;
          const imageAnalysis = await analyzeImageWithNox(file, NOX_IMAGE_PROMPT, deadline);
          const prompt = `${taskPrompt}\n\nقراءة Nox للصورة المرفقة:\n${imageAnalysis}`;
          reply = await sendToNoxGemini(prompt, "أجب بالعربية عن سؤال الطالب اعتمادًا على سياق الدرس وقراءة الصورة. لا تخترع ما لا يظهر.", deadline);
        } else reply = await forward(taskPrompt);
        return json(res, 200, { reply });
      } catch (error) { return json(res, error.statusCode || 502, { error: error.message || "تعذر إرسال السؤال أو تحليل الصورة الآن." }); }
    }

    return json(res, 404, { error: "مسار الخدمة غير موجود." });
  } catch (error) {
    if (res.headersSent || res.destroyed) return;
    return json(res, error.statusCode || 500, { error: error.message || "حدث خطأ غير متوقع في الخادم." });
  }
}
