// Start Cadence first, or set BASE_URL to an existing local server.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createInitialState, validateState } from '../dist/store.js';

const bundled = 'C:/Users/dell/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
const pkg = process.env.PLAYWRIGHT_MODULE || (existsSync(bundled) ? bundled : 'playwright');
const {chromium} = await import(path.isAbsolute(pkg) ? pathToFileURL(pkg).href : pkg);
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await chromium.launch({executablePath: process.env.BROWSER_EXECUTABLE || (existsSync(edge) ? edge : undefined)});
const base = process.env.BASE_URL || 'http://127.0.0.1:4175';
const errors = [];

function example(name) {
  const snapshot = createInitialState();
  snapshot.mood = {label:name + ' mood',level:2};
  snapshot.settings.levelDescriptions[1] = name + ' chords';
  snapshot.settings.savedColors = [{id:'ink',name:name + ' ink',color:'#3c5470'}];
  const note = snapshot.items.find(i => i.id === 'demo-reading');
  Object.assign(note, {title:name + ' score note', notes:'<Notes> & harmonies', color:'#3c5470', opacity:.6, mapScale:1.25,
    scoreX:74, priority:{x:83,y:49}});
  snapshot.focus.currency = 'CNY';
  snapshot.focus.projects = [{id:'work', name:name + ' project', client:name + ' client', estimateHours:7, budget:5000, rate:120, costRate:56, archived:false}];
  snapshot.focus.plans = [{id:'plan', projectId:'work', title:name + ' schedule', startDate:'2026-05-01', endDate:'2026-05-02', hours:3, status:'doing'}];
  const now = +new Date('2026-05-02T10:00:00Z');
  snapshot.timer = {itemId:note.id, title:name + ' focus timer', startedAt:now-60000, projectId:'work', planId:'plan', tags:['memo'], rate:120,costRate:56,billable:true};
  snapshot.sessions = [{...snapshot.timer, title:name + ' session', id:'s1', startedAt:now-750000, endedAt:now-200000, durationMs:500000}];
  snapshot.checklist = {activities:[{id:'daily', title:name + ' daily activity', kind:'daily', completedOn:'2026-05-02'}], collapsed:{daily:false,once:true}};
  snapshot.life = {birthday:null, lifespan:91, ageAnchor:{age:34, asOf:'2026-01-05'}, memories:{'12':name + ' personal memory'}};
  return validateState(snapshot);
}

async function profile(data, locale = 'en', width = 1420) {
  const context = await browser.newContext({viewport:{width,height:940},timezoneId:'UTC',acceptDownloads:true});
  const page = await context.newPage();
  page.on('pageerror', err => errors.push(err.message));
  await page.clock.install({time:new Date('2026-05-02T10:00:00Z')});
  await page.addInitScript(({data,locale}) => {
    if (!localStorage.getItem('cadence.v1')) localStorage.setItem('cadence.v1',JSON.stringify(data));
    if (!localStorage.getItem('cadence.language')) localStorage.setItem('cadence.language',locale);
  },{data,locale});
  await page.goto(base + '/#priority');
  await page.getByTestId('nav-priority').waitFor();
  return page;
}
const openSettings = page => page.locator('.topbar [data-action=settings]').click();
const saved = page => page.evaluate(() => JSON.parse(localStorage.getItem('cadence.v1')));
const nav = async (page, id) => {
  await page.getByTestId('nav-' + id).click();
  await page.waitForFunction(id => document.querySelector('[data-testid="nav-' + id + '"]').getAttribute('aria-current') === 'page', id);
};
async function download(page) {
  const received = page.waitForEvent('download');
  await page.locator('#export-data').click();
  const file = await received;
  return {name:file.suggestedFilename(), mimeType:'application/json', buffer:await readFile(await file.path())};
}
async function preview(page, file) {
  await openSettings(page);
  await page.locator('#backup-file').setInputFiles(file);
  await page.locator('#confirm-action').waitFor();
}
async function confirm(page) {
  await page.locator('#confirm-action').click();
  await page.locator('dialog[open]').waitFor({state:'hidden'});
}

try {
  const source = example('Author'), recipient = example('Reader');
  const author = await profile(source);
  await openSettings(author);
  const full = await download(author);
  assert.deepEqual(JSON.parse(full.buffer), source);
  const reader = await profile(recipient, 'zh-CN', 320);
  const other = await profile(createInitialState({demo:false}));
  for (const target of [reader, other]) {
    const before = await saved(target);
    await preview(target, full);
    assert.equal(await target.locator('.transfer-included li').count(), 5);
    assert.deepEqual(await saved(target), before);
    await confirm(target);
    await target.reload();
    assert.deepEqual(await saved(target),source);
    assert.equal(await target.locator('.map-card[data-item-id="demo-reading"] strong').innerText(),'Author score note');
    await nav(target,'strings');
    assert.equal(await target.locator('.score-lane[data-level="2"] .score-card[data-item-id="demo-reading"]').innerText().then(s => s.includes('Author score note')),true);
    await nav(target,'focus');
    assert.equal(await target.locator('.focus-running-title').innerText(),'Author focus timer');
    await nav(target,'checklist');
    assert.ok(await target.locator('[data-activity-check=daily]').isChecked());
    assert.ok(await target.getByText('Author daily activity',{exact:true}).isVisible());
    await nav(target,'life');
    await target.locator('[data-life-year="12"]').click();
    assert.equal(await target.locator('#life-memory-form textarea').inputValue(),'Author personal memory');
    await target.keyboard.press('Escape');
  }
  assert.equal(await reader.locator('html').getAttribute('lang'),'zh-CN');
  console.log('PASS Two isolated browser profiles reproduce the download across all five modules after reload.');

  await author.setViewportSize({width:320, height:844});
  await author.locator('#transfer-options summary').click();
  assert.ok(await author.locator('dialog').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await author.locator('#transfer-all').uncheck();
  assert.ok(await author.locator('#export-data').isDisabled());
  for (const id of ['checklist','life']) await author.locator('[data-transfer-module="' + id + '"]').check();
  const partial = await download(author);
  assert.match(partial.name,/checklist-life/);
  assert.deepEqual(JSON.parse(partial.buffer).modules,['checklist','life']);
  assert.ok(!partial.buffer.toString().includes('Author focus timer'));
  assert.ok(!partial.buffer.toString().includes('Author score note'));
  const selective = await profile(recipient,'zh-CN',320);
  await preview(selective,partial);
  assert.equal(await selective.locator('.transfer-included li').count(),2);
  assert.match(await selective.locator('.transfer-included').innerText(),/行动清单/);
  assert.match(await selective.locator('.transfer-included').innerText(),/人生进度/);
  assert.ok(await selective.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1));
  await selective.keyboard.press('Escape');
  assert.deepEqual(await saved(selective),recipient);
  await preview(selective,partial);
  await confirm(selective);
  const merged = {...recipient,checklist:source.checklist,life:source.life};
  assert.deepEqual(await saved(selective),merged);
  await selective.reload();
  assert.deepEqual(await saved(selective),merged);
  console.log('PASS Selected modules are the only ones in the file and import after a localized confirmation.');

  await openSettings(selective);
  await selective.locator('#backup-file').setInputFiles({name:'damaged.json',mimeType:'application/json',buffer:Buffer.from('{"version":999}')});
  await selective.waitForFunction(() => !!document.querySelector('#transfer-error')?.textContent.trim());
  assert.equal(await selective.locator('#confirm-action').count(),0);
  assert.deepEqual(await saved(selective),merged);
  await selective.keyboard.press('Escape');
  const legacy = structuredClone(source);
  delete legacy.checklist; delete legacy.life; delete legacy.focus;
  legacy.sessions = []; legacy.timer = null;
  await preview(selective,{name:'v1.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(legacy))});
  await confirm(selective);
  assert.deepEqual(await saved(selective),validateState(legacy));
  assert.deepEqual(errors,[]);
  console.log('PASS Damaged imports are atomic and legacy workspaces migrate through the same import control.');
} finally { await browser.close(); }
