// لقطات شاشة الكاميرا: البث المباشر، ثم المراجعة، ثم العرض على الجوال.
import { writeFile, mkdir } from 'node:fs/promises';
const CDP = 'http://127.0.0.1:9222';
const SITE = process.env.SITE || 'http://127.0.0.1:3000';
const OUT = process.env.OUT || '/tmp/cam';
const pages = await (await fetch(`${CDP}/json/list`)).json();
const target = pages.find((t) => t.type === 'page');
const ws = new WebSocket(target.webSocketDebuggerUrl);
let id = 0; const pending = new Map();
const send = (method, params = {}) => { const i = ++id; ws.send(JSON.stringify({ id: i, method, params })); return new Promise((r) => pending.set(i, r)); };
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); } };
await new Promise((r) => { ws.onopen = r; });
await send('Page.enable');
await send('Runtime.enable');
await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
const { route } = await import('./mocks.mjs');
ws.addEventListener('message', async (ev) => {
  const m = JSON.parse(ev.data);
  if (m.method !== 'Fetch.requestPaused') return;
  const { requestId, request } = m.params;
  if (request.method === 'OPTIONS') return send('Fetch.fulfillRequest', { requestId, responseCode: 204, responseHeaders: [{ name: 'Access-Control-Allow-Origin', value: '*' }, { name: 'Access-Control-Allow-Headers', value: '*' }, { name: 'Access-Control-Allow-Methods', value: '*' }] });
  const mocked = route(request.url);
  if (mocked) return send('Fetch.fulfillRequest', { requestId, ...mocked });
  return send('Fetch.continueRequest', { requestId });
});
await mkdir(OUT, { recursive: true });
const SESSION = JSON.stringify({ access_token: 'test-token', refresh_token: 'test-refresh', expires_at: Date.now() + 86400000, user: { id: 'user-1', email: 'student@example.com', created_at: '2026-11-01T00:00:00Z' } });
await send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('sada.session', ${JSON.stringify(SESSION)});sessionStorage.setItem('sada.splash','done');localStorage.setItem('sada.theme','light');` });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const evalJs = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true })).result?.value;
const shoot = async (name) => {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  await writeFile(`${OUT}/${name}.png`, Buffer.from(data, 'base64'));
  console.log('saved', name);
};

for (const [label, w, h] of [['desk', 1440, 900], ['mob', 430, 900]]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
  await send('Page.navigate', { url: `${SITE}/new` });
  await wait(1900);
  await evalJs(`document.querySelector('[data-mode="image"]')?.click()`);
  await wait(600);
  await shoot(`create-${label}-image`);
  await evalJs(`document.querySelector('[data-mode="camera"]')?.click()`);
  await wait(700);
  await shoot(`cam-${label}-empty`);
  await evalJs(`document.querySelector('[data-action="open-camera"]')?.click()`);
  await wait(2500);
  await shoot(`cam-${label}-live`);
  await evalJs(`document.querySelector('[data-action="capture-photo"]')?.click()`);
  await wait(1400);
  await shoot(`cam-${label}-review`);
  await evalJs(`document.querySelector('[data-action="use-photo"]')?.click()`);
  await wait(900);
  await shoot(`cam-${label}-used`);
}
ws.close(); process.exit(0);
