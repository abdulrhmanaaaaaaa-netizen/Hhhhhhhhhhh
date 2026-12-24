import { requireUser, json } from '../../_shared/supabase.js';

const MAX_BYTES = 25 * 1024 * 1024;
const ALLOWED = new Set(['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/x-m4a']);

function extractText(value, depth = 0) {
  if (depth > 4 || value == null) return '';
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = extractText(item, depth + 1);
      if (found) return found;
    }
    return '';
  }
  if (typeof value !== 'object') return '';
  for (const key of ['transcript', 'text', 'transcription', 'result', 'data', 'output']) {
    if (key in value) {
      const found = extractText(value[key], depth + 1);
      if (found) return found;
    }
  }
  return '';
}

// تفريغ تسجيل صوتي إلى نص. المفتاح يبقى على الخادم ولا يصل إلى المتصفح.
export async function onRequestPost({ request, env }) {
  let user;
  try {
    user = await requireUser(request, env);
  } catch (error) {
    return json({ error: 'سجّل الدخول أولًا لتفريغ التسجيل.' }, error.status || 401);
  }

  const type = String(request.headers.get('content-type') || 'audio/webm').split(';')[0].trim();
  if (type && !ALLOWED.has(type)) {
    return json({ error: 'صيغة التسجيل غير مدعومة.' }, 415);
  }

  const buffer = await request.arrayBuffer();
  if (!buffer || buffer.byteLength < 1200) {
    return json({ error: 'التسجيل قصير جدًا. تحدّث عشر ثوانٍ على الأقل.' }, 400);
  }
  if (buffer.byteLength > MAX_BYTES) {
    return json({ error: 'التسجيل أكبر من ٢٥ ميجابايت.' }, 413);
  }

  const endpoint = env?.STT_ENDPOINT;
  if (!endpoint) {
    return json({
      error: 'خدمة التفريغ الصوتي غير مضبوطة على الخادم. أضف STT_ENDPOINT و STT_API_KEY في إعدادات Cloudflare، أو اكتب النص بنفسك.',
    }, 503);
  }

  let url;
  try {
    url = new URL(endpoint);
  } catch {
    return json({ error: 'عنوان خدمة التفريغ غير صالح.' }, 500);
  }
  url.searchParams.set('lang', 'ar');
  if (env.STT_API_KEY) url.searchParams.set('api_key', env.STT_API_KEY);

  try {
    const form = new FormData();
    form.append('file', new Blob([buffer], { type: type || 'audio/webm' }), 'lesson.webm');
    form.append('lang', 'ar');
    const response = await fetch(url.toString(), { method: 'POST', body: form });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      return json({ error: payload?.error || 'تعذّر تفريغ التسجيل. حاول مرة أخرى.' }, 502);
    }
    const text = extractText(payload);
    if (!text) return json({ error: 'لم نتمكّن من فهم التسجيل. أعد التسجيل في مكان أهدأ.' }, 422);
    return json({ text });
  } catch {
    return json({ error: 'تعذّر الوصول إلى خدمة التفريغ. حاول بعد قليل.' }, 502);
  }
}
