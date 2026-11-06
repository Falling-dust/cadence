// Start `npm start` separately. Optional overrides match browser-test.mjs:
// PLAYWRIGHT_MODULE, BROWSER_EXECUTABLE, and BASE_URL.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const project = fileURLToPath(new URL('..', import.meta.url));
const bundledPlaywright = 'C:/Users/dell/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
const modulePath = process.env.PLAYWRIGHT_MODULE || (existsSync(bundledPlaywright) ? bundledPlaywright : 'playwright');
const { chromium } = await import(path.isAbsolute(modulePath) ? pathToFileURL(modulePath).href : modulePath);
const bundledBrowser = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const executablePath = process.env.BROWSER_EXECUTABLE || (existsSync(bundledBrowser) ? bundledBrowser : undefined);
const base = process.env.BASE_URL || 'http://127.0.0.1:4175';
const output = path.join(project, 'artifacts');
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath, headless: true });
// A Chinese device still gets the intentional English default until a choice is made.
const context = await browser.newContext({ viewport: { width: 1440, height: 1050 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', acceptDownloads: true });
const page = await context.newPage();
const errors = [];
const reports = [];
const chinese = /[\u3400-\u9fff]/u;
page.on('pageerror', error => errors.push(error.message));
const readState = () => page.evaluate(() => JSON.parse(localStorage.getItem('cadence.v1')));
async function test(name, run) { await run(); reports.push(name); console.log(`PASS ${name}`); }
async function nav(view) {
  await page.getByTestId(`nav-${view}`).click();
  await page.waitForFunction(value => document.querySelector(`[data-testid="nav-${value}"]`)?.getAttribute('aria-current') === 'page', view);
}
async function language(value) {
  await page.locator(`[data-language="${value}"]`).click();
  await page.waitForFunction(value => document.documentElement.lang === value, value);
  assert.equal(await page.locator(`[data-language="${value}"]`).getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator(`[data-language="${value === 'en' ? 'zh-CN' : 'en'}"]`).getAttribute('aria-pressed'), 'false');
}
async function closeDialog() { await page.locator('#modal [data-close]').first().click(); }
async function download(button, filename) {
  const event = page.waitForEvent('download');
  await page.locator(button).click();
  const value = await event;
  assert.equal(await value.failure(), null);
  const bytes = await readFile(await value.path());
  if (filename) await value.saveAs(path.join(output, filename));
  return bytes;
}
async function parseSVG(bytes) {
  return page.evaluate(source => {
    const document = new DOMParser().parseFromString(source, 'image/svg+xml');
    return {
      error: document.querySelector('parsererror')?.textContent || null,
      text: document.documentElement.textContent,
      items: [...document.querySelectorAll('[data-item-id]')].map(node => node.getAttribute('data-item-id')),
      levels: [...document.querySelectorAll('[data-level]')].map(node => Number(node.getAttribute('data-level'))),
    };
  }, bytes.toString('utf8'));
}
async function assertPNG(bytes) {
  assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.ok(bytes.readUInt32BE(16) >= 1440 && bytes.readUInt32BE(20) > 300);
  assert.ok(bytes.length > 10000, 'PNG contains rendered content');
}

try {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });

  await test('A fresh browser starts in English and exposes both top-level language choices', async () => {
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    assert.equal(await page.getByTestId('nav-priority').textContent(), 'Priority map');
    assert.match(await page.locator('[data-language="en"]').textContent(), /English/);
    assert.match(await page.locator('[data-language="zh-CN"]').textContent(), /简体中文/);
  });

  const seed = await page.evaluate(async () => structuredClone((await import('./store.js')).getState()));
  const template = seed.items.find(item => item.kind === 'matter');
  seed.items = [
    { ...template, id: 'language-matter', title: 'Business · 练习中文 <A> & B', notes: 'Private notes 保留原文', color: '#123456', level: 7, scoreX: 40, priority: { x: 70, y: 75 } },
    { ...template, id: 'language-low', title: 'Low-level reading 阅读', notes: '', color: '#ffffff', level: 1, scoreX: 60, priority: { x: 25, y: 25 } },
    { ...template, id: 'language-business', title: 'Matter', kind: 'business', notes: 'A UI-looking title must stay verbatim.', color: '#325e4b', level: 2, priority: { x: 60, y: 30 } },
  ];
  seed.settings = { levelCount: 7, levelDescriptions: ['My own scale', '', '', '', '', '', 'Focused · 自定义含义'], savedColors: [] };
  seed.mood = { label: 'Bright thoughts 自由', level: 7 };
  seed.timer = null; seed.sessions = [];
  await page.evaluate(value => localStorage.setItem('cadence.v1', JSON.stringify(value)), seed);
  await page.reload({ waitUntil: 'networkidle' });

  await test('Switching languages translates modules and preserves personal data, filters, and location', async () => {
    const before = await readState();
    await page.locator('[data-filter="matter"]').click();
    await page.locator('#search').fill('Business');
    await language('zh-CN');
    assert.match(await page.getByTestId('nav-priority').textContent(), chinese);
    assert.match(await page.locator('h1').textContent(), chinese);
    assert.match(await page.locator('#search').getAttribute('placeholder'), chinese);
    assert.match(await page.locator('.map-remove').first().getAttribute('aria-label'), chinese);
    assert.equal(await page.locator('#search').inputValue(), 'Business');
    assert.equal(await page.locator('[data-filter="matter"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.mood-choice strong').textContent(), seed.mood.label);
    assert.equal(await page.locator('.map-card strong').textContent(), seed.items[0].title);
    await language('en');
    assert.equal(await page.getByTestId('nav-priority').textContent(), 'Priority map');
    assert.equal(await page.locator('#search').inputValue(), 'Business');
    await page.locator('#search').fill('');
    await page.locator('[data-filter="all"]').click();
    await nav('strings');
    await page.locator('#match-only').check();
    await language('zh-CN');
    assert.match(await page.getByTestId('nav-strings').textContent(), chinese);
    assert.equal(await page.locator('#match-only').isChecked(), true);
    assert.match(await page.locator('.score-level-label').first().textContent(), /Focused · 自定义含义/);
    assert.equal(await page.locator('.score-card').count(), 1);
    assert.equal(new URL(page.url()).hash, '#strings');
    await language('en');
    assert.equal(await page.getByTestId('nav-strings').textContent(), 'Mood & strings');
    assert.deepEqual(await readState(), before, 'Switching never rewrites workspace records');
    await page.locator('#match-only').uncheck();
    await language('zh-CN');
  });

  await test('The saved choice survives reload and localizes document metadata and dialogs', async () => {
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
    assert.equal(await page.evaluate(() => localStorage.getItem('cadence.language')), 'zh-CN');
    assert.match(await page.title(), chinese);
    assert.match(await page.locator('#modal').getAttribute('aria-label'), chinese);
    await page.locator('[data-action="levels"]').click();
    assert.match(await page.locator('#modal h2').textContent(), chinese);
    assert.equal(await page.locator('[data-description="6"]').inputValue(), 'Focused · 自定义含义');
    await closeDialog();
    await page.locator('.avatar').click();
    assert.match(await page.locator('#export-data').textContent(), chinese);
    const exported = JSON.parse((await download('#export-data')).toString('utf8'));
    assert.deepEqual(exported, await readState());
    await closeDialog();
  });

  let newId;
  await test('Chinese forms create shared items and map removal retains data with localized Undo', async () => {
    await page.getByTestId('add-item').click();
    assert.match(await page.locator('#modal h2').textContent(), chinese);
    assert.match(await page.getByTestId('item-title').getAttribute('placeholder'), chinese);
    assert.match(await page.locator('[data-color-reset]').textContent(), chinese);
    await page.getByTestId('item-title').fill('学习词汇 Vocabulary');
    await page.getByTestId('item-level').selectOption('7');
    await page.locator('[name="notes"]').fill('只保留原文，不自动翻译');
    await page.getByTestId('item-color-hex').fill('#654321');
    await page.locator('#item-form [name="placed"]').check();
    await page.getByTestId('save-item').click();
    const saved = (await readState()).items.find(item => item.title === '学习词汇 Vocabulary');
    newId = saved.id;
    assert.equal(saved.kind, 'matter'); assert.equal(saved.color, '#654321');
    assert.equal(await page.locator(`.score-card[data-item-id="${newId}"]`).count(), 1);
    await nav('priority');
    await page.locator(`[data-unplace="${newId}"]`).click();
    assert.match(await page.locator('#toast [data-toast-action]').textContent(), chinese);
    assert.deepEqual((await readState()).items.find(item => item.id === newId), { ...saved, priority: null });
    await page.locator('#toast [data-toast-action]').click();
    assert.deepEqual((await readState()).items.find(item => item.id === newId), saved);
    await page.locator(`.library-card[data-item-id="${newId}"]`).click();
    assert.match(await page.locator('#delete-item').textContent(), chinese);
    await closeDialog();
  });

  await test('Chinese map and composition snapshots download valid SVG and PNG', async () => {
    const before = await readState();
    for (const view of ['priority', 'strings']) {
      await nav(view);
      await page.getByTestId(`${view}-snapshot`).click();
      assert.match(await page.locator('#modal h2').textContent(), chinese);
      const bytes = await download('#snapshot-svg', `${view}-zh-snapshot.svg`);
      const svg = await parseSVG(bytes);
      assert.equal(svg.error, null);
      assert.match(svg.text, chinese);
      assert.match(svg.text, /Business · 练习中文 <A> & B/);
      assert.doesNotMatch(svg.text, /Private notes|只保留原文/);
      assert.doesNotMatch(svg.text, /Cadence priority map snapshot|Cadence composition snapshot|IMPORTANCE|URGENCY/);
      if (view === 'strings') {
        assert.deepEqual(svg.levels, [7, 6, 5, 4, 3, 2, 1]);
        assert.match(svg.text, /Focused · 自定义含义/);
      }
      await assertPNG(await download('#snapshot-png', `${view}-zh-snapshot.png`));
      await closeDialog();
    }
    assert.deepEqual(await readState(), before);
  });

  await test('Focus drafts and calendar selection survive language switches', async () => {
    await nav('focus');
    assert.match(await page.getByTestId('nav-focus').textContent(), chinese);
    assert.match(await page.locator('#focus-title').getAttribute('placeholder'), chinese);
    await page.locator('#focus-item').selectOption(newId);
    await page.locator('#focus-title').fill('Draft 中文练习');
    await page.locator('[data-focus-action="previous-week"]').click();
    const selected = await page.locator('.focus-day.is-selected').getAttribute('data-focus-day');
    await language('en');
    assert.equal(await page.getByTestId('nav-focus').textContent(), 'Focus timer');
    assert.equal(await page.locator('#focus-title').inputValue(), 'Draft 中文练习');
    assert.equal(await page.locator('#focus-item').inputValue(), newId);
    assert.equal(await page.locator('.focus-day.is-selected').getAttribute('data-focus-day'), selected);
    await language('zh-CN');
    assert.match(await page.locator('.focus-day-name').first().textContent(), chinese);
    assert.equal(await page.locator('#focus-title').inputValue(), 'Draft 中文练习');
    assert.equal(await page.locator('.focus-day.is-selected').getAttribute('data-focus-day'), selected);
  });

  await test('A running timer continues through switches and reload, then exports Chinese calendar labels', async () => {
    await page.locator('.focus-form button[type="submit"]').click();
    const timer = (await readState()).timer;
    await language('en');
    assert.deepEqual((await readState()).timer, timer);
    await language('zh-CN');
    await page.reload({ waitUntil: 'networkidle' });
    assert.deepEqual((await readState()).timer, timer);
    assert.equal(await page.locator('.focus-running-title').textContent(), 'Draft 中文练习');
    await page.waitForTimeout(1100);
    assert.notEqual(await page.locator('.focus-clock').textContent(), '00:00:00');
    await page.locator('[data-focus-action="stop"]').click();
    const state = await readState();
    assert.equal(state.timer, null); assert.equal(state.sessions.length, 1);
    assert.equal(state.sessions[0].title, 'Draft 中文练习');
    assert.ok(state.sessions[0].durationMs >= 1000);
    const calendar = (await download('[data-focus-action="export"]')).toString('utf8').replaceAll('\r\n ', '');
    assert.match(calendar, /SUMMARY:Draft 中文练习/);
    assert.match(calendar, /DESCRIPTION:[^\r\n]*[\u3400-\u9fff]/u);
  });

  await test('The language switch stays visible, readable, and keyboard usable on mobile', async () => {
    await page.setViewportSize({ width: 375, height: 844 });
    for (const view of ['priority', 'strings', 'focus']) {
      await nav(view);
      for (const value of ['en', 'zh-CN']) {
        await language(value);
        await page.evaluate(() => window.scrollTo(0, 0));
        for (const code of ['en', 'zh-CN']) {
          const box = await page.locator(`[data-language="${code}"]`).boundingBox();
          assert.ok(box && box.x >= 0 && box.x + box.width <= 376 && box.y >= 0 && box.y < 160, `${view}/${value}: switch visible at the top`);
          const size = await page.locator(`[data-language="${code}"]`).evaluate(node => parseFloat(getComputedStyle(node).fontSize));
          assert.ok(size >= 12, 'Language labels remain readable');
        }
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${view}/${value}: no horizontal page overflow`);
      }
      await page.screenshot({ path: path.join(output, `${view}-zh-mobile.png`), fullPage: true });
    }
    await page.locator('[data-language="en"]').focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    assert.equal(await page.evaluate(() => localStorage.getItem('cadence.language')), 'en');
  });

  await page.setViewportSize({ width: 1440, height: 1050 });
  await nav('priority'); await language('zh-CN');
  await page.screenshot({ path: path.join(output, 'priority-zh-desktop.png'), fullPage: true });
  assert.deepEqual(errors, [], 'Browser should not emit uncaught JavaScript errors');
  console.log(JSON.stringify({ passed: reports.length, screenshots: output, consoleErrors: errors.length }, null, 2));
} catch (error) {
  await page.screenshot({ path: path.join(output, 'language-failure.png'), fullPage: true }).catch(() => {});
  console.error(error); console.error('Browser errors:', errors);
  process.exitCode = 1;
} finally {
  await context.close();
  await browser.close();
}
