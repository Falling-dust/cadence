// Run alongside npm start. Playwright uses the same overrides as other browser suites.
// The service worker, offline network emulation, app UI and store are real. Only the
// user-selected OS file handle is substituted, so no real personal files are touched.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const bundled = 'C:/Users/dell/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
const mod = process.env.PLAYWRIGHT_MODULE || (existsSync(bundled) ? bundled : 'playwright');
const {chromium} = await import(path.isAbsolute(mod) ? pathToFileURL(mod).href : mod);
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
// A temporary non-incognito profile is required for Chromium's PWA installability audit.
const ctx = await chromium.launchPersistentContext('', {headless:true, executablePath:process.env.BROWSER_EXECUTABLE || (existsSync(edge)?edge:undefined)});
const base = process.env.BASE_URL || 'http://127.0.0.1:4175';
const page = ctx.pages()[0] || await ctx.newPage();
const errors=[];page.on('pageerror',e=>errors.push(e.message));
page.setDefaultTimeout(10000);
const check = async (name,fn) => {await fn();console.log('PASS ' + name);};
const scopeData = () => page.evaluate(async()=>JSON.parse(JSON.stringify((await import('./store.js')).getState())));
const status = () => page.evaluate(async()=>(await import('./focus-sync.js')).fileStatus());
const sync = () => page.evaluate(async()=>(await import('./focus-sync.js')).syncFile());
const setCapacity = async capacity => page.evaluate(async val=>(await import('./store.js')).update(s=>{s.focus.weeklyCapacity=val;}),capacity);
const disk = () => page.evaluate(()=>JSON.parse(window.testFile.text));
const mutateDisk = async capacity => page.evaluate(value=>{
  const data=JSON.parse(testFile.text);data.focus.weeklyCapacity=value;testFile.text=JSON.stringify(data);
},capacity);
async function toolsOpen() {
  const details=page.locator('details.focus-tools');
  if(!(await details.evaluate(el=>el.open))) await details.locator('summary').first().click();
}
const fileAction=async action=>{await toolsOpen(); await page.locator('[data-focus-file="'+action+'"]').click();};
const waitStatus=async name=>page.waitForFunction(async expected=>(await import('./focus-sync.js')).fileStatus().name===expected,name);
const waitDisk=async capacity=>page.waitForFunction(value=>testFile.text && JSON.parse(testFile.text).focus.weeklyCapacity===value,capacity);

await ctx.addInitScript(()=>{
  // A transactional fake: like a native handle, writes become visible only at close().
  const disk=window.testFile={text:'',allow:'granted'};
  const handle={name:'shared-focus.json',kind:'file',
    async getFile(){return new File([disk.text],this.name,{type:'application/json'});},
    async requestPermission(){return disk.allow;},
    async createWritable(){let pending;return {write:async data=>{pending=String(data);},close:async()=>{disk.text=pending;}};}
  };
  Object.defineProperty(window,'showOpenFilePicker',{value:async()=>[handle],configurable:true});
  Object.defineProperty(window,'showSaveFilePicker',{value:async()=>handle,configurable:true});
});
try {
  await page.goto(base+'/#focus',{waitUntil:'domcontentloaded'});
  await check('Installable manifest/icons load and the real service worker claims the page', async()=>{
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
    const cdp=await ctx.newCDPSession(page);
    const info=await cdp.send('Page.getAppManifest');assert.deepEqual(info.errors,[]);
    const m=JSON.parse(info.data);assert.equal(m.display,'standalone');assert.match(m.start_url,/#focus$/);
    assert.ok(m.icons.some(i=>i.sizes==='192x192') && m.icons.some(i=>i.sizes==='512x512'));
    assert.ok(await page.evaluate(async icons=>(await Promise.all(icons.map(async i=>{
      const resp=await fetch(new URL(i.src,document.baseURI));const image=await createImageBitmap(await resp.blob());
      const size=image.width+'x'+image.height;image.close();return resp.ok&&size===i.sizes;
    }))).every(Boolean),m.icons));
    const result=await cdp.send('Page.getInstallabilityErrors');assert.deepEqual(result.installabilityErrors,[]);
    await cdp.detach();
  });
  await check('Offline reload keeps a running timer, finishes locally and opens every module',async()=>{
    await page.locator('#focus-title').fill('Offline focus run');await page.locator('.focus-start[type=submit]').click();
    const before=(await scopeData()).timer;assert.equal(before.title,'Offline focus run');
    await ctx.setOffline(true);await page.reload({waitUntil:'domcontentloaded'});
    const stop=page.locator('[data-focus-action="stop"]');await stop.waitFor();
    assert.deepEqual((await scopeData()).timer,before);await stop.click();
    assert.equal((await scopeData()).sessions[0].title,before.title);
    for(const view of ['plan','reports','track']){await page.locator('[data-focus-view="'+view+'"]').click();assert.equal(await page.locator('[data-focus-view="'+view+'"]').getAttribute('aria-current'),'page');}
    for(const view of ['priority','strings','checklist','life','focus']){await page.getByTestId('nav-'+view).click();await page.waitForFunction(v=>document.querySelector('[data-view="'+v+'"]')?.getAttribute('aria-current')==='page',view);}
    // Other pages/third-party endpoints and private data files are intentionally not precached.
    const cacheKeys=await page.evaluate(async()=>(await Promise.all((await caches.keys()).filter(k=>k.startsWith('cadence-shell-')).map(async k=>(await (await caches.open(k)).keys()).map(r=>r.url)))).flat());
    assert.ok(cacheKeys.length>10);assert.ok(cacheKeys.every(k=>k.startsWith(new URL(base).origin+'/')&&!k.includes('cadence-focus.json')));
    await ctx.setOffline(false);
  });
  await check('Two-way Focus exchange exports only Module 3 and applies remote changes without touching the checklist',async()=>{
    await page.evaluate(async()=>{(await import('./store.js')).update(s=>{s.checklist.activities.push({id:'keep',kind:'once',title:'Local only',completedOn:null});});});
    await fileAction('new');await waitStatus('shared-focus.json');
    const outgoing=await disk();assert.deepEqual(Object.keys(outgoing).sort(),['focus','format','sessions','timer']);assert.equal(outgoing.sessions[0].title,'Offline focus run');
    await setCapacity(29);await waitDisk(29);
    await mutateDisk(31);await sync();assert.equal((await scopeData()).focus.weeklyCapacity,31);
    assert.equal((await scopeData()).checklist.activities[0].title,'Local only');
  });
  await check('Concurrent changes disconnect, keep both copies and display a conflict',async()=>{
    // Remote snapshot changes first; a local edit fires the app’s subscribed sync.
    await mutateDisk(41);await setCapacity(43);
    await page.waitForFunction(async()=>(await import('./focus-sync.js')).fileStatus().error==='conflict');
    assert.equal((await status()).name,'');assert.equal((await disk()).focus.weeklyCapacity,41);
    assert.equal((await scopeData()).focus.weeklyCapacity,43);await toolsOpen();
    assert.match(await page.locator('[data-file-status]').innerText(),/both devices/i);
  });
  await check('Reconnection requires consent and write permission; malformed remote data never replaces local work',async()=>{
    page.once('dialog',d=>d.dismiss());await fileAction('open');await page.waitForTimeout(50);
    assert.equal((await status()).name,'');assert.equal((await scopeData()).focus.weeklyCapacity,43);
    await page.evaluate(()=>testFile.allow='denied');page.once('dialog',d=>d.accept());await fileAction('open');
    assert.equal((await status()).name,'');assert.equal((await scopeData()).focus.weeklyCapacity,43);
    await page.evaluate(()=>testFile.allow='granted');page.once('dialog',d=>d.accept());await fileAction('open');await waitStatus('shared-focus.json');
    assert.equal((await scopeData()).focus.weeklyCapacity,41);
    const before=await scopeData();await page.evaluate(()=>testFile.text='invalid');await sync();
    assert.equal((await status()).error,'unavailable');assert.deepEqual(await scopeData(),before);
    await fileAction('new');assert.equal(await page.evaluate(()=>testFile.text),'invalid','Creating must never overwrite an existing file');
  });
  assert.deepEqual(errors,[]);console.log('Portable Focus: all 5 scenarios passed.');
}finally{await ctx.close();}
