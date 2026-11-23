'use strict';

// واجهات Gemini ورفع الصور الواردة في كود المستخدم.
// المرفق لا يحتوي مفتاح Google Gemini؛ هذه الواجهة الوسيطة لا تستخدم مفتاحًا منفصلًا.
const GEMINI_URL = 'https://api.nezuko-wa.web.id/api/ai/gemini-chat';
const UPLOAD_URL = 'https://api.nezuko-wa.web.id/api/tools/uploads-files';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
const MAX_REQUEST = 8 * 1024 * 1024;

function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_REQUEST) throw Object.assign(new Error('حجم الطلب كبير. قللي حجم الصورة.'), { status: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { throw Object.assign(new Error('صيغة الطلب غير صحيحة.'), { status: 400 }); }
}

async function uploadImage(image) {
  if (!image || typeof image.base64 !== 'string') return null;
  const buffer = Buffer.from(image.base64, 'base64');
  if (!buffer.length || buffer.length > 5 * 1024 * 1024) throw new Error('حجم الصورة غير صالح أو أكبر من 5 ميغابايت.');
  const mime = /^image\/(jpeg|png|webp|gif)$/.test(image.mimeType) ? image.mimeType : 'image/jpeg';
  const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : mime.includes('gif') ? 'gif' : 'jpg';
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mime }), `image_${Date.now()}.${ext}`);
  const response = await fetch(UPLOAD_URL, { method: 'POST', body: form, signal: AbortSignal.timeout(60000) });
  const raw = await response.text();
  let data;
  try { data = JSON.parse(raw); } catch { data = {}; }
  if (!response.ok || !data.success || !data.url) throw new Error(data.error || 'فشل رفع الصورة إلى الخدمة.');
  return data.url;
}

const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url, `http://${req.headers.host || 'localhost'}`).pathname;
  if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
    const file = fs.readFileSync(path.join(ROOT, 'index.html'));
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': file.length, 'Cache-Control': 'no-store' });
    return res.end(file);
  }
  if (req.method === 'GET' && pathname === '/health') return json(res, 200, { ok: true });
  if (req.method !== 'POST' || pathname !== '/api/chat') return json(res, 404, { success: false, error: 'المسار غير موجود.' });

  try {
    const body = await readJson(req);
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt && !body.image) return json(res, 400, { success: false, error: 'اكتبي سؤالًا أو أرفقي صورة.' });
    if (prompt.length > 8000) return json(res, 413, { success: false, error: 'الرسالة طويلة جدًا.' });

    let imageUrl = null;
    if (body.image) imageUrl = await uploadImage(body.image);
    const payload = { prompt: prompt || 'اشرح هذه الصورة بالتفصيل.', lang: 'ar-SA' };
    if (imageUrl) payload.image = imageUrl;

    const upstream = await fetch(GEMINI_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0', 'Accept': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(90000)
    });
    const raw = await upstream.text();
    let result;
    try { result = JSON.parse(raw); } catch { result = null; }
    if (!upstream.ok || !result?.success) {
      const error = result?.error || `واجهة Gemini أعادت HTTP ${upstream.status}.`;
      return json(res, 502, { success: false, error });
    }
    return json(res, 200, {
      success: true,
      reply: result.reply || 'لم يصل نص للرد.',
      model: result.model || 'Gemini',
      elapsed_ms: result.elapsed_ms,
      image_url: result.image_url || imageUrl || null
    });
  } catch (error) {
    console.error('[Gemini server]', error);
    return json(res, error.status || 502, { success: false, error: error.message || 'تعذر الاتصال بخدمة Gemini.' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`الموقع يعمل على http://${HOST}:${PORT}`);
  console.log('افتح الرابط في المتصفح واترك هذه النافذة تعمل. للإيقاف اضغط Ctrl+C.');
});
