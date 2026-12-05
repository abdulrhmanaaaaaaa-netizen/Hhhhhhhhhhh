import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { constants } from "node:fs";

const [html, css, js, config, sql, ai, vercel] = await Promise.all([
  readFile(new URL("./index.html", import.meta.url), "utf8"),
  readFile(new URL("./styles.css", import.meta.url), "utf8"),
  readFile(new URL("./app.js", import.meta.url), "utf8"),
  readFile(new URL("./config.js", import.meta.url), "utf8"),
  readFile(new URL("./database.sql", import.meta.url), "utf8"),
  readFile(new URL("./api/ai.js", import.meta.url), "utf8"),
  readFile(new URL("./vercel.json", import.meta.url), "utf8"),
]);

assert.match(html, /<html lang="ar" dir="rtl">/);
assert.match(html, /id="main-sidebar"/);
assert.match(html, /id="menu-toggle"/);
assert.doesNotMatch(html, /class="mobile-nav"/);
assert.match(html, /id="loz-trigger"/);
assert.match(html, /src="\/loz\.webp"/);
assert.match(js, /let page = "login"/);
assert.match(js, /if \(!user && next !== "login"\) next = "login"/);
assert.match(js, /page = "login"; render\(\); toast\("تم تسجيل الخروج/);
assert.match(js, /function renderSettings\(\)/);
assert.doesNotMatch(js.slice(js.indexOf("function renderSettings()"), js.indexOf("function renderLogin()")), /Supabase|PostgreSQL|service_role/);
assert.match(css, /\.auth-only \.app-shell/);
assert.match(css, /body\.sidebar-open \.sidebar/);
assert.match(css, /\.loz-dock \{ left:/);
assert.match(js, /auth\/v1/);
assert.match(js, /rest\/v1/);
assert.match(ai, /requireStudent/);
assert.match(ai, /auth\/v1\/user/);
assert.match(sql, /enable row level security/i);
assert.match(vercel, /maxDuration/);
await access(new URL("./config.js", import.meta.url), constants.R_OK);
await assert.rejects(access(new URL("./package.json", import.meta.url)));
await assert.rejects(access(new URL("./server.js", import.meta.url)));
console.log("فحوص الواجهة والبوابة والقائمة وغياب package.json نجحت.");
