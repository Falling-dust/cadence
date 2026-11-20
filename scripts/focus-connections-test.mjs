/** Use npm start first. Only the synthetic calendar response is external; it is intercepted locally. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const bundled = 'C:/Users/dell/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
const modulePath = process.env.PLAYWRIGHT_MODULE || (existsSync(bundled) ? bundled : 'playwright');
const { chromium } = await import(path.isAbsolute(modulePath) ? pathToFileURL(modulePath).href : modulePath);
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE || (existsSync(edge) ? edge : undefined)});
const base = (process.env.BASE_URL || 'http://127.0.0.1:4175').replace(/\/$/, '');
const read = page => page.evaluate(() => JSON.parse(localStorage.getItem('cadence.v1')));
const fixtureDay = new Date('2026-11-19T08:00:00Z');
let passed=0;
async function test(name, fn) {
  const context = await browser.newContext({timezoneId:'Asia/Shanghai', locale:'en-US', serviceWorkers:'block'});
  const errors=[];context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
  try { await fn(context); assert.deepEqual(errors, [], 'No uncaught browser errors'); passed++; console.log('PASS '+name); }
  finally { await context.close(); }
}
async function openTools(page) {
  const tools=page.locator('details.focus-tools');
  if (!await tools.evaluate(el=>el.open)) await tools.locator(':scope > summary').click();
}
async function readFeed(page,url) {
  await openTools(page);
  await page.locator('[data-focus-file="feed"]').click();
  const form=page.locator('[data-feed-form]');
  await form.locator('[name="feed"]').fill(url);
  await form.locator('button[type=submit]').click();
}
const calendar=[
  'BEGIN:VCALENDAR','VERSION:2.0',
  'BEGIN:VEVENT','UID:rehearsal','DTSTART:20261117T010000Z','DTEND:20261117T023000Z','SUMMARY:Piano <rehearsal>','END:VEVENT',
  'BEGIN:VEVENT','UID:tomorrow','DTSTART:20261120T010000Z','DTEND:20261120T030000Z','SUMMARY:Future lesson','END:VEVENT',
  'BEGIN:VEVENT','UID:weekly','DTSTART:20261111T010000Z','DTEND:20261111T013000Z','RRULE:FREQ=WEEKLY','SUMMARY:Unexpanded weekly','END:VEVENT','END:VCALENDAR','',
].join('\r\n');
try {
  await test('Calendar URL previews selected events without persisting its address; duplicates and future work are skipped',async context=>{
    const page=await context.newPage();await page.clock.setFixedTime(fixtureDay);
    const url='https://calendar.test/schedule.ics?key=mock-only';
    const reads=[];
    await context.route('https://calendar.test/**',async route=>{
      const req=route.request();reads.push({url:req.url(),headers:await req.allHeaders()});
      await route.fulfill({contentType:'text/calendar; charset=utf-8',headers:{'Access-Control-Allow-Origin':new URL(base).origin},body:calendar});
    });
    await page.goto(base+'/#focus');const before=await read(page);
    await readFeed(page,url);
    const checkboxes=page.locator('[data-import-index]');
    await checkboxes.first().waitFor();
    assert.equal(await checkboxes.count(),2);
    assert.equal(await page.locator('[data-import-target]').inputValue(),'plan');
    assert.deepEqual(await read(page),before);
    assert.ok(!await page.locator('.focus-import-list').evaluate(el=>el.querySelector('rehearsal')));
    await checkboxes.nth(0).uncheck();await page.locator('[data-commit-import]').click();
    assert.deepEqual((await read(page)).focus.plans.map(p=>p.title),['Future lesson']);
    await readFeed(page,url);await page.locator('[data-import-target]').selectOption('log');await page.locator('[data-commit-import]').click();
    let s=await read(page);assert.deepEqual(s.sessions.map(e=>[e.title,e.durationMs]),[['Piano <rehearsal>',5400000]]);
    await readFeed(page,url);await page.locator('[data-import-target]').selectOption('log');await page.locator('[data-commit-import]').click();
    s=await read(page);assert.equal(s.sessions.length,1);assert.equal(s.focus.plans.length,1);
    assert.ok(!JSON.stringify(s).includes('mock-only'));assert.equal(reads.length,3);
    assert.ok(reads.every(r=>r.url===url && !r.headers.referer && !r.headers.cookie));
    await readFeed(page,'http://calendar.test/private.ics');
    await page.waitForFunction(()=>Boolean(document.querySelector('[data-feed-error]')?.textContent));
    assert.equal(reads.length,3,'a non-HTTPS URL is never fetched');assert.deepEqual(await read(page),s);
  });

  await test('Interval preference survives reload, fires once for a running timer across modules, and never stops it',async context=>{
    const page=await context.newPage();await page.clock.install({time:fixtureDay});
    await page.goto(base+'/#focus');await openTools(page);await page.locator('[data-reminder]').selectOption('15');
    await page.locator('#focus-title').fill('Practice');await page.locator('.focus-form [type=submit]').click();
    const initial=(await read(page)).timer;assert.ok(initial);
    await page.reload();await openTools(page);assert.equal(await page.locator('[data-reminder]').inputValue(),'15');
    await page.getByTestId('nav-checklist').click();
    await page.clock.fastForward('14:00');assert.ok(!/interval is up/.test(await page.locator('#toast').textContent()));
    await page.clock.fastForward('01:01');assert.match(await page.locator('#toast').textContent(),/15-minute focus interval is up/);
    assert.deepEqual((await read(page)).timer,initial);
    await page.clock.fastForward('30:00');await page.reload();await page.locator('[data-testid="nav-checklist"]').waitFor();
    assert.ok(!/interval is up/.test(await page.locator('#toast').textContent()));
    await page.getByTestId('nav-focus').click();await page.locator('[data-focus-action=stop]').click();
    assert.equal((await read(page)).sessions.length,1);
  });

  await test('A title-only deep link prepares a draft, respects a running timer, and two open tabs agree after stop',async context=>{
    const first=await context.newPage(), title='Board <α> & 记 #1';await first.goto(base+'/#focus?title='+encodeURIComponent(title));
    assert.equal(await first.locator('#focus-title').inputValue(),title);assert.equal(new URL(first.url()).hash,'#focus');
    assert.equal((await read(first))?.timer ?? null,null);
    await first.locator('.focus-form [type=submit]').click();const running=(await read(first)).timer;
    assert.equal(running.title,title);
    const second=await context.newPage();await second.goto(base+'/#focus?title='+encodeURIComponent('Never replace me'));
    assert.equal(await second.locator('.focus-running-title').textContent(),title);
    assert.deepEqual((await read(second)).timer,running);
    await second.locator('[data-focus-action=stop]').click();
    await first.locator('#focus-title').waitFor();assert.equal(await first.locator('[data-focus-action=stop]').count(),0);
    const saved=await read(first);assert.equal(saved.timer,null);assert.equal(saved.sessions.length,1);assert.equal(saved.sessions[0].startedAt,running.startedAt);
    assert.equal(await first.locator('.focus-session-copy h4').textContent(),title);assert.equal(await second.locator('.focus-session-copy h4').textContent(),title);
    assert.ok(!JSON.stringify(saved).includes('Never replace me'));
  });
  console.log(JSON.stringify({passed},null,2));
} finally { await browser.close(); }
