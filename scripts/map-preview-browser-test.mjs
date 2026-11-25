// Live map interaction tests. Run with npm start (or set BASE_URL); optional
// PLAYWRIGHT_MODULE and BROWSER_EXECUTABLE overrides match scripts/browser-test.mjs.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createInitialState } from '../dist/store.js';

const bundle = 'C:/Users/dell/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
const pkg = process.env.PLAYWRIGHT_MODULE || (existsSync(bundle) ? bundle : 'playwright');
const { chromium } = await import(path.isAbsolute(pkg) ? pathToFileURL(pkg).href : pkg);
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await chromium.launch({ executablePath: process.env.BROWSER_EXECUTABLE || (existsSync(edge) ? edge : undefined) });
const base = process.env.BASE_URL || 'http://127.0.0.1:4175';
const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
const id = 'test-live-map';
const title = 'Plan the autumn exhibition 秋季展览';
const preview = '.matrix [data-map-preview]';
const realCard = `.matrix [data-location="map"][data-item-id="${id}"]`;
const lib = `.library-card[data-item-id="${id}"]`;
const errors = [];
let passed = 0;
async function scenario(name, fn) { await fn(); console.log('PASS ' + name); passed++; }
async function open({ mobile = false, priority = null } = {}) {
  const context = await browser.newContext({
    viewport: mobile ? {width:375, height:844} : {width:1440,height:1050},
    hasTouch:mobile, isMobile:mobile, locale:'en-US', reducedMotion:'reduce',
  });
  const initial = createInitialState();
  initial.items = [{...initial.items[0], id, title, priority, color:'#52745c', opacity:.65, mapScale:1.5}];
  await context.addInitScript(({data, mobile}) => {
    if (!localStorage.getItem('cadence.v1')) localStorage.setItem('cadence.v1', JSON.stringify(data));
    if (mobile) localStorage.setItem('cadence.language','zh-CN');
  }, {data:initial, mobile});
  const page = await context.newPage();
  page.on('pageerror', err => errors.push(err.message));
  await page.goto(base + '/#priority', { waitUntil:'domcontentloaded' });
  await page.locator('.matrix').waitFor();
  await page.evaluate(async () => {
    await document.fonts.ready;
    const store = await import('./store.js');
    window.mapState = () => JSON.stringify(store.getState());
    window.mapUpdates = 0;
    store.subscribe(() => window.mapUpdates++);
  });
  return {context,page};
}
const snapshot = page => page.evaluate(() => ({memory:window.mapState(),disk:localStorage.getItem('cadence.v1'),updates:window.mapUpdates}));
const position = page => page.evaluate(id => JSON.parse(window.mapState()).items.find(i=>i.id===id).priority,id);
const unchanged = async (page,saved) => assert.deepEqual(await snapshot(page), saved, 'No live move may commit a workspace change');
async function bounds(locator) { const rect = await locator.boundingBox(); assert.ok(rect, 'Element must have visible bounds');return rect; }
async function beginMouse(page,selector) {
  const item = page.locator(selector);
  await item.scrollIntoViewIfNeeded();
  const r = await bounds(item);
  await page.mouse.move(r.x+r.width/2,r.y+r.height/2);
  await page.mouse.down();
}
function target(board,x,y){
  return { x:Math.round(board.x+board.width*x/100), y:Math.round(board.y+board.height*(100-y)/100) };
}
function sameBox(a,b) {
  for (const prop of ['x','y','width','height']) assert.ok(Math.abs(a[prop]-b[prop])<=2, prop+' differs between preview and final card: '+JSON.stringify({a,b}));
}
function inside(a,b) {
  assert.ok(a.x>=b.x-1 && a.y>=b.y-1 && a.x+a.width<=b.x+b.width+1 && a.y+a.height<=b.y+b.height+1, 'Element must fit inside the matrix: '+JSON.stringify({a,b}));
}
async function checkPreview(page, intended, board, language='en'){
  const layer=page.locator(preview);
  await layer.waitFor({state:'visible',timeout:3000});
  await page.waitForFunction(({sel,point})=>{
    const node=document.querySelector(sel);
    return node && Math.abs(Number(node.dataset.x)-point.x)<=1 && Math.abs(Number(node.dataset.y)-point.y)<=1;
  },{sel:preview,point:intended},{timeout:3000});
  const coords=await layer.evaluate(n=>({x:Number(n.dataset.x),y:Number(n.dataset.y)}));
  assert.ok(Number.isInteger(coords.x)&&Number.isInteger(coords.y));
  const readout=layer.locator('.map-preview-readout');
  const text=await readout.innerText();
  for(const pattern of (language==='en'?[/urgency/i,/importance/i]:[/紧急/,/重要/])) assert.match(text,pattern);
  assert.ok(text.includes(String(coords.x)) && text.includes(String(coords.y)),'Both numbers must be legible: '+text);
  assert.equal(await layer.locator('.map-preview-point').isVisible(),true);
  const anchor=await bounds(layer.locator('.map-preview-point'));
  const approx=target(board,coords.x,coords.y);
  assert.ok(Math.abs(anchor.x+anchor.width/2-approx.x)<=6 && Math.abs(anchor.y+anchor.height/2-approx.y)<=6,'The plotted anchor must match the readout');
  assert.ok(await layer.locator('.map-preview-card').innerText().then(s=>s.includes(title)),'Preview shows user card');
  const card=await bounds(layer.locator('.map-entry'));
  inside(card,board);inside(await bounds(readout),board);
  return {coords,card};
}
const noPreview = page => page.locator(preview).waitFor({state:'hidden',timeout:3000});
async function settleDrop(page){
  await noPreview(page);
  await page.waitForFunction(()=>!document.body.classList.contains('dragging'));
}
async function undo(page){await page.locator('#toast [data-toast-action]').click();}
try {
  await mkdir(artifacts,{recursive:true});
  const {page,context}=await open();
  await scenario('A library item previews two positions without saving; drop matches the preview and Undo returns it to the library',async()=>{
    const before=await snapshot(page);
    await beginMouse(page,lib);
    const board=await bounds(page.locator('.matrix'));
    for (const [x,y] of [[34,67],[73,32]]) {
      const dest=target(board,x,y);await page.mouse.move(dest.x,dest.y,{steps:6});
      const live=await checkPreview(page,{x,y},board);
      await unchanged(page,before);
      assert.equal(await page.locator(lib+'.is-placed').count(),0);
      if (x===73) {
        await page.screenshot({path:path.join(artifacts,'map-live-placement.png')});
        await page.mouse.up();await settleDrop(page);
        assert.deepEqual(await position(page),live.coords);
        sameBox(live.card,await bounds(page.locator(realCard).locator('..')));
        assert.equal(await page.locator(lib+'.is-placed').count(),1);
        assert.equal((await snapshot(page)).updates,before.updates+1);
      }
    }
    await undo(page);assert.equal(await position(page),null);assert.equal(await page.locator(lib+'.is-placed').count(),0);
  });
  await scenario('Leaving the map clears its preview; dropping outside and pressing Escape both leave the workspace unchanged',async()=>{
    for(const how of ['outside','Escape']){
      const before=await snapshot(page);
      await beginMouse(page,lib);const board=await bounds(page.locator('.matrix'));
      const a=target(board,40,40);await page.mouse.move(a.x,a.y,{steps:5});await checkPreview(page,{x:40,y:40},board);
      await page.mouse.move(2,2,{steps:4});await noPreview(page);
      if(how==='Escape'){
        const b=target(board,61,29);await page.mouse.move(b.x,b.y,{steps:4});
        await checkPreview(page,{x:61,y:29},board);
        await page.keyboard.press('Escape');await noPreview(page);
      }
      await page.mouse.up();await settleDrop(page);await unchanged(page,before);
      assert.equal(await page.locator('#modal').isVisible(),false);
    }
  });
  await context.close();
  const desktop=await open({priority:{x:50,y:52}}), d=desktop.page;
  await scenario('An already-mapped card previews and can be moved back with Undo; arrow-key positioning still works',async()=>{
    const before=await snapshot(d);
    await beginMouse(d,realCard);const board=await bounds(d.locator('.matrix')), dest=target(board,63,77);
    await d.mouse.move(dest.x,dest.y,{steps:6});const live=await checkPreview(d,{x:63,y:77},board);
    await unchanged(d,before);await d.mouse.up();await settleDrop(d);
    assert.deepEqual(await position(d),live.coords);sameBox(live.card,await bounds(d.locator(realCard).locator('..')));
    await undo(d);assert.deepEqual(await position(d),{x:50,y:52});
    await d.locator(realCard).focus();await d.keyboard.press('ArrowLeft');
    assert.deepEqual(await position(d),{x:48,y:52});
    await d.keyboard.press('Shift+ArrowUp');assert.deepEqual(await position(d),{x:48,y:62});
  });
  await desktop.context.close();
  const mobile=await open({mobile:true,priority:{x:50,y:50}}), m=mobile.page;
  const cdp=await mobile.context.newCDPSession(m);
  const touch=(type,xy)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:xy?[{...xy,id:1}]:[]});
  await scenario('Real touch on a narrow map shows Chinese coordinates and keeps a scaled card inside the edge, including after release',async()=>{
    const before=await snapshot(m);
    await m.locator('.matrix').evaluate(n=>n.scrollIntoView({block:'center'}));
    const board=await bounds(m.locator('.matrix'));
    const card=await bounds(m.locator(realCard));
    await touch('touchStart',{x:Math.round(card.x+card.width/2),y:Math.round(card.y+card.height/2)});
    const dest=target(board,94,95);await touch('touchMove',dest);
    const live=await checkPreview(m,{x:94,y:95},board,'zh');await unchanged(m,before);
    await m.screenshot({path:path.join(artifacts,'map-live-mobile-zh.png')});
    await touch('touchEnd');await settleDrop(m);
    assert.deepEqual(await position(m),live.coords);sameBox(live.card,await bounds(m.locator(realCard).locator('..')));
  });
  await scenario('Touch cancellation removes every preview and preserves the last saved coordinates',async()=>{
    const before=await snapshot(m);
    const card=await bounds(m.locator(realCard)),board=await bounds(m.locator('.matrix'));
    await touch('touchStart',{x:Math.round(card.x+card.width/2),y:Math.round(card.y+card.height/2)});
    await touch('touchMove',target(board,43,41));await checkPreview(m,{x:43,y:41},board,'zh');
    await touch('touchCancel');await settleDrop(m);await unchanged(m,before);
    assert.equal(await m.locator('.drag-ghost,.drag-origin,.drop-active').count(),0);
  });
  await mobile.context.close();
  await scenario('Holding a touch drag near the bottom scrolls the stacked mobile collection to the map for placement',async()=>{
    const {page,context}=await open({mobile:true});
    await page.setViewportSize({width:375,height:640});
    const client=await context.newCDPSession(page);
    const gesture=(type,point)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:point?[{...point,id:1}]:[]});
    await page.locator(lib).evaluate(n=>window.scrollBy(0,n.getBoundingClientRect().top-430));
    const box=await bounds(page.locator(lib)), height=await page.evaluate(()=>innerHeight);
    const initialScroll=await page.evaluate(()=>scrollY);
    assert.ok((await bounds(page.locator('.matrix'))).y>height,'Destination starts below the viewport');
    const before=await snapshot(page);
    await gesture('touchStart',{x:Math.round(box.x+box.width/2),y:Math.round(box.y+box.height/2)});
    await gesture('touchMove',{x:188,y:height-4});
    // No further finger movements while the page scrolls under the held contact.
    await page.waitForFunction(initial=>window.scrollY>initial+60 && document.querySelector('.matrix').getBoundingClientRect().top<innerHeight-165,initialScroll,{timeout:5000});
    await page.locator(preview).waitFor({state:'visible',timeout:1000});
    const finger={x:188,y:height-103};await gesture('touchMove',finger);
    const board=await bounds(page.locator('.matrix'));
    const desired={x:Math.round((finger.x-board.x)*100/board.width),y:Math.round(100-(finger.y-board.y)*100/board.height)};
    const live=await checkPreview(page,desired,board,'zh');await unchanged(page,before);
    await gesture('touchEnd');await settleDrop(page);assert.deepEqual(await position(page),live.coords);
    await context.close();
  });
  assert.deepEqual(errors,[],'No uncaught browser errors');
  console.log(JSON.stringify({passed,consoleErrors:errors.length},null,2));
} finally {await browser.close();}
