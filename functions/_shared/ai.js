import { KEYS, withKeys } from './keys.js';
// طبقة الذكاء الاصطناعي لصَدى.
// الترتيب: Theresav (Gemini) ثم Nox ثم Nezuko. أي واحد ينجح، بنستخدمه.
// كل المفاتيح هنا على السيرفر فقط، ولا تُرسل للمتصفح أبداً.

const THERESAV_BASE = 'https://api.theresav.eu/api/ai/gemini';
const THERESAV_KEY = KEYS.THERESAV_KEY;

const NOX_BASE = 'https://nox.bmg-inc.web.id';
const NOX_KEY = KEYS.NOX_KEY;

const NEZUKO_ENDPOINT = 'https://api.nezuko-wa.web.id/api/ai/gemini-chat';

const MAX_PROMPT_FOR_GET = 3500;

export class AIError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

/* ------------------------------ مساعدات ------------------------------ */

export function parseJsonReply(text) {
  const cleaned = String(text || '')
    .replace(/^\uFEFF/, '')
    .replace(/^\s*```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try { return JSON.parse(cleaned); } catch { /* جرّب استخراج */ }
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start !== -1 && end > start) {
    try { return JSON.parse(cleaned.slice(start, end + 1)); } catch { return null; }
  }
  return null;
}

function bytesToBase64(bytes) {
  if (typeof bytes.toBase64 === 'function') return bytes.toBase64();
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/* ------------------------------ المزودون ------------------------------ */

async function viaTheresav(prompt, timeout) {
  if (prompt.length > MAX_PROMPT_FOR_GET) throw new AIError('prompt-too-long', 413);
  const url = new URL(THERESAV_BASE);
  url.searchParams.set('prompt', prompt);
  url.searchParams.set('chatId', 'sada');
  let response;
  try {
    response = await fetch(url.toString(), {
      headers: { 'x-apikey': THERESAV_KEY },
      signal: AbortSignal.timeout(timeout),
    });
  } catch {
    throw new AIError('تعذر الوصول إلى خدمة Gemini.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.status !== true) throw new AIError('Gemini رجّع رد غير صالح.');
  const text = typeof data.result === 'string' ? data.result.trim() : '';
  if (!text) throw new AIError('Gemini رجّع رد فاضي.');
  return text;
}

async function viaNox(prompt, system, timeout) {
  let response;
  try {
    response = await fetch(`${NOX_BASE}/api/v1/ai/gemini`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${NOX_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, instruction: system || 'أجب بالعربية بوضوح.' }),
      signal: AbortSignal.timeout(timeout),
    });
  } catch {
    throw new AIError('تعذر الوصول إلى Nox.');
  }
  const data = await response.json().catch(() => null);
  if (response.status === 429) throw new AIError('الخدمة مزدحمة، جرّب بعد شوية.', 429);
  const text = typeof data?.response === 'string' ? data.response.trim() : '';
  if (!response.ok || !text) throw new AIError('Nox رجّع رد غير صالح.');
  return text;
}

async function viaNezuko(prompt, timeout) {
  const form = new FormData();
  form.append('prompt', prompt);
  form.append('lang', 'ar');
  let response;
  try {
    response = await fetch(NEZUKO_ENDPOINT, { method: 'POST', body: form, signal: AbortSignal.timeout(timeout) });
  } catch {
    throw new AIError('تعذر الوصول إلى خدمة الذكاء الاصطناعي.');
  }
  const data = await response.json().catch(() => null);
  if (response.status === 429) throw new AIError('الخدمة مزدحمة، جرّب بعد شوية.', 429);
  const text = typeof data?.reply === 'string' ? data.reply.trim() : '';
  if (!response.ok || data?.success !== true || !text) throw new AIError('الخدمة رجّعت رد غير صالح.');
  return text;
}

// المزود الرسمي: يُستخدم أولاً عند ضبط GEMINI_API_KEY
async function viaGemini(env, parts, timeout) {
  const model = env.GEMINI_MODEL || 'gemini-flash-latest';
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': env.GEMINI_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts }] }),
    signal: AbortSignal.timeout(timeout),
  });
  const data = await response.json().catch(() => null);
  const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
  if (!response.ok || !text) throw new AIError(`Gemini API فشل (${response.status}).`);
  return text;
}

/* ------------------------------ الواجهة ------------------------------ */

/**
 * نص فقط. بيجرّب Theresav أولاً (أرخص وأسرع)، وبعدها Nox، وبعدها Nezuko.
 */
export async function askText(prompt, { system = '', timeout = 55_000, env: rawEnv } = {}) {
  const env = withKeys(rawEnv);
  const attempts = [];
  if (env?.GEMINI_API_KEY) attempts.push(() => viaGemini(env, [{ text: `${system}\n\n${prompt}` }], timeout));
  if (prompt.length <= MAX_PROMPT_FOR_GET) attempts.push(() => viaTheresav(prompt, timeout));
  attempts.push(() => viaNox(prompt, system, timeout));
  attempts.push(() => viaNezuko(prompt, timeout));

  let lastError = null;
  for (const attempt of attempts) {
    try { return await attempt(); }
    catch (error) { lastError = error; }
  }
  throw new AIError(lastError?.message || 'كل خدمات الذكاء الاصطناعي فشلت.', 502);
}

/**
 * صورة + تعليمات. Nox عنده أداة تحليل صور بتاخد data URI،
 * ولو فشلت بنستخدم Nezuko اللي بياخد الصورة في الـ FormData.
 */
export async function askVision(file, prompt, { timeout = 70_000, env: rawEnv } = {}) {
  const env = withKeys(rawEnv);
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const mime = file.type || 'image/jpeg';

  if (env?.GEMINI_API_KEY) {
    try {
      return await viaGemini(env, [{ text: prompt }, { inline_data: { mime_type: mime, data: bytesToBase64(bytes) } }], timeout);
    } catch { /* نكمل على المزودين الاحتياطيين */ }
  }

  try {
    const dataUri = `data:${mime};base64,${bytesToBase64(bytes)}`;
    const response = await fetch(`${NOX_BASE}/api/v1/ai/image-analysis-tool`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${NOX_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: dataUri, prompt }),
      signal: AbortSignal.timeout(timeout),
    });
    const data = await response.json().catch(() => null);
    const text = typeof data?.response === 'string' ? data.response.trim() : (typeof data?.result === 'string' ? data.result.trim() : '');
    if (response.ok && text) return text;
  } catch { /* نكمل على Nezuko */ }

  const form = new FormData();
  form.append('prompt', prompt);
  form.append('lang', 'ar');
  form.append('image', file, file.name || 'page.jpg');
  const response = await fetch(NEZUKO_ENDPOINT, { method: 'POST', body: form, signal: AbortSignal.timeout(timeout) });
  const data = await response.json().catch(() => null);
  const text = typeof data?.reply === 'string' ? data.reply.trim() : '';
  if (!response.ok || data?.success !== true || !text) throw new AIError('تعذر قراءة الصورة. جرّب صورة أوضح.');
  return text;
}
