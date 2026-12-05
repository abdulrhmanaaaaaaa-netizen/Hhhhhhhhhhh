import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [html, css, js, server, config, sql, mascot, vercelFn, vercelConfig] = await Promise.all([
  readFile(new URL("./index.html", import.meta.url), "utf8"),
  readFile(new URL("./styles.css", import.meta.url), "utf8"),
  readFile(new URL("./app.js", import.meta.url), "utf8"),
  readFile(new URL("./server.js", import.meta.url), "utf8"),
  readFile(new URL("./config.js", import.meta.url), "utf8"),
  readFile(new URL("./database.sql", import.meta.url), "utf8"),
  readFile(new URL("./loz.webp", import.meta.url)),
  readFile(new URL("./api/ai.js", import.meta.url), "utf8"),
  readFile(new URL("./vercel.json", import.meta.url), "utf8"),
]);

assert.match(html, /<html lang="ar" dir="rtl">/);
assert.match(html, /id="app-content"/);
assert.match(html, /id="loz-panel"/);
assert.match(css, /@media\(max-width:720px\)/);
assert.match(css, /prefers-reduced-motion/);
assert.match(js, /اتصال Supabase مباشر عبر fetch/);
assert.doesNotMatch(js, /supabase-js|esm\.sh|createClient/);
assert.match(js, /auth\/v1/);
assert.match(js, /rest\/v1/);
assert.match(js, /AI_ENDPOINT}\?task=analyze/);
assert.match(js, /AI_ENDPOINT}\?task=grade/);
assert.match(js, /AI_ENDPOINT}\?task=chat/);
assert.match(server, /requireStudent/);
assert.match(server, /api\/health/);
assert.match(server, /auth\/v1\/user/);
assert.match(server, /monte-dev\.online\/api\/ai\/gemini-chat/);
assert.match(vercelFn, /monte-dev\.online\/api\/ai\/gemini-chat/);
assert.match(vercelFn, /bodyParser: false/);
assert.match(vercelFn, /auth\/v1\/user/);
assert.match(vercelFn, /fahem-web-vercel/);
assert.match(vercelConfig, /maxDuration/);
assert.match(js, /compressImageForVercel/);
assert.match(config, /sb_publishable_/);
assert.match(sql, /enable row level security/i);
assert.match(sql, /create index/i);
assert.ok(mascot.length > 10000, "ملف لوز موجود وغير فارغ");
console.log("فحوص الملفات الأساسية نجحت.");
