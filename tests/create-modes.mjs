// لقطات «درس جديد» لكل طريقة على حدة.
import { writeFile, mkdir } from 'node:fs/promises';
const CDP='http://127.0.0.1:9222';
const SITE=process.env.SITE||'http://127.0.0.1:3000';
const OUT=process.env.OUT||'/tmp/modes';
const pages=await (await fetch(`${CDP}/json/list`)).json();
const t=pages.find(p=>p.type==='page');
const ws=new WebSocket(t.webSocketDebuggerUrl);
let id=0;const pending=new Map();
const send=(m,p={})=>{const i=++id;ws.send(JSON.stringify({id:i,method:m,params:p}));return new Promise(r=>pending.set(i,r));};
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m.result);pending.delete(m.id);}};
await new Promise(r=>{ws.onopen=r;});
await send('Page.enable');await send('Runtime.enable');
await send('Fetch.enable',{patterns:[{urlPattern:'*'}]});
const {route}=await import('./mocks.mjs');
ws.addEventListener('message',async ev=>{const m=JSON.parse(ev.data);if(m.method!=='Fetch.requestPaused')return;const {requestId,request}=m.params;
if(request.method==='OPTIONS')return send('Fetch.fulfillRequest',{requestId,responseCode:204,responseHeaders:[{name:'Access-Control-Allow-Origin',value:'*'},{name:'Access-Control-Allow-Headers',value:'*'},{name:'Access-Control-Allow-Methods',value:'*'}]});
const mocked=route(request.url);if(mocked)return send('Fetch.fulfillRequest',{requestId,...mocked});
return send('Fetch.continueRequest',{requestId});});
await mkdir(OUT,{recursive:true});
const SESSION=JSON.stringify({access_token:'test-token',refresh_token:'test-refresh',expires_at:Date.now()+86400000,user:{id:'user-1',email:'student@example.com',created_at:'2026-11-01T00:00:00Z'}});
await send('Page.addScriptToEvaluateOnNewDocument',{source:`localStorage.setItem('sada.session', ${JSON.stringify(SESSION)});sessionStorage.setItem('sada.splash','done');localStorage.setItem('sada.theme','light');`});
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const ev=async(x)=>(await send('Runtime.evaluate',{expression:x,awaitPromise:true})).result?.value;
const shoot=async(n)=>{const {data}=await send('Page.captureScreenshot',{format:'png'});await writeFile(`${OUT}/${n}.png`,Buffer.from(data,'base64'));console.log('saved',n);};
for (const [label,w,h] of [['desk',1440,900],['mob',430,900]]) {
  await send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:w<600});
  await send('Page.navigate',{url:`${SITE}/new`});
  await wait(2600);
  for (const mode of ['image','camera','voice','text']) {
    await ev(`document.querySelector('[data-mode="${mode}"]')?.click()`);
    await wait(mode === 'camera' ? 1500 : 700);
    await shoot(`mode-${label}-${mode}-sheet`);
    if (mode === 'camera') {
      await ev(`(async()=>{const s=document.querySelector('.cam-shutter');for(let i=0;i<40&&s.disabled;i++)await new Promise(r=>setTimeout(r,150));s.click();return s.disabled})()`);
      await wait(900);
      await shoot(`mode-${label}-camera-review`);
      await ev(`document.querySelector('[data-action="close-camera"]')?.click()`);
      await wait(500);
    }
    await shoot(`mode-${label}-${mode}`);
  }
  await ev(`document.querySelector('[data-mode="voice"]')?.click()`);
  await wait(300);
  await wait(400);
  await ev(`document.querySelector('[data-action="toggle-recording"]')?.click()`);
  await wait(2400);
  await shoot(`mode-${label}-voice-live`);
  await ev(`document.querySelector('[data-action="toggle-recording"]')?.click()`);
  await wait(2200);
  await shoot(`mode-${label}-voice-done`);
}
ws.close();process.exit(0);
