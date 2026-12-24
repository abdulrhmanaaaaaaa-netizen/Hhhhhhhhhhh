// اختبار متصفح حقيقي: بيعترض طلبات Supabase ويرد ببيانات وهمية، بيصوّر كل شاشة،
// وبيسحب نص الصفحة كتأكيد إنها بترسترش فعلاً.
//
//   1) node --experimental-default-type=module dev-server.mjs
//   2) google-chrome --headless=new --remote-debugging-port=9222 --no-sandbox about:blank
//   3) node tests/browser.mjs

import { writeFile, mkdir } from 'node:fs/promises';

const CDP = process.env.CDP || 'http://127.0.0.1:9222';
const SITE = process.env.SITE || 'http://127.0.0.1:3000';
const OUT = process.env.OUT || '/tmp/shots';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROFILE = { id: 'user-1', display_name: 'حيدر', role: 'student', xp: 340, streak: 6, daily_goal: 3 };
const LESSONS = [
  { id: 'lesson-1', title: 'الخلية النباتية', subject: 'أحياء', score: 80, created_at: new Date().toISOString() },
  { id: 'lesson-2', title: 'الذرة والروابط', subject: 'كيمياء', score: 70, created_at: new Date().toISOString() },
  { id: 'lesson-3', title: 'الحرب العالمية الأولى', subject: 'تاريخ', score: null, created_at: new Date().toISOString() },
];
const SCHEDULE = [
  { id: 's1', title: 'مراجعة الأحياء', day: 0, start_time: '18:00:00', done: true },
  { id: 's2', title: 'حل مسائل كيمياء', day: 1, start_time: '17:30:00', done: false },
];

const json = (data) => ({
  responseCode: 200,
  responseHeaders: [
    { name: 'Content-Type', value: 'application/json' },
    { name: 'Access-Control-Allow-Origin', value: '*' },
  ],
  body: Buffer.from(JSON.stringify(data)).toString('base64'),
});

function route(url) {
  if (!url.includes('supabase.co')) return null;
  if (url.includes('/auth/v1/')) return json({ id: 'user-1', email: 'student@example.com', created_at: '2026-11-01T00:00:00Z' });
  if (url.includes('/rpc/attempts_left')) return json(3);
  if (url.includes('/rpc/leaderboard')) return json([{ display_name: 'مريم', xp: 720, streak: 12 }, { display_name: 'حيدر', xp: 340, streak: 6 }]);
  if (url.includes('/sada_profiles')) return json([PROFILE]);
  if (url.includes('/rpc/public_profile')) return json([{ display_name: 'مريم', xp: 720, streak: 12, lessons: 14, joined: '2026-09-14T00:00:00Z' }]);
  if (url.includes('/sada_schedule')) return json(SCHEDULE);
  if (url.includes('/sada_lessons')) return json(LESSONS);
  return json([]);
}

const pages = await (await fetch(`${CDP}/json/list`)).json();
const target = pages.find((t) => t.type === 'page');
const ws = new WebSocket(target.webSocketDebuggerUrl);
const pending = new Map();
let counter = 0;

function send(method, params = {}) {
  const id = ++counter;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve) => pending.set(id, resolve));
}

ws.onmessage = async (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result); pending.delete(msg.id); return; }
  if (msg.method !== 'Fetch.requestPaused') return;
  const { requestId, request } = msg.params;
  if (request.method === 'OPTIONS') {
    await send('Fetch.fulfillRequest', {
      requestId, responseCode: 204,
      responseHeaders: [
        { name: 'Access-Control-Allow-Origin', value: '*' },
        { name: 'Access-Control-Allow-Headers', value: '*' },
        { name: 'Access-Control-Allow-Methods', value: '*' },
      ],
    });
    return;
  }
  const mocked = route(request.url);
  if (mocked) { await send('Fetch.fulfillRequest', { requestId, ...mocked }); return; }
  await send('Fetch.continueRequest', { requestId });
};

await new Promise((r) => { ws.onopen = r; });
await send('Page.enable');
await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
await mkdir(OUT, { recursive: true });

const SESSION = JSON.stringify({
  access_token: 'test-token', refresh_token: 'test-refresh',
  expires_at: Date.now() + 86400000,
  user: { id: 'user-1', email: 'student@example.com' },
});

let scriptId = null;
async function setSession(on, theme = 'dark') {
  if (scriptId) { await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptId }); scriptId = null; }
  const source = on
    ? `localStorage.setItem('sada.session', ${JSON.stringify(SESSION)});sessionStorage.setItem('sada.splash','done');localStorage.setItem('sada.theme','${theme}');`
    : `localStorage.clear();sessionStorage.clear();`;
  scriptId = (await send('Page.addScriptToEvaluateOnNewDocument', { source })).identifier;
}

async function visit(path, { width = 1440, height = 1000, wait = 2400 } = {}) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
  await send('Page.navigate', { url: SITE + path });
  await sleep(wait);
  const { result } = await send('Runtime.evaluate', {
    expression: 'document.body.innerText.replace(/\\s+/g," ").trim().slice(0,160)',
    returnByValue: true,
  });
  return result.value;
}

async function shot(path, file, opts) {
  const text = await visit(path, opts);
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  await writeFile(`${OUT}/${file}`, Buffer.from(data, 'base64'));
  console.log(`✓ ${file.padEnd(22)} ${text.slice(0, 70)}`);
}


const AUDIT = `(() => {
  const out = { overflow: [], clipped: [], boxes: {}, contrast: [] };
  const vw = window.innerWidth;
  if (document.documentElement.scrollWidth > vw + 1) out.overflow.push('document scrollWidth ' + document.documentElement.scrollWidth + ' > ' + vw);
  const skip = new Set(['sadi','tabbar','hero-visual','welcome-card','auth__aside']);
  document.querySelectorAll('body *').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const cs = getComputedStyle(el);
    if (cs.position === 'fixed' || cs.position === 'absolute') return;
    if ([...skip].some((c) => el.classList.contains(c))) return;
    if (r.right > vw + 2 && cs.overflow !== 'hidden') out.overflow.push(el.className + ' right=' + Math.round(r.right));
    if (cs.overflow === 'hidden' && el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0 && el.children.length === 0)
      out.clipped.push((el.className || el.tagName) + ' ' + el.scrollWidth + '>' + el.clientWidth);
  });
  const pick = (sel) => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), text: (el.innerText||'').replace(/\s+/g,' ').slice(0,40) }; };
  ['h1','.intro-subtitle','.topbar','.panel-heading','.site-foot','.metric-card','.welcome-card','.primary-button','.auth__title'].forEach((s) => { const b = pick(s); if (b) out.boxes[s] = b; });
  const lum = (c) => { const m = c.match(/\d+(\.\d+)?/g); if (!m) return null; const [r,g,b] = m.map(Number).map((v) => { v/=255; return v <= 0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055, 2.4); }); return 0.2126*r + 0.7152*g + 0.0722*b; };
  const bgOf = (el) => { let n = el; while (n && n !== document.documentElement) { const c = getComputedStyle(n).backgroundColor; if (c && !/rgba\(0, 0, 0, 0\)/.test(c)) return c; n = n.parentElement; } return getComputedStyle(document.body).backgroundColor; };
  [['h1','.page-intro h1'],['subtitle','.intro-subtitle'],['navlabel','.nav-label'],['panelh3','.panel-heading h3'],['foot','.site-foot'],['metriclabel','.metric-label'],['rowmeta','.row-meta']].forEach(([name, sel]) => {
    const el = document.querySelector(sel); if (!el) return;
    const a = lum(getComputedStyle(el).color); const b = lum(bgOf(el));
    if (a == null || b == null) return;
    const ratio = (Math.max(a,b) + 0.05) / (Math.min(a,b) + 0.05);
    out.contrast.push(name + ' ' + ratio.toFixed(2));
  });
  return out;
})()`;

async function auditRoute(path, theme = 'light', width = 1440) {
  await setSession(true, theme);
  await visit(path, { wait: 1800, width });
  const { result } = await send('Runtime.evaluate', { expression: AUDIT, returnByValue: true });
  return result.value;
}

for (const theme of ['light', 'dark']) {
  for (const path of ['/', '/library', '/progress', '/profile', '/new', '/leaderboard', '/schedule', '/lesson/lesson-1']) {
    const a = await auditRoute(path, theme);
    console.log(`\n${theme} ${path}`);
    console.log('  overflow:', a.overflow.length ? a.overflow : 'none');
    console.log('  clipped :', a.clipped.length ? a.clipped : 'none');
    console.log('  contrast:', a.contrast.join(' | '));
    console.log('  boxes   :', JSON.stringify(a.boxes).slice(0, 420));
  }
}

await setSession(false);
for (const path of ['/login', '/signup']) {
  await visit(path, { wait: 1500 });
  const { result } = await send('Runtime.evaluate', { expression: AUDIT, returnByValue: true });
  const a = result.value;
  console.log(`\nguest ${path}`);
  console.log('  overflow:', a.overflow.length ? a.overflow : 'none');
  console.log('  clipped :', a.clipped.length ? a.clipped : 'none');
  console.log('  contrast:', a.contrast.join(' | '));
}

for (const path of ['/', '/profile', '/new', '/schedule', '/lesson/lesson-1']) {
  const a2 = await auditRoute(path, 'light', 390);
  console.log(`\nmobile ${path}`);
  console.log('  overflow:', a2.overflow.length ? a2.overflow : 'none');
  console.log('  clipped :', a2.clipped.length ? a2.clipped : 'none');
}

ws.close();
process.exit(0);
