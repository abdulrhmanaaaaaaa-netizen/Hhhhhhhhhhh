// اكتب مفاتيحك هنا بين علامتي التنصيص. هذا الملف يعمل على السيرفر فقط.
// لا ترفع المشروع على مستودع عام، ولا تنقل هذه المفاتيح إلى app.js أو config.js.
export const KEYS = {
  NOX_KEY: 'nox_OWTBt9ub5lsL7tvw3uozRQiDaxrIUSwDPb-KIQio9DfkX8z8Gs7F',
  THERESAV_KEY: 'KHR8f',
  GEMINI_API_KEY: '',
  STT_ENDPOINT: 'https://2b.exrproto.com/api/stt/public',
  STT_API_KEY: 'free_bot_2026',
};

// قيمة Cloudflare (إن وُجدت) لها الأولوية، وإلا تُستخدم القيمة المكتوبة أعلاه
export function withKeys(env = {}) {
  const out = { ...env };
  for (const [name, value] of Object.entries(KEYS)) if (!out[name]) out[name] = value;
  return out;
}
