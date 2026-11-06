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
const context = await browser.newContext({ viewport: { width: 1440, height: 1050 }, locale: 'en-US', timezoneId: 'Asia/Shanghai', acceptDownloads: true });
const page = await context.newPage();
const errors = [], reports = [];
page.on('pageerror', error => errors.push(error.message));
const state = () => page.evaluate(async () => structuredClone((await import('./store.js')).getState()));
const item = async id => (await state()).items.find(entry => entry.id === id);
async function test(name, run) { await run(); reports.push(name); console.log(`PASS ${name}`); }
async function nav(view) {
  await page.getByTestId(`nav-${view}`).click();
  await page.waitForFunction(value => document.querySelector(`[data-testid="nav-${value}"]`)?.getAttribute('aria-current') === 'page', view);
}
async function edit(id) { await page.locator(`.library-card[data-item-id="${id}"]`).click(); }
async function closeDialog() { await page.locator('#modal [data-close]').first().click(); }
async function range(testId, value) {
  await page.getByTestId(testId).evaluate((input, next) => {
    input.value = String(next);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}
async function importWorkspace(value) {
  await page.locator('.avatar').click();
  await page.locator('#backup-file').setInputFiles({ name: 'appearance-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(value)) });
  await page.locator('#confirm-action').click();
}
async function download(selector, filename) {
  const event = page.waitForEvent('download');
  await page.locator(selector).click();
  const result = await event;
  assert.equal(await result.failure(), null);
  const bytes = await readFile(await result.path());
  if (filename) await result.saveAs(path.join(output, filename));
  return bytes;
}
async function style(selector) {
  return page.locator(selector).evaluate(node => {
    const text = node.querySelector('strong,.library-card-text strong,.score-card>span:last-child') || node;
    const background = getComputedStyle(node).backgroundColor;
    const match = background.match(/^rgba?\((.+)\)$/);
    const channels = match ? match[1].split(',').map(Number) : [];
    return { background, alpha: channels.length === 4 ? channels[3] : 1, opacity: Number(getComputedStyle(node).opacity), textOpacity: Number(getComputedStyle(text).opacity), fontSize: parseFloat(getComputedStyle(text).fontSize), width: node.getBoundingClientRect().width };
  });
}
async function inspectSVG(bytes) {
  return page.evaluate(source => {
    const svg = new DOMParser().parseFromString(source, 'image/svg+xml');
    return {
      error: svg.querySelector('parsererror')?.textContent || null,
      text: svg.documentElement.textContent,
      cards: [...svg.querySelectorAll('g[data-item-id]')].map(group => {
        const rect = group.querySelector('rect');
        return { id: group.getAttribute('data-item-id'), width: Number(rect.getAttribute('width')), opacity: Number(rect.getAttribute('fill-opacity') ?? 1), groupOpacity: Number(group.getAttribute('opacity') ?? 1), title: group.querySelector('title')?.textContent };
      }),
    };
  }, bytes.toString('utf8'));
}
async function assertCardsInsideMap() {
  const bounds = await page.evaluate(() => {
    const board = document.querySelector('.matrix').getBoundingClientRect();
    return [...document.querySelectorAll('.map-entry')].map(node => {
      const box = node.getBoundingClientRect();
      return { id: node.querySelector('[data-item-id]').dataset.itemId, left: box.left - board.left, top: box.top - board.top, right: board.right - box.right, bottom: board.bottom - box.bottom };
    });
  });
  for (const entry of bounds) assert.ok(entry.left >= -1 && entry.top >= -1 && entry.right >= -1 && entry.bottom >= -1, `Card must stay reachable at edges: ${JSON.stringify(entry)}`);
}

try {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  const legacy = await state();
  const template = legacy.items.find(entry => entry.kind === 'matter');
  legacy.items = [
    { ...template, id: 'appearance-large', title: 'Study words 学习', color: '#325e4b', priority: { x: 100, y: 100 }, level: 3, scoreX: 25 },
    { ...template, id: 'appearance-small', title: 'Study words 学习', color: '#325e4b', priority: { x: 0, y: 0 }, level: 3, scoreX: 75 },
    { ...template, id: 'appearance-library', title: 'Keep a custom palette', color: null, kind: 'business', priority: null },
  ];
  legacy.items.forEach(entry => { delete entry.opacity; delete entry.mapScale; });
  delete legacy.settings.savedColors;
  legacy.sessions = []; legacy.timer = null;
  let paletteId, savedBackup;

  await test('Legacy backups gain safe appearance defaults without losing item records', async () => {
    await importWorkspace(legacy);
    const normalized = await state();
    assert.deepEqual(normalized.settings.savedColors, []);
    normalized.items.forEach(entry => { assert.equal(entry.opacity, 1); assert.equal(entry.mapScale, 1); });
    assert.deepEqual(normalized.items.map(({ opacity, mapScale, ...entry }) => entry), legacy.items);
    await edit('appearance-large');
    assert.equal(await page.getByTestId('item-opacity').inputValue(), '100');
    assert.equal(await page.getByTestId('item-map-scale').inputValue(), '100');
    await closeDialog();
  });

  await test('Appearance previews update immediately while Cancel preserves the saved item', async () => {
    const before = await item('appearance-large');
    await edit(before.id);
    const start = await style('.preview-card');
    await page.getByTestId('item-color-hex').fill('#123456');
    await range('item-opacity', 40);
    await range('item-map-scale', 150);
    const preview = await style('.preview-card');
    assert.equal(preview.alpha, .4);
    assert.equal(preview.opacity, 1); assert.equal(preview.textOpacity, 1);
    assert.ok(preview.width > start.width, 'Preview shows the selected larger map size');
    assert.deepEqual(await item(before.id), before);
    await closeDialog();
    assert.deepEqual(await item(before.id), before);
  });

  await test('Named palette colors save independently, escape names, and prevent duplicate hex entries', async () => {
    const before = await item('appearance-large');
    await edit(before.id);
    await page.getByTestId('item-title').fill('Uncommitted item edit');
    await page.getByTestId('item-color-hex').fill('#123456');
    await page.locator('[name="colorName"]').fill('<study & 学习>');
    await page.getByTestId('save-color').click();
    const saved = (await state()).settings.savedColors;
    assert.equal(saved.length, 1); assert.equal(saved[0].color, '#123456'); assert.equal(saved[0].name, '<study & 学习>');
    paletteId = saved[0].id;
    assert.equal(await page.getByTestId('item-title').inputValue(), 'Uncommitted item edit');
    assert.equal(await page.locator('#modal study').count(), 0, 'Palette names are text, not injected markup');
    assert.match(await page.locator(`[data-saved-color="${paletteId}"]`).getAttribute('aria-label'), /<study & 学习>/);
    await page.getByTestId('save-color').click();
    assert.equal((await state()).settings.savedColors.length, 1);
    await closeDialog();
    assert.deepEqual(await item(before.id), before);
    assert.equal((await state()).settings.savedColors[0].id, paletteId);
  });

  await test('Saved colors and opacity apply to both boards, with map size affecting only the map', async () => {
    await nav('strings');
    const oldScoreWidth = (await style('.score-card[data-item-id="appearance-large"]')).width;
    await nav('priority');
    const oldMapWidth = (await style('.map-card[data-item-id="appearance-large"]')).width;
    await edit('appearance-large');
    await page.locator(`[data-saved-color="${paletteId}"]`).click();
    await range('item-opacity', 40); await range('item-map-scale', 150);
    await page.getByTestId('save-item').click();
    const current = await item('appearance-large');
    assert.equal(current.color, '#123456'); assert.equal(current.opacity, .4); assert.equal(current.mapScale, 1.5);
    const map = await style('.map-card[data-item-id="appearance-large"]');
    assert.equal(map.alpha, .4); assert.equal(map.opacity, 1); assert.equal(map.textOpacity, 1);
    assert.ok(map.width > oldMapWidth);
    await assertCardsInsideMap();
    await nav('strings');
    const score = await style('.score-card[data-item-id="appearance-large"]');
    assert.equal(score.alpha, .4); assert.ok(Math.abs(score.width - oldScoreWidth) < 1);
    const library = await style('.library-card[data-item-id="appearance-large"]');
    assert.equal(library.alpha, .4);
    await nav('priority');
  });

  await test('A reusable palette can be removed without changing assigned cards or hiding transparent text', async () => {
    await edit('appearance-small');
    await page.locator(`[data-saved-color="${paletteId}"]`).click();
    await range('item-opacity', 0); await range('item-map-scale', 75);
    await page.getByTestId('save-item').click();
    const smaller = await item('appearance-small');
    assert.equal(smaller.color, '#123456'); assert.equal(smaller.opacity, 0); assert.equal(smaller.mapScale, .75);
    const card = await style('.map-card[data-item-id="appearance-small"]');
    assert.equal(card.alpha, 0); assert.equal(card.opacity, 1); assert.equal(card.textOpacity, 1);
    assert.ok(card.fontSize >= 14, 'Small cards retain readable titles');
    const before = (await state()).items;
    await edit('appearance-library');
    await page.locator(`[data-remove-color="${paletteId}"]`).click();
    assert.equal((await state()).settings.savedColors.length, 0);
    assert.deepEqual((await state()).items, before);
    await page.getByTestId('item-color-hex').fill('#804020');
    await page.locator('[name="colorName"]').fill('Reading 阅读');
    await page.getByTestId('save-color').click();
    await closeDialog();
    assert.deepEqual((await state()).items, before);
  });

  await test('Appearance and palette survive reload and JSON backup replacement', async () => {
    const before = await state();
    await page.reload({ waitUntil: 'networkidle' });
    assert.deepEqual(await state(), before);
    await page.locator('.avatar').click();
    savedBackup = JSON.parse((await download('#export-data')).toString('utf8'));
    assert.deepEqual(savedBackup, before);
    await closeDialog();
    await importWorkspace(legacy);
    assert.equal((await state()).settings.savedColors.length, 0);
    await importWorkspace(savedBackup);
    assert.deepEqual(await state(), before);
  });

  await test('PNG and SVG snapshots preserve opacity and map-only card sizing', async () => {
    const before = await state();
    for (const view of ['priority', 'strings']) {
      await nav(view); await page.getByTestId(`${view}-snapshot`).click();
      const svg = await inspectSVG(await download('#snapshot-svg', `appearance-${view}.svg`));
      assert.equal(svg.error, null);
      const large = svg.cards.find(entry => entry.id === 'appearance-large');
      const small = svg.cards.find(entry => entry.id === 'appearance-small');
      assert.equal(large.opacity, .4); assert.equal(small.opacity, 0);
      assert.equal(large.groupOpacity, 1); assert.equal(small.groupOpacity, 1);
      assert.equal(large.title, 'Study words 学习');
      if (view === 'priority') assert.ok(large.width > small.width * 1.7, 'Snapshot retains map scale differences');
      else assert.equal(large.width, small.width, 'Map scale does not resize composition cards');
      const png = await download('#snapshot-png', `appearance-${view}.png`);
      assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
      assert.ok(png.readUInt32BE(16) >= 1440 && png.length > 10000);
      await closeDialog();
    }
    assert.deepEqual(await state(), before);
  });

  await test('Scaled cards remain reachable at map edges and appearance controls work in Chinese on mobile', async () => {
    await nav('priority');
    for (const width of [1440, 800, 375, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await assertCardsInsideMap();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${width}px viewport has no horizontal overflow`);
    }
    await page.setViewportSize({ width: 375, height: 844 });
    await page.locator('[data-language="zh-CN"]').click();
    await edit('appearance-large');
    for (const selector of ['[data-testid="item-opacity"]', '[data-testid="item-map-scale"]']) {
      assert.match(await page.locator(selector).locator('..').textContent(), /[\u3400-\u9fff]/u);
    }
    assert.match(await page.getByTestId('save-color').textContent(), /[\u3400-\u9fff]/u);
    const box = await page.locator('#modal').boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 376);
    await range('item-opacity', 65); await range('item-map-scale', 125);
    await page.getByTestId('save-item').click();
    assert.equal((await item('appearance-large')).opacity, .65);
    assert.equal((await item('appearance-large')).mapScale, 1.25);
    await assertCardsInsideMap();
    await page.screenshot({ path: path.join(output, 'appearance-zh-mobile.png'), fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1050 });
    await page.locator('[data-language="en"]').click();
    await edit('appearance-large');
    await page.screenshot({ path: path.join(output, 'appearance-editor-desktop.png'), fullPage: true });
    await closeDialog();
  });

  assert.deepEqual(errors, [], 'No uncaught browser errors');
  console.log(JSON.stringify({ passed: reports.length, screenshots: output, consoleErrors: errors.length }, null, 2));
} catch (error) {
  await page.screenshot({ path: path.join(output, 'appearance-failure.png'), fullPage: true }).catch(() => {});
  console.error(error); console.error('Browser errors:', errors);
  process.exitCode = 1;
} finally {
  await context.close(); await browser.close();
}
