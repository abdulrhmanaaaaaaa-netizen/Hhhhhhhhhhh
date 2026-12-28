// لقطات الرئيسية على عروض مختلفة، للتحقق من التوازن عند تغيير حجم النافذة.
import { writeFile, mkdir } from 'node:fs/promises';
const CDP = 'http://127.0.0.1:9222';
const SITE = process.env.SITE || 'http://127.0.0.1:3000';
const OUT = process.env.OUT || '/tmp/widths';
const PATH = process.env.PATHNAME || '/';
const PREFIX = process.env.PREFIX || 'w';
const HEIGHT = Number(process.env.HEIGHT || 900);
const FULL = process.env.FULL === '1';
const widths = (process.env.WIDTHS || '1680,1440,1280,1100,980,820,760,600,430').split(',').map(Number);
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
for (const w of widths) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: HEIGHT, deviceScaleFactor: 1, mobile: w < 600 });
  await send('Page.navigate', { url: SITE + PATH });
  await new Promise((r) => setTimeout(r, 1500));
  const params = { format: 'png' };
  if (FULL) params.captureBeyondViewport = true;
  const { data } = await send('Page.captureScreenshot', params);
  await writeFile(`${OUT}/${PREFIX}-${w}.png`, Buffer.from(data, 'base64'));
  const overflow = await send('Runtime.evaluate', { expression: 'document.documentElement.scrollWidth - document.documentElement.clientWidth', returnByValue: true });
  console.log(`${PREFIX}-${w}.png  overflow=${overflow.result?.value}px`);
}
ws.close(); process.exit(0);
