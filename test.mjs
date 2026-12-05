import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { constants } from "node:fs";
import { Readable } from "node:stream";
import handler from "./api/ai.js";

const [html, css, js, sql, ai, vercel, manifest] = await Promise.all([
  readFile(new URL("./index.html", import.meta.url), "utf8"),
  readFile(new URL("./styles.css", import.meta.url), "utf8"),
  readFile(new URL("./app.js", import.meta.url), "utf8"),
  readFile(new URL("./database.sql", import.meta.url), "utf8"),
  readFile(new URL("./api/ai.js", import.meta.url), "utf8"),
  readFile(new URL("./vercel.json", import.meta.url), "utf8"),
  readFile(new URL("./manus-routes.json", import.meta.url), "utf8"),
]);
assert.match(html, /<html lang="ar" dir="rtl">/);
assert.match(html, /id="main-sidebar"/);
assert.match(html, /id="loz-image-input"/);
assert.match(html, /id="loz-attachment-preview"/);
assert.match(js, /let page = "login"/);
assert.match(js, /function renderProfile\(\)/);
assert.match(js, /body\.append\("image", uploadFile/);
assert.match(js, /function clearChatAttachment\(\)/);
assert.match(css, /\.loz-panel \{ left:20px; right:auto; top:50%/);
assert.match(css, /\.chat-image-preview/);
assert.match(css, /prefers-reduced-motion:reduce/);
assert.match(ai, /requireStudent/);
assert.match(ai, /auth\/v1\/user/);
assert.match(ai, /forward\(taskPrompt, file\)/);
assert.match(sql, /enable row level security/i);
assert.match(vercel, /maxDuration/);
assert.deepEqual(JSON.parse(manifest).routes.map((route) => route.path), ["/"]);
await assert.rejects(access(new URL("./package.json", import.meta.url)));
await assert.rejects(access(new URL("./node_modules", import.meta.url)));
await access(new URL("./loz.webp", import.meta.url), constants.R_OK);

// Authenticate and send a multipart chat request containing prompt, context and a PNG.
const boundary = "----test-boundary";
const part = (name, value) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`);
const imageHeader = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="study.png"\r\nContent-Type: image/png\r\n\r\n`);
const imageBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const body = Buffer.concat([part("prompt", "صف الصورة"), part("lang", "ar"), part("context", "درس علوم"), imageHeader, imageBytes, Buffer.from(`\r\n--${boundary}--\r\n`)]);
let providerForm;
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, options = {}) => {
  if (String(url).endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: "student-1" }), { status: 200 });
  providerForm = options.body;
  return new Response(JSON.stringify({ success: true, reply: "تُظهر الصورة صفحة من درس العلوم." }), { status: 200 });
};
const response = { status: 0, body: "", writeHead(status) { this.status = status; }, end(data) { this.body = String(data ?? ""); } };
const request = Readable.from([body]);
request.method = "POST";
request.url = "/api/ai?task=chat";
request.headers = { authorization: "Bearer test-token", "content-type": `multipart/form-data; boundary=${boundary}` };
await handler(request, response);
globalThis.fetch = originalFetch;
assert.equal(response.status, 200, response.body);
assert.match(JSON.parse(response.body).reply, /تُظهر الصورة/);
assert.ok(providerForm instanceof FormData);
assert.equal(providerForm.get("lang"), "ar");
assert.match(providerForm.get("prompt"), /صف الصورة/);
assert.equal(providerForm.get("image").type, "image/png");
assert.equal(Buffer.from(await providerForm.get("image").arrayBuffer()).toString("hex"), imageBytes.toString("hex"));
console.log("نجحت الاختبارات: RTL، الحساب، واجهة إرفاق الصور، والتحقق من multipart إلى مزود الرؤية.");
