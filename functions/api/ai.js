
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "../../config.js";

// Cloudflare Pages Function: functions/api/ai.js -> /api/ai

const NOX_BASE = "https://nox.bmg-inc.web.id";
const AI_ENDPOINT = "https://www.monte-dev.online/api/ai/gemini-chat";

// Nox API Key
const NOX_API_KEY = "nox_OWTBt9ub5lsL7tvw3uozRQiDaxrIUSwDPb-KIQio9DfkX8z8Gs7F";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_BODY_BYTES = MAX_IMAGE_BYTES + 256 * 1024;
const MAX_NOX_REQUEST_BYTES = 15 * 1024 * 1024;
const NOX_CALL_TIMEOUT_MS = 22000;

const NOX_IMAGE_PROMPT =
  "حلل الصورة التعليمية بدقة. استخرج النص والعناصر والرسوم والعلاقات الظاهرة، وبيّن مواضع عدم الوضوح. لا تخترع معلومات غير موجودة في الصورة. أجب بالعربية وصفًا منظمًا ومباشرًا.";

const requestWindows = new Map();

const responseHeaders = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: responseHeaders,
  });
}

function fail(message, status = 400) {
  const error = new Error(message);
  error.statusCode = status;
  return error;
}

function contentLengthTooLarge(request, limit) {
  const header = request.headers.get("content-length");
  return header !== null && Number(header) > limit;
}

async function readJson(request, maxBytes = 2 * 1024 * 1024) {
  if (contentLengthTooLarge(request, maxBytes)) {
    throw fail("حجم البيانات أكبر من الحد المسموح.", 413);
  }

  const raw = await request.text();

  if (new TextEncoder().encode(raw).byteLength > maxBytes) {
    throw fail("حجم البيانات أكبر من الحد المسموح.", 413);
  }

  try {
    return JSON.parse(raw);
  } catch {
    throw fail("صيغة البيانات غير صحيحة.", 400);
  }
}

async function readMultipart(request) {
  if (contentLengthTooLarge(request, MAX_BODY_BYTES)) {
    throw fail(
      "حجم الطلب أكبر من الحد المسموح. قلّل حجم الصورة وحاول مجددًا.",
      413
    );
  }

  let form;

  try {
    form = await request.formData();
  } catch {
    throw fail(
      "تعذر قراءة الصورة. أعد اختيار الملف وحاول مجددًا.",
      400
    );
  }

  const fields = {};
  let file = null;

  for (const [name, value] of form.entries()) {
    if (
      value &&
      typeof value !== "string" &&
      typeof value.arrayBuffer === "function"
    ) {
      file = {
        fieldName: name,
        filename: value.name || "upload",
        mimeType: (value.type || "application/octet-stream").toLowerCase(),
        size: value.size,
        blob: value,
      };
    } else {
      fields[name] = String(value);
    }
  }

  if (file && file.size > MAX_IMAGE_BYTES) {
    throw fail(
      "حجم الصورة بعد فكها أكبر من 10 ميجابايت. اختر صورة أصغر.",
      413
    );
  }

  return { fields, file };
}

function bytesToBase64(bytes) {
  if (typeof bytes.toBase64 === "function") {
    return bytes.toBase64();
  }

  let binary = "";
  const chunkSize = 0x8000;

  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(offset, offset + chunkSize)
    );
  }

  return btoa(binary);
}

async function requireStudent(request) {
  const base = String(SUPABASE_URL || "").replace(/\/$/, "");
  const key = String(SUPABASE_PUBLISHABLE_KEY || "");

  if (!base || !key) {
    throw fail("إعداد Supabase غير مكتمل.", 503);
  }

  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer\s+(.+)$/i)?.[1];

  if (!token) {
    throw fail(
      "سجّل الدخول بحسابك قبل استخدام خدمات الذكاء الاصطناعي.",
      401
    );
  }

  let check;

  try {
    check = await fetch(`${base}/auth/v1/user`, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw fail("تعذر الاتصال بخدمة التحقق من حساب Supabase.", 502);
  }

  if (!check.ok) {
    throw fail("انتهت جلسة الدخول. سجّل الدخول مجددًا.", 401);
  }

  let user;

  try {
    user = await check.json();
  } catch {
    throw fail("تعذر التحقق من حساب الطالب.", 401);
  }

  if (!user?.id) {
    throw fail("تعذر التحقق من حساب الطالب.", 401);
  }

  const now = Date.now();
  const current = requestWindows.get(user.id);

  if (!current || now - current.start > 600000) {
    requestWindows.set(user.id, {
      start: now,
      count: 1,
    });
  } else if (current.count >= 30) {
    throw fail(
      "وصلت إلى حد الاستخدام المؤقت. جرّب بعد قليل.",
      429
    );
  } else {
    current.count += 1;
  }

  return user.id;
}

function lessonPrompt(subject, level, imageAnalysis) {
  return `أنت مدرس عربي خبير. حوّل قراءة الصورة التالية إلى درس واضح، ولا تضف حقائق لا تسندها القراءة. المادة المختارة: ${subject || "اكتشف تلقائيًا"}. مستوى الشرح: ${level || "متوازن"}. قراءة Nox للصورة:
${String(imageAnalysis || "").slice(0, 14000)}

أعد JSON فقط بهذه الحقول:
{"title":"","subject":"","description":"","image_description":"","explanation":"","summary":"","key_points":[""],"terms":[{"term":"","definition":""}],"concept_map":{"root":"","branches":[{"title":"","children":[""]}]},"questions":[{"id":"q1","type":"fill|why|short|true_false|mcq","question":"","answer":"","explanation":"","options":[],"topic":""}]}

اجعل image_description وصفًا موجزًا لما ظهر في الصورة، وأنشئ 6-8 أسئلة متوازنة وأجوبة نموذجية. الأسئلة الحرة تقبل المعنى لا التطابق الحرفي. أجب بالعربية، واذكر موضع الغموض إذا لم تحسمه قراءة الصورة.`;
}

function gradePrompt(question, answer, expected, context) {
  return `قيّم إجابة طالب مقارنة بالسؤال والإجابة النموذجية ومحتوى الدرس. قيّم المعنى لا التطابق الحرفي، واسمح بالمرادفات والاختلافات الصحيحة. لا تخمّن. أعد JSON فقط:
{"verdict":"correct|partially_correct|incorrect|uncertain","score":0,"explanation":"","model_answer":""}

السؤال: ${question}
إجابة الطالب: ${answer}
الإجابة النموذجية: ${expected}
محتوى الدرس: ${context}`;
}

async function callNox(path, payload, deadline, noxApiKey) {
  if (!noxApiKey) {
    throw fail("مفتاح Nox غير مضبوط.", 503);
  }

  const body = JSON.stringify(payload);

  if (
    new TextEncoder().encode(body).byteLength >
    MAX_NOX_REQUEST_BYTES
  ) {
    throw fail("تجاوز طلب الصورة الحد الأقصى لخدمة Nox.", 413);
  }

  const timeout = Math.min(
    NOX_CALL_TIMEOUT_MS,
    deadline - Date.now()
  );

  if (timeout <= 0) {
    throw fail("انتهت مهلة معالجة الصورة.", 504);
  }

  let response;

  try {
    response = await fetch(`${NOX_BASE}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${noxApiKey}`,
        "Content-Type": "application/json",
      },
      body,
      signal: AbortSignal.timeout(timeout),
    });
  } catch (error) {
    const timedOut =
      error?.name === "TimeoutError" ||
      error?.name === "AbortError";

    throw fail(
      timedOut
        ? "انتهت مهلة الاتصال بخدمة Nox."
        : "تعذر الاتصال بخدمة Nox.",
      timedOut ? 504 : 502
    );
  }

  let result;

  try {
    result = await response.json();
  } catch {
    throw fail("أعادت خدمة Nox استجابة غير صالحة.", 502);
  }

  if (
    !response.ok ||
    result?.success === false ||
    result?.error
  ) {
    if (response.status === 401) {
      throw fail(
        "رفضت Nox المفتاح الموجود في وظيفة Cloudflare. تحقق من صلاحيته.",
        502
      );
    }

    if (response.status === 403) {
      throw fail(
        "المفتاح لا يملك صلاحية استخدام أداة Nox المطلوبة.",
        502
      );
    }

    if (response.status === 402) {
      throw fail(
        "رصيد حساب Nox غير كافٍ لتنفيذ الطلب.",
        502
      );
    }

    if (response.status === 429) {
      throw fail(
        "وصلت إلى حد طلبات Nox. انتظر قليلًا ثم حاول مجددًا.",
        429
      );
    }

    const detail =
      typeof result?.error === "string"
        ? result.error
        : (
            result?.error?.message ||
            result?.message ||
            ""
          );

    const safeDetail = String(detail)
      .replace(/[\r\n]+/g, " ")
      .slice(0, 240);

    throw fail(
      safeDetail
        ? `رفضت Nox الطلب (${response.status}): ${safeDetail}`
        : `تعذر تنفيذ الطلب عبر Nox (${response.status}).`,
      502
    );
  }

  return result;
}

async function analyzeImageWithNox(
  file,
  prompt,
  deadline,
  noxApiKey
) {
  if (
    !file ||
    !["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(
      file.mimeType
    )
  ) {
    throw fail(
      "يدعم تحليل الصور صيغ JPG وPNG وWEBP فقط.",
      415
    );
  }

  if (file.size > MAX_IMAGE_BYTES) {
    throw fail(
      "حجم الصورة بعد فكها أكبر من 10 ميجابايت. اختر صورة أصغر.",
      413
    );
  }

  const bytes = new Uint8Array(
    await file.blob.arrayBuffer()
  );

  const normalizedMime =
    file.mimeType === "image/jpg"
      ? "image/jpeg"
      : file.mimeType;

  const image =
    `data:${normalizedMime};base64,${bytesToBase64(bytes)}`;

  const result = await callNox(
    "/api/v1/ai/image-analysis-tool",
    { image, prompt },
    deadline,
    noxApiKey
  );

  if (
    typeof result.reply !== "string" ||
    !result.reply.trim()
  ) {
    throw fail(
      "لم تُرجع خدمة Nox وصفًا صالحًا للصورة.",
      502
    );
  }

  return result.reply.slice(0, 12000);
}

async function sendToNoxGemini(
  prompt,
  instruction,
  deadline,
  noxApiKey
) {
  if (typeof prompt !== "string" || !prompt.trim()) {
    throw fail("نص الطلب إلى Gemini فارغ.", 400);
  }

  if (prompt.length > 30000) {
    throw fail(
      "تجاوز نص الطلب الحد المسموح لـ Gemini.",
      413
    );
  }

  const result = await callNox(
    "/api/v1/ai/gemini",
    { prompt, instruction },
    deadline,
    noxApiKey
  );

  if (
    typeof result.response !== "string" ||
    !result.response.trim()
  ) {
    throw fail(
      "لم تُرجع Gemini نتيجة قابلة للاستخدام.",
      502
    );
  }

  return result.response;
}

async function forward(prompt) {
  const form = new FormData();

  form.append("prompt", prompt);
  form.append("lang", "ar");

  let response;

  try {
    response = await fetch(AI_ENDPOINT, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(55000),
    });
  } catch {
    throw fail(
      "تعذر الاتصال بخدمة الذكاء الاصطناعي.",
      502
    );
  }

  const body = await response.text();

  if (!response.ok) {
    throw fail(
      `خدمة الذكاء الاصطناعي ردّت بحالة ${response.status}.`,
      502
    );
  }

  let parsed;

  try {
    parsed = JSON.parse(body);
  } catch {
    throw fail(
      "استجابة خدمة الذكاء الاصطناعي ليست JSON صالحًا.",
      502
    );
  }

  if (parsed?.success === false || parsed?.error) {
    throw fail(
      String(
        parsed.error?.message ||
        parsed.error ||
        "تعذر تنفيذ الطلب."
      ),
      502
    );
  }

  const reply =
    parsed?.reply ??
    parsed?.data?.reply ??
    parsed?.choices?.[0]?.message?.content;

  if (!reply) {
    throw fail(
      "لم تُرجع خدمة الذكاء الاصطناعي نتيجة قابلة للاستخدام.",
      502
    );
  }

  return typeof reply === "string"
    ? reply
    : JSON.stringify(reply);
}

function safeJson(source) {
  const clean = String(source)
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");

  try {
    return JSON.parse(clean);
  } catch {
    const start = clean.indexOf("{");
    const end = clean.lastIndexOf("}");

    if (start >= 0 && end > start) {
      try {
        return JSON.parse(
          clean.slice(start, end + 1)
        );
      } catch {
        // handled below
      }
    }

    throw fail(
      "تعذر قراءة بيانات الدرس التي أعادها النموذج.",
      502
    );
  }
}

async function handleRequest(request) {
  // استخدام المفتاح المدمج في هذا الملف
  const noxApiKey = NOX_API_KEY;

  const url = new URL(request.url);

  const action =
    url.searchParams.get("task") ||
    url.pathname.split("/").filter(Boolean).at(-1);

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: responseHeaders,
    });
  }

  if (
    action === "health" &&
    request.method === "GET"
  ) {
    return json({
      ok: true,
      service: "fahem-cloudflare-pages",
      noxConfigured: Boolean(NOX_API_KEY),
    });
  }

  if (request.method !== "POST") {
    return json(
      { error: "الطريقة غير مسموحة." },
      405
    );
  }

  await requireStudent(request);

  // تحليل صورة الدرس
  if (action === "analyze") {
    if (
      !request.headers
        .get("content-type")
        ?.toLowerCase()
        .startsWith("multipart/form-data")
    ) {
      return json(
        {
          error: "ارفع الصورة بصيغة multipart/form-data.",
        },
        415
      );
    }

    const { fields, file } =
      await readMultipart(request);

    if (!file || file.fieldName !== "image") {
      return json(
        {
          error: "اختر صورة واضحة للدرس أولًا.",
        },
        400
      );
    }

    const deadline = Date.now() + 50000;

    let imageAnalysis;

    try {
      imageAnalysis = await analyzeImageWithNox(
        file,
        NOX_IMAGE_PROMPT,
        deadline,
        noxApiKey
      );
    } catch (error) {
      throw fail(
        `مرحلة قراءة الصورة عبر Nox: ${
          error?.message || "فشل تحليل الصورة."
        }`,
        Number(error?.statusCode) || 502
      );
    }

    const prompt = lessonPrompt(
      String(fields.subject || ""),
      String(fields.level || "متوازن"),
      imageAnalysis
    );

    let reply;

    try {
      reply = await sendToNoxGemini(
        prompt,
        "أعد كائن JSON صالحًا فقط، بالعربية، مطابقًا تمامًا للمفاتيح والأنواع المحددة في الطلب.",
        deadline,
        noxApiKey
      );
    } catch (error) {
      throw fail(
        `تمت قراءة الصورة، لكن تعذر إنشاء الدرس عبر Gemini: ${
          error?.message || "فشل إنشاء الدرس."
        }`,
        Number(error?.statusCode) || 502
      );
    }

    return json({
      data: safeJson(reply),
    });
  }

  // تقييم إجابات الطلاب
  if (action === "grade") {
    const input = await readJson(request);

    const {
      question,
      answer,
      expected,
      context,
    } = input || {};

    if (
      ![question, answer, expected].every(
        (value) =>
          typeof value === "string" &&
          value.trim()
      )
    ) {
      return json(
        {
          error: "السؤال والإجابة مطلوبان للتقييم.",
        },
        400
      );
    }

    const reply = await forward(
      gradePrompt(
        question,
        answer,
        expected,
        String(context || "")
      )
    );

    const data = safeJson(reply);

    if (
      ![
        "correct",
        "partially_correct",
        "incorrect",
        "uncertain",
      ].includes(data.verdict)
    ) {
      throw fail(
        "قيمة الحكم التي أعادها النموذج غير معروفة.",
        502
      );
    }

    data.score = Math.max(
      0,
      Math.min(100, Number(data.score) || 0)
    );

    return json({ data });
  }

  // محادثة لوز
  if (action === "chat") {
    const contentType =
      request.headers.get("content-type") || "";

    let input = {};
    let file = null;

    if (
      contentType
        .toLowerCase()
        .startsWith("multipart/form-data")
    ) {
      const parsed = await readMultipart(request);

      input = parsed.fields;
      file = parsed.file;

      if (file && file.fieldName !== "image") {
        return json(
          {
            error: "اسم حقل الصورة غير صالح.",
          },
          400
        );
      }

      if (
        file &&
        ![
          "image/jpeg",
          "image/jpg",
          "image/png",
          "image/webp",
        ].includes(file.mimeType)
      ) {
        return json(
          {
            error: "الملف المرفق ليس صورة مدعومة.",
          },
          415
        );
      }
    } else {
      input = await readJson(request);
    }

    const question = String(
      input.question || input.prompt || ""
    ).trim().slice(0, 8000);

    const context = String(
      input.context || ""
    ).slice(0, 8000);

    if (!question && !file) {
      return json(
        {
          error: "اكتب سؤالك أو أرفق صورة أولًا.",
        },
        400
      );
    }

    const taskPrompt = `أنت لوز، رفيق طالب عربي ودود. أجب بالعربية بوضوح وبساطة وباختصار مناسب. اعتمد على محتوى الدرس التالي عند صلته بالسؤال، وإذا تجاوزت المحتوى فنبّه الطالب.
محتوى الدرس: ${context || "لا يوجد درس مفتوح حاليًا."}
سؤال الطالب: ${question || "صف محتوى الصورة المرفقة."}`;

    let reply;

    if (file) {
      const deadline = Date.now() + 50000;

      let imageAnalysis;

      try {
        imageAnalysis = await analyzeImageWithNox(
          file,
          NOX_IMAGE_PROMPT,
          deadline,
          noxApiKey
        );
      } catch (error) {
        throw fail(
          `مرحلة قراءة الصورة المرفقة عبر Nox: ${
            error?.message || "فشل تحليل الصورة."
          }`,
          Number(error?.statusCode) || 502
        );
      }

      try {
        reply = await sendToNoxGemini(
          `${taskPrompt}\n\nقراءة Nox للصورة المرفقة:\n${imageAnalysis}`,
          "أجب بالعربية عن سؤال الطالب اعتمادًا على سياق الدرس وقراءة الصورة. لا تخترع ما لا يظهر.",
          deadline,
          noxApiKey
        );
      } catch (error) {
        throw fail(
          `تمت قراءة الصورة، لكن تعذر إعداد رد لوز عبر Gemini: ${
            error?.message || "فشل إعداد الرد."
          }`,
          Number(error?.statusCode) || 502
        );
      }
    } else {
      reply = await forward(taskPrompt);
    }

    return json({ reply });
  }

  return json(
    { error: "مسار الخدمة غير موجود." },
    404
  );
}

export async function onRequest({ request }) {
  try {
    return await handleRequest(request);
  } catch (error) {
    const status =
      Number(error?.statusCode) || 500;

    const message =
      error?.message ||
      "حدث خطأ غير متوقع في الخادم.";

    return json(
      { error: message },
      status
    );
  }
}
