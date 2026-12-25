import { requireUser, json } from '../../_shared/supabase.js';
import { withKeys } from '../../_shared/keys.js';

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
export async function onRequestPost({ request, env: rawEnv }) {
  const env = withKeys(rawEnv);
  const user = await requireUser(request, env);
  if (!user) return json({ error: 'سجّل الدخول أولًا لتفريغ التسجيل.' }, 401);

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
  // الخدمة تقرأ من رابط: نرفع التسجيل لمجلد المستخدم الخاص، نعطيها رابطًا مؤقتًا، ثم نحذفه
  const mime = type || 'audio/webm';
  const ext = { 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-m4a': 'm4a' }[mime] || 'webm';
  const path = `recordings/${user.id}/${crypto.randomUUID()}.${ext}`;
  const storage = `${user.url}/storage/v1`;
  const auth = { apikey: user.key, Authorization: `Bearer ${user.token}` };

  try {
    const upload = await fetch(`${storage}/object/${path}`, {
      method: 'POST', headers: { ...auth, 'Content-Type': mime }, body: buffer,
    });
    if (!upload.ok) return json({ error: 'تعذّر رفع التسجيل. تأكد من تشغيل 001_sada.sql.' }, 502);

    const signed = await fetch(`${storage}/object/sign/${path}`, {
      method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ expiresIn: 300 }),
    });
    const link = (await signed.json().catch(() => null))?.signedURL;
    if (!signed.ok || !link) return json({ error: 'تعذّر تجهيز رابط التسجيل.' }, 502);

    url.searchParams.set('url', `${storage}${link}`);
    url.searchParams.set('lang', 'ar');
    if (env.STT_API_KEY) url.searchParams.set('api_key', env.STT_API_KEY);

    const response = await fetch(url.toString(), { signal: AbortSignal.timeout(90_000) });
    const payload = await response.json().catch(() => null);
    if (!response.ok) return json({ error: 'تعذّر تفريغ التسجيل. حاول مرة أخرى.' }, 502);
    const text = extractText(payload);
    if (!text) return json({ error: 'لم نتمكّن من فهم التسجيل. أعد التسجيل في مكان أهدأ.' }, 422);
    return json({ text });
  } catch {
    return json({ error: 'تعذّر الوصول إلى خدمة التفريغ. حاول بعد قليل.' }, 502);
  } finally {
    await fetch(`${storage}/object/${path}`, { method: 'DELETE', headers: auth }).catch(() => {});
  }
}
