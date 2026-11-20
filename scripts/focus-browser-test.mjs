// Start npm start first. BASE_URL, PLAYWRIGHT_MODULE and BROWSER_EXECUTABLE are optional.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const bundled='C:/Users/dell/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
const modulePath=process.env.PLAYWRIGHT_MODULE || (existsSync(bundled)?bundled:'playwright');
const {chromium}=await import(path.isAbsolute(modulePath)?pathToFileURL(modulePath).href:modulePath);
const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE || (existsSync(edge)?edge:undefined)});
const context=await browser.newContext({viewport:{width:1360,height:960},timezoneId:'Asia/Shanghai',acceptDownloads:true});
const page=await context.newPage(), errors=[];
page.on('pageerror',e=>errors.push(e.message)); page.setDefaultTimeout(9000);
const base=process.env.BASE_URL || 'http://127.0.0.1:4175', output=fileURLToPath(new URL('../artifacts/',import.meta.url));
const modal=page.locator('#modal'), field=name=>modal.locator(`[name="${name}"]`);
const commit=()=>modal.locator('button[type="submit"]').click();
const selectView=name=>page.locator(`[data-focus-view="${name}"]`).click();
const planAction=(name,id)=>page.locator(`[data-fp-action="${name}"]${id?`[data-fp-id="${id}"]`:''}`);
const state=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('cadence.v1')));
const download=async btn=>{const done=page.waitForEvent('download');await btn.click();const file=await done;assert.equal(await file.failure(),null);return readFile(await file.path(),'utf8');};
let n=0; const test=async(name,fn)=>{await fn();n++;console.log('PASS '+name);};
let projectId, otherId, planId;
async function project(name,client,rate,cost) {
  await planAction('new-project').click();
  for(const [key,value] of Object.entries({name,client,rate,costRate:cost,budget:'300',estimateHours:'3'})) await field(key).fill(value);
  await commit(); return (await state()).focus.projects.find(p=>p.name===name).id;
}
async function addEntry(projectId,title,start,end,tag) {
  await page.locator('[data-focus-action="manual"]').click();await field('title').fill(title);
  await field('projectId').selectOption(projectId);await field('tags').fill(tag);
  await field('startedAt').fill(start);await field('endedAt').fill(end);await commit();
}
try {
  await mkdir(output,{recursive:true});
  await page.clock.setFixedTime(new Date('2026-11-19T04:00:00Z')); // local noon
  await page.goto(`${base}/#focus`);await page.locator('.focus-views').waitFor();
  await test('Plan two client projects, schedule a task, and see its week on the timeline',async()=>{
    await selectView('plan');projectId=await project('Type study','Studio A','100','20');otherId=await project('Garden sketches','Studio B','60','10');
    await planAction('new-task').click();await field('title').fill('Choose type 字体');await field('projectId').selectOption(projectId);
    await field('hours').fill('1.5');await commit();planId=(await state()).focus.plans[0].id;
    await planAction('timeline').click();assert.equal(await page.locator('.fp-bar').count(),1);
    assert.match(await page.locator('.fp-bar').innerText(),/Choose type 字体/);await planAction('board').click();
  });
  await test('Starting a planned task starts Track, survives reload, and snapshots project rates',async()=>{
    await planAction('start',planId).click();assert.equal(await page.locator('[data-focus-view="track"]').getAttribute('aria-current'),'page');
    const before=(await state()).timer;assert.equal(before.planId,planId);assert.equal(before.rate,100);
    await page.reload();assert.equal((await state()).timer.startedAt,before.startedAt);
    await page.clock.setFixedTime(new Date('2026-11-19T04:30:00Z'));await page.locator('[data-focus-action="stop"]').click();
    const saved=await state();assert.equal(saved.timer,null);assert.equal(saved.sessions[0].durationMs,1800000);
    assert.equal(saved.sessions[0].costRate,20);assert.equal(saved.focus.plans[0].status,'doing');
  });
  await test('Manual entries, edits, and later rate changes keep original billing and clients intact',async()=>{
    await addEntry(projectId,'Draft <layout> 字','2026-11-19T08:00','2026-11-19T09:00','internal-tag');
    await addEntry(otherId,'Another client only','2026-11-19T10:00','2026-11-19T10:30','other-tag');
    const entry=(await state()).sessions.find(s=>s.title.startsWith('Draft'));await page.locator(`[data-focus-edit="${entry.id}"]`).click();
    await field('title').fill('=Design, 字');await commit();
    await selectView('plan');await planAction('edit-project',projectId).click();
    assert.ok(await field('client').evaluate(el=>el.readOnly));await field('rate').fill('200');await commit();
    assert.equal((await state()).sessions.find(s=>s.id===entry.id).rate,100);
  });
  await test('Calendar import previews two events, imports just the selected task and skips duplicate import',async()=>{
    await selectView('track');
    const source='BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'+[['Review','20261119T010000Z','20261119T020000Z'],['Unselected','20261119T030000Z','20261119T040000Z']].map(([title,start,end])=>`BEGIN:VEVENT\r\nUID:${title}@example.test\r\nSUMMARY:${title}\r\nDTSTART:${start}\r\nDTEND:${end}\r\nEND:VEVENT\r\n`).join('')+'END:VCALENDAR\r\n';
    const selectOne=async()=>{await page.locator('[data-time-upload]').setInputFiles({name:'sample.ics',mimeType:'text/calendar',buffer:Buffer.from(source)});await modal.locator('[data-import-index="1"]').uncheck();assert.equal(await modal.locator('[data-import-target]').inputValue(),'plan');await modal.locator('[data-commit-import]').click();};
    await selectOne();await selectOne();const plans=(await state()).focus.plans;
    assert.equal(plans.filter(p=>p.title==='Review').length,1);assert.ok(!plans.some(p=>p.title==='Unselected'));
  });
  await test('Project and client filters, grouped profit and a formula-safe detailed CSV match the timesheet',async()=>{
    await selectView('reports');await page.locator('[data-fr-field="client"]').selectOption('Studio A');
    await page.locator('[data-fr-field="group"]').selectOption('day');assert.match(await page.locator('.fr-cards').innerText(),/\$150\.00/);
    assert.match(await page.locator('.fr-cards').innerText(),/\$120\.00/);
    const csv=await download(page.locator('[data-fr-action="csv"]'));assert.ok(csv.includes('"\'=Design, 字"'));assert.doesNotMatch(csv,/Another client only|Studio B/);
    await page.locator('[data-fr-action="reset"]').click();
  });
  await test('Invoice downloads and prints only the selected client’s charges, without internal costs or tags',async()=>{
    await page.locator('[data-fr-action="invoice"]').click();await field('client').selectOption('Studio A');await field('sender').fill('Personal studio');
    await field('number').fill('EXAMPLE-01');await commit();const preview=await modal.locator('.fr-paper').innerText();
    assert.match(preview,/\$150\.00/);assert.doesNotMatch(preview,/Studio B|Another client only|internal-tag|\$20\.00/);
    const html=await download(modal.locator('[data-fr-doc="save"]'));assert.match(html,/<!doctype html>/);assert.match(html,/EXAMPLE-01/);
    await page.evaluate(()=>{window.print=()=>{};});await modal.locator('[data-fr-doc="print"]').click();await page.emulateMedia({media:'print'});
    assert.ok(await page.locator('#fr-print-sheet').isVisible());assert.equal(await modal.isVisible(),false);assert.equal(await page.locator('#app').isVisible(),false);
    await page.emulateMedia({media:'screen'});await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));await page.keyboard.press('Escape');
    await page.screenshot({path:path.join(output,'focus-reports-desktop.png'),fullPage:true});
  });
  await test('Chinese tracking, planning and reports fit a 320px screen and keep original text and data',async()=>{
    const before=await state();await page.setViewportSize({width:320,height:800});await page.locator('[data-language="zh-CN"]').click();
    for (const [tab,label] of [['track','计时'],['plan','计划'],['reports','报告']]) {
      await selectView(tab);assert.equal(await page.locator(`[data-focus-view="${tab}"]`).innerText(),label);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),tab+' overflow at 320px');
    }
    const csv=await download(page.locator('[data-fr-action="csv"]'));assert.match(csv,/标题/);assert.match(csv,/Studio A/);
    await page.screenshot({path:path.join(output,'focus-reports-zh-mobile.png'),fullPage:true});assert.deepEqual(await state(),before);
  });
  assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:n,consoleErrors:errors.length},null,2));
} catch (error) {
  await page.screenshot({path:path.join(output,'focus-regression-failure.png'),fullPage:true}).catch(()=>{});
  console.error(error);console.error('Page errors:',errors);process.exitCode=1;
} finally {await browser.close();}
