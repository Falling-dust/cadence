// Optional QA dependency: npm install --no-save playwright, or set PLAYWRIGHT_MODULE
// to an absolute path to its index.mjs. Set BROWSER_EXECUTABLE for a local browser.
// Start `npm start` separately. BASE_URL defaults to http://127.0.0.1:4175.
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
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const reports = [];
const readState = () => page.evaluate(() => JSON.parse(localStorage.getItem('cadence.v1')));
async function test(name, run) { await run(); reports.push(name); console.log(`PASS ${name}`); }
async function nav(view) {
  await page.getByTestId(`nav-${view}`).click();
  await page.waitForURL(`**/#${view}`);
  await page.waitForFunction(name => document.querySelector(`[data-testid="nav-${name}"]`)?.getAttribute('aria-current') === 'page', view);
}
async function dragTo(source, target, xFraction, yFraction = 0.5) {
  await source.scrollIntoViewIfNeeded();
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  assert.ok(from && to, 'Drag source and destination must be visible');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width * xFraction, to.y + to.height * yFraction, { steps: 20 });
  await page.mouse.up();
  await page.waitForTimeout(300); // The UI intentionally suppresses the synthetic post-drag click.
}

async function assertReadableText(label) {
  const result = await page.evaluate(() => {
    const primary = '.library-card-text strong,.map-card strong,.score-card>span:last-child,.focus-label,.focus-session-copy h4';
    const supporting = '.section-description,.library-card-text small,.map-card-kind,.axis-label,.score-level-label strong,.score-level-label small,.page-subtitle,.completed-toggle,.focus-calendar-note,.focus-day-name,.focus-day-total,.nav-item,.nav-item span,.mood-choice small,.section-label,.eyebrow,.board-footer,.board-footer>span,.board-footer .legend>span';
    const inspect = (selector, minimum) => [...document.querySelectorAll(selector)].filter(node => node.getClientRects().length && getComputedStyle(node).display !== 'none').map(node => ({
      text: node.textContent.trim().slice(0, 70), size: Number.parseFloat(getComputedStyle(node).fontSize), minimum,
    })).filter(entry => entry.size < minimum);
    return [...inspect(primary, 14), ...inspect(supporting, 12)];
  });
  assert.deepEqual(result, [], `${label}: text below the readable size floor: ${JSON.stringify(result)}`);
}

async function assertCardColor(selector, background, foreground) {
  const colors = await page.locator(selector).evaluate(node => {
    const text = node.querySelector('.library-card-text strong, strong, .score-card>span:last-child') || node;
    return { background: getComputedStyle(node).backgroundColor, foreground: getComputedStyle(text).color };
  });
  assert.equal(colors.background, background, `${selector}: background color`);
  assert.equal(colors.foreground, foreground, `${selector}: readable text color`);
}

async function importWorkspace(state, name = 'scenario.json') {
  await page.locator('.avatar[data-action="settings"]').click();
  await page.locator('#backup-file').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(state)) });
  await page.locator('#confirm-action').click();
}

async function inspectSVG(svg) {
  return page.evaluate(source => {
    const document = new DOMParser().parseFromString(source, 'image/svg+xml');
    return {
      parseError: document.querySelector('parsererror')?.textContent || null,
      text: document.documentElement.textContent,
      width: Number(document.documentElement.getAttribute('width')),
      height: Number(document.documentElement.getAttribute('height')),
      levels: [...document.querySelectorAll('[data-level]')].map(node => Number(node.getAttribute('data-level'))),
      items: [...document.querySelectorAll('[data-item-id]')].map(node => node.getAttribute('data-item-id')),
      view: document.documentElement.getAttribute('data-view'),
      hasForeignObject: !!document.querySelector('foreignObject'),
    };
  }, svg);
}

async function inspectPNG(bytes) {
  assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'Download must be a PNG');
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
  assert.ok(width >= 1440 && height > 300, 'PNG has useful export dimensions');
  assert.ok(width * height <= 25_000_000, 'PNG is bounded for browser memory');
  const colors = await page.evaluate(async base64 => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width; canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const values = new Set();
    for (let row = 1; row <= 12; row++) for (let column = 1; column <= 12; column++) {
      const x = Math.floor(canvas.width * column / 13), y = Math.floor(canvas.height * row / 13);
      values.add([...context.getImageData(x, y, 1, 1).data].join(','));
    }
    return values.size;
  }, bytes.toString('base64'));
  assert.ok(colors >= 3, 'PNG should contain rendered board content, not a blank canvas');
  return { width, height };
}

try {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });

  await test('Initial map retains four dimmed library copies and seven sample items', async () => {
    assert.equal(await page.locator('.library-card').count(), 7);
    assert.equal(await page.locator('.map-card').count(), 4);
    assert.equal(await page.locator('.library-card.is-placed').count(), 4);
    await assertReadableText('Desktop priority');
    await page.screenshot({ path: path.join(output, 'priority-desktop.png'), fullPage: true });
  });

  await test('Pointer drag places a library item and repositions it on the map', async () => {
    const id = 'demo-portfolio';
    await dragTo(page.locator(`.library-card[data-item-id="${id}"]`), page.getByTestId('priority-board'), 0.6, 0.55);
    const placed = (await readState()).items.find(item => item.id === id);
    assert.ok(Math.abs(placed.priority.x - 60) <= 2 && Math.abs(placed.priority.y - 45) <= 2);
    assert.equal(await page.locator(`.library-card.is-placed[data-item-id="${id}"]`).count(), 1);
    assert.equal(await page.locator(`.map-card[data-item-id="${id}"]`).count(), 1);
    await dragTo(page.locator(`.map-card[data-item-id="${id}"]`), page.getByTestId('priority-board'), 0.28, 0.68);
    const moved = (await readState()).items.find(item => item.id === id);
    assert.ok(Math.abs(moved.priority.x - 28) <= 2 && Math.abs(moved.priority.y - 32) <= 2);
    await page.locator(`.map-card[data-item-id="${id}"]`).focus();
    await page.keyboard.press('ArrowRight');
    assert.equal((await readState()).items.find(item => item.id === id).priority.x, moved.priority.x + 2);
  });

  let matterId;
  await test('A new Matter is shared between both modules', async () => {
    await nav('strings');
    assert.equal(await page.locator('.mood-panel').count(), 0, 'Module 2 has no left mood panel');
    await page.getByTestId('add-item').click();
    await page.getByTestId('item-title').fill('QA shared matter');
    assert.equal(await page.getByTestId('item-kind').inputValue(), 'matter');
    await page.getByTestId('item-level').selectOption('4');
    await page.locator('[name="notes"]').fill('Shared record, two views.');
    await page.getByTestId('save-item').click();
    matterId = (await readState()).items.find(item => item.title === 'QA shared matter').id;
    assert.equal(await page.locator(`.score-card[data-item-id="${matterId}"]`).count(), 1);
    await nav('priority');
    assert.equal(await page.locator(`.library-card[data-item-id="${matterId}"]`).count(), 1);
    await nav('strings');
  });

  await test('Item colors support picker, hex, swatches, automatic reset and bright board copies', async () => {
    await page.locator(`.score-card[data-item-id="${matterId}"]`).click();
    await page.getByTestId('item-color').evaluate(input => {
      input.value = '#000000';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    assert.equal(await page.getByTestId('item-color-hex').inputValue(), '#000000');
    await page.getByTestId('save-item').click();
    assert.equal((await readState()).items.find(item => item.id === matterId).color, '#000000');
    await assertCardColor(`.score-card[data-item-id="${matterId}"]`, 'rgb(0, 0, 0)', 'rgb(255, 255, 255)');
    await page.reload({ waitUntil: 'networkidle' });
    await assertCardColor(`.score-card[data-item-id="${matterId}"]`, 'rgb(0, 0, 0)', 'rgb(255, 255, 255)');

    await page.locator(`.score-card[data-item-id="${matterId}"]`).click();
    await page.getByTestId('item-color-hex').fill('#ffffff');
    await page.getByTestId('save-item').click();
    await assertCardColor(`.score-card[data-item-id="${matterId}"]`, 'rgb(255, 255, 255)', 'rgb(0, 0, 0)');
    await nav('priority');
    await assertCardColor(`.library-card[data-item-id="${matterId}"]`, 'rgb(255, 255, 255)', 'rgb(0, 0, 0)');
    await page.locator(`.library-card[data-item-id="${matterId}"]`).click();
    await page.getByRole('button', { name: 'Use Evergreen', exact: true }).click();
    await page.locator('#item-form [name="placed"]').check();
    await page.getByTestId('save-item').click();
    await assertCardColor(`.map-card[data-item-id="${matterId}"]`, 'rgb(50, 94, 75)', 'rgb(255, 255, 255)');
    const dimmed = page.locator(`.library-card.is-placed[data-item-id="${matterId}"]`);
    assert.equal(await dimmed.count(), 1);
    assert.notEqual(await dimmed.evaluate(node => getComputedStyle(node).backgroundColor), 'rgb(50, 94, 75)');

    await nav('strings');
    await assertCardColor(`.score-card[data-item-id="${matterId}"]`, 'rgb(50, 94, 75)', 'rgb(255, 255, 255)');
    await page.locator(`.score-card[data-item-id="${matterId}"]`).click();
    await page.locator('[data-color-reset]').click();
    await page.getByTestId('save-item').click();
    assert.equal((await readState()).items.find(item => item.id === matterId).color, null);
    assert.equal(await page.locator(`.score-card.has-custom-color[data-item-id="${matterId}"]`).count(), 0);
    await page.locator(`.score-card[data-item-id="${matterId}"]`).click();
    await page.getByTestId('item-color-hex').fill('#xyzxyz');
    await page.getByTestId('save-item').click();
    assert.equal(await page.locator('#modal').evaluate(node => node.open), true, 'Invalid hex must not close the item form');
    assert.equal((await readState()).items.find(item => item.id === matterId).color, null);
    await page.getByTestId('item-color-hex').fill('#123456');
    await page.getByTestId('save-item').click();
    assert.equal((await readState()).items.find(item => item.id === matterId).color, '#123456');
  });

  await test('Score dragging changes custom frequency and mood filtering matches it', async () => {
    await dragTo(page.locator(`.score-card[data-item-id="${matterId}"]`), page.locator('.score-lane[data-level="5"]'), 0.6);
    assert.equal((await readState()).items.find(item => item.id === matterId).level, 5);
    await nav('priority');
    await page.locator('[data-action="mood"]').click();
    await page.locator('#mood-form [name="label"]').fill('In my own rhythm');
    await page.locator('#mood-form [name="level"]').selectOption('5');
    await page.locator('#mood-form button[type="submit"]').click();
    await nav('strings');
    await page.locator('#match-only').check();
    assert.equal(await page.locator('.score-card').count(), 1);
    assert.equal(await page.locator(`.score-card[data-item-id="${matterId}"]`).count(), 1);
    await page.locator('#match-only').uncheck();
    await assertReadableText('Desktop strings');
    await page.screenshot({ path: path.join(output, 'strings-desktop.png'), fullPage: true });
  });

  await test('Custom descriptions and level-count changes retain activities', async () => {
    await page.locator('[data-action="levels"]').click();
    await page.locator('#levels-form [name="count"]').fill('6');
    await page.locator('[data-description="5"]').fill('Inventing');
    await page.locator('#levels-form button[type="submit"]').click();
    assert.equal(await page.locator('.score-lane').count(), 6);
    assert.equal((await readState()).settings.levelDescriptions[5], 'Inventing');
    await page.locator('[data-action="levels"]').click();
    await page.locator('#levels-form [name="count"]').fill('3');
    await page.locator('#levels-form button[type="submit"]').click();
    const state = await readState();
    assert.equal(state.mood.level, 3);
    assert.equal(state.items.find(item => item.id === matterId).level, 3);
    assert.equal(state.items.length, 8);
    assert.equal(await page.locator('.score-lane').count(), 3);
  });

  await test('Editing, keyboard placement, completion and reload preserve shared state', async () => {
    await nav('priority');
    await page.locator(`.library-card[data-item-id="${matterId}"]`).click();
    await page.getByTestId('item-title').fill('QA revised matter');
    await page.locator('#item-form [name="placed"]').check();
    await page.locator('#item-form [name="urgency"]').focus();
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await page.getByTestId('save-item').click();
    assert.equal((await readState()).items.find(item => item.id === matterId).priority.x, 1);
    await page.locator(`.library-card[data-item-id="${matterId}"]`).click();
    await page.locator('#item-form [name="completed"]').check();
    await page.getByTestId('save-item').click();
    assert.equal(await page.locator(`.library-card[data-item-id="${matterId}"]`).count(), 0);
    await page.locator('#show-completed').check();
    assert.equal(await page.locator(`.library-card.is-complete[data-item-id="${matterId}"]`).count(), 1);
    await page.reload({ waitUntil: 'networkidle' });
    const saved = (await readState()).items.find(item => item.id === matterId);
    assert.equal(saved.title, 'QA revised matter');
    assert.equal(saved.completed, true);
    assert.equal(saved.priority.x, 1);
    assert.equal(saved.color, '#123456', 'Unrelated edits and scale changes preserve custom color');
  });

  let backup;
  await test('Backup export and invalid import preserve existing data', async () => {
    await page.locator('.avatar[data-action="settings"]').click();
    const downloadEvent = page.waitForEvent('download');
    await page.locator('#export-data').click();
    const download = await downloadEvent;
    backup = JSON.parse(await readFile(await download.path(), 'utf8'));
    assert.equal(backup.items.length, 8);
    assert.equal(backup.items.find(item => item.id === matterId).color, '#123456');
    await page.locator('#backup-file').setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{"version":999}') });
    await page.locator('#confirm-action').click();
    assert.equal((await readState()).items.length, 8);
    assert.match(await page.locator('#toast').textContent(), /version.*not supported/i);
    await page.locator('#modal [data-close]').first().click();
  });

  await test('Timer survives reload and writes a calendar session plus valid ICS', async () => {
    await nav('focus');
    await page.locator('#focus-title').fill('QA focus session, with a comma');
    await page.locator('.focus-form button[type="submit"]').click();
    const startedAt = (await readState()).timer.startedAt;
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal((await readState()).timer.startedAt, startedAt);
    await page.waitForTimeout(1100);
    assert.notEqual(await page.locator('.focus-clock').textContent(), '00:00:00');
    await page.locator('[data-focus-action="stop"]').click();
    const state = await readState();
    assert.equal(state.timer, null);
    assert.equal(state.sessions.length, 1);
    assert.ok(state.sessions[0].durationMs >= 1000);
    assert.equal(await page.locator('.focus-session').count(), 1);
    assert.equal(await page.locator('.focus-day').count(), 7);
    const downloadEvent = page.waitForEvent('download');
    await page.locator('[data-focus-action="export"]').click();
    const download = await downloadEvent;
    const calendar = await readFile(await download.path(), 'utf8');
    assert.match(calendar, /BEGIN:VCALENDAR\r\n/);
    assert.match(calendar, /SUMMARY:QA focus session\\, with a comma/);
    assert.match(calendar, /DTSTART:\d{8}T\d{6}Z/);
    await assertReadableText('Desktop focus');
    await page.screenshot({ path: path.join(output, 'focus-desktop.png'), fullPage: true });
  });

  await test('Import confirmation restores the exported workspace', async () => {
    await page.locator('.avatar[data-action="settings"]').click();
    await page.locator('#backup-file').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
    assert.equal((await readState()).sessions.length, 1, 'Reading file must not replace data before confirmation');
    await page.locator('#confirm-action').click();
    assert.equal((await readState()).sessions.length, 0);
    assert.equal((await readState()).items.length, 8);
    assert.equal((await readState()).items.find(item => item.id === matterId).color, '#123456', 'Backup restore retains custom colors');
  });

  await test('Mobile views fit the viewport and allow form-based item entry', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const view of ['priority', 'strings', 'focus']) {
      await nav(view);
      const widths = await page.evaluate(() => ({ document: document.documentElement.scrollWidth, viewport: innerWidth }));
      assert.ok(widths.document <= widths.viewport + 1, `${view}: horizontal page overflow ${JSON.stringify(widths)}`);
      await assertReadableText(`Mobile ${view}`);
      await page.screenshot({ path: path.join(output, `${view}-mobile.png`), fullPage: true });
    }
    await nav('priority');
    await page.getByTestId('add-item').click();
    await page.getByTestId('item-title').fill('Added on a narrow screen');
    await page.locator('#item-form [name="placed"]').check();
    await page.getByTestId('save-item').click();
    const item = (await readState()).items.find(item => item.title === 'Added on a narrow screen');
    assert.ok(item.priority, 'Form provides an alternative to dragging');
  });

  await test('Long imported titles fit cards and same-level score items stay accessible', async () => {
    const extended = structuredClone(backup);
    const longBusiness = extended.items.find(item => item.id === 'demo-portfolio');
    longBusiness.title = 'W'.repeat(180);
    longBusiness.priority = { x: 50, y: 100 };
    for (const item of extended.items.filter(item => item.kind === 'matter')) {
      item.level = 3;
      item.scoreX = 50;
    }
    extended.items.find(item => item.id === 'demo-reading').title = 'A long imported activity title '.repeat(6).slice(0, 180);
    await page.setViewportSize({ width: 1440, height: 1050 });
    await page.locator('.avatar[data-action="settings"]').click();
    await page.locator('#backup-file').setInputFiles({ name: 'long-titles.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(extended)) });
    await page.locator('#confirm-action').click();
    const board = await page.getByTestId('priority-board').boundingBox();
    const card = await page.locator('.map-card[data-item-id="demo-portfolio"]').boundingBox();
    assert.ok(card.y >= board.y - 1 && card.y + card.height <= board.y + board.height + 1, `Long title card clipped: card=${JSON.stringify(card)} board=${JSON.stringify(board)}`);
    await nav('strings');
    await page.setViewportSize({ width: 390, height: 844 });
    const rectangles = await page.locator('.score-card').evaluateAll(nodes => nodes.map(node => {
      const r = node.getBoundingClientRect();
      return { id: node.dataset.itemId, x: r.x, y: r.y, right: r.right, bottom: r.bottom };
    }));
    for (let a = 0; a < rectangles.length; a++) for (let b = a + 1; b < rectangles.length; b++) {
      const first = rectangles[a], second = rectangles[b];
      const overlap = Math.min(first.right, second.right) > Math.max(first.x, second.x) + 1 && Math.min(first.bottom, second.bottom) > Math.max(first.y, second.y) + 1;
      assert.equal(overlap, false, `Score cards overlap: ${first.id} and ${second.id}`);
    }
    await page.screenshot({ path: path.join(output, 'strings-long-titles-mobile.png'), fullPage: true });
  });

  await test('Existing version-one backups without colors remain compatible', async () => {
    const legacy = structuredClone(backup);
    for (const item of legacy.items) delete item.color;
    await page.locator('.avatar[data-action="settings"]').click();
    await page.locator('#backup-file').setInputFiles({ name: 'legacy-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(legacy)) });
    await page.locator('#confirm-action').click();
    const imported = await readState();
    assert.equal(imported.items.length, legacy.items.length);
    assert.deepEqual(imported.items.map(item => item.title), legacy.items.map(item => item.title));
    assert.ok(imported.items.every(item => item.color === null));
    await page.reload({ waitUntil: 'networkidle' });
    assert.ok((await readState()).items.every(item => item.color === null));
  });

  let removalState;
  await test('Remove from map retains the collection record and Undo restores its coordinates', async () => {
    await page.setViewportSize({ width: 1440, height: 1050 });
    await nav('priority');
    removalState = structuredClone(backup);
    const target = removalState.items.find(item => item.id === 'demo-walk');
    target.priority = { x: 28, y: 65 }; target.color = '#364152'; target.notes = 'Keep this personal note';
    removalState.timer = { itemId: target.id, title: target.title, startedAt: Date.now() - 10000 };
    removalState.sessions = [{ id: 'remove-keeps-session', itemId: target.id, title: target.title, startedAt: Date.now() - 30000, endedAt: Date.now() - 20000, durationMs: 10000 }];
    await importWorkspace(removalState);
    await page.locator('[data-unplace="demo-walk"]').click();
    const after = await readState();
    assert.deepEqual(after.items.find(item => item.id === target.id), { ...target, priority: null });
    assert.equal(after.items.length, removalState.items.length);
    assert.deepEqual(after.sessions, removalState.sessions);
    assert.deepEqual(after.timer, removalState.timer);
    assert.equal(await page.locator('.map-card[data-item-id="demo-walk"]').count(), 0);
    assert.equal(await page.locator('.library-card.is-placed[data-item-id="demo-walk"]').count(), 0);
    await assertCardColor('.library-card[data-item-id="demo-walk"]', 'rgb(54, 65, 82)', 'rgb(255, 255, 255)');
    await page.locator('#toast [data-toast-action]').click();
    assert.deepEqual((await readState()).items.find(item => item.id === target.id), target);
    await nav('strings');
    assert.equal(await page.locator('.score-card[data-item-id="demo-walk"]').count(), 1);
    await nav('priority');
  });

  await test('Editor and keyboard removal both keep the underlying item', async () => {
    const before = (await readState()).items.find(item => item.id === 'demo-walk');
    await page.locator('.map-card[data-item-id="demo-walk"]').click();
    await page.getByTestId('remove-from-map').click();
    assert.equal(await page.locator('#modal').evaluate(node => node.open), false);
    assert.deepEqual((await readState()).items.find(item => item.id === before.id), { ...before, priority: null });
    await page.locator('#toast [data-toast-action]').click();
    await page.locator('.map-card[data-item-id="demo-walk"]').focus();
    await page.keyboard.press('Delete');
    assert.equal((await readState()).items.find(item => item.id === before.id).priority, null);
    await page.locator('#toast [data-toast-action]').click();
    assert.deepEqual((await readState()).items.find(item => item.id === before.id).priority, before.priority);
  });

  await test('Dragging back to the collection removes only placement and survives reload', async () => {
    const before = (await readState()).items.find(item => item.id === 'demo-walk');
    await dragTo(page.locator('.map-card[data-item-id="demo-walk"]'), page.locator('[data-drop-collection]'), 0.5, 0.08);
    assert.deepEqual((await readState()).items.find(item => item.id === before.id), { ...before, priority: null });
    await page.reload({ waitUntil: 'networkidle' });
    assert.deepEqual((await readState()).items.find(item => item.id === before.id), { ...before, priority: null });
    assert.equal(await page.locator('.map-card[data-item-id="demo-walk"]').count(), 0);
    assert.equal(await page.locator('.library-card[data-item-id="demo-walk"]').count(), 1);
  });

  await test('Delete everywhere requires explicit confirmation and preserves focus history', async () => {
    const before = await readState();
    await page.locator('.library-card[data-item-id="demo-walk"]').click();
    assert.equal(await page.locator('#delete-item').textContent(), 'Delete everywhere');
    await page.locator('#delete-item').click();
    assert.match(await page.locator('#modal').textContent(), /collection, priority map, and composition/);
    await page.locator('#modal [data-close]').first().click();
    assert.deepEqual(await readState(), before, 'Cancel must preserve the full workspace');
    await page.locator('.library-card[data-item-id="demo-walk"]').click();
    await page.locator('#delete-item').click();
    await page.locator('#confirm-action').click();
    const after = await readState();
    assert.equal(after.items.some(item => item.id === 'demo-walk'), false);
    assert.equal(after.items.length, before.items.length - 1);
    assert.deepEqual(after.sessions, before.sessions);
    assert.deepEqual(after.timer, before.timer);
  });

  let snapshotState;
  await test('Priority snapshots download real PNG and safe SVG with filters and custom colors', async () => {
    snapshotState = structuredClone(backup);
    const template = snapshotState.items.find(item => item.kind === 'matter');
    snapshotState.items = [
      { ...template, id: 'snapshot-high', title: 'Plan <A> & "B" 🎵', notes: 'DO NOT EXPORT PRIVATE NOTES', level: 12, scoreX: 30, priority: { x: 75, y: 75 }, color: '#123456', completed: false },
      { ...template, id: 'snapshot-low', title: 'Rest and read 中文', level: 1, scoreX: 60, priority: { x: 25, y: 25 }, color: '#ffffff', completed: false },
      { ...template, id: 'snapshot-unplaced', title: 'Collection only', level: 6, priority: null, color: null, completed: false },
      { ...template, id: 'snapshot-business', title: 'Business outside this filter', kind: 'business', priority: { x: 50, y: 50 }, completed: false },
    ];
    snapshotState.settings = { levelCount: 12, levelDescriptions: Array.from({ length: 12 }, (_, i) => `Personal meaning ${i + 1}`) };
    snapshotState.mood = { label: 'My snapshot mood', level: 12 }; snapshotState.timer = null; snapshotState.sessions = [];
    await importWorkspace(snapshotState);
    await page.locator('[data-filter="matter"]').click();
    const before = await readState();
    await page.getByTestId('priority-snapshot').click();
    let event = page.waitForEvent('download');
    await page.locator('#snapshot-svg').click();
    let download = await event;
    assert.match(download.suggestedFilename(), /^cadence-priority-map-.*\.svg$/);
    const svg = await readFile(await download.path(), 'utf8');
    const data = await inspectSVG(svg);
    assert.equal(data.parseError, null); assert.equal(data.hasForeignObject, false);
    assert.equal(data.view, 'priority');
    assert.deepEqual(data.items.sort(), ['snapshot-high', 'snapshot-low']);
    assert.match(data.text, /Plan <A> & "B" 🎵/);
    assert.doesNotMatch(svg, /DO NOT EXPORT PRIVATE NOTES/);
    assert.match(svg, /fill="#123456"/);
    await download.saveAs(path.join(output, 'priority-snapshot.svg'));
    event = page.waitForEvent('download');
    await page.locator('#snapshot-png').click();
    download = await event;
    assert.match(download.suggestedFilename(), /^cadence-priority-map-.*\.png$/);
    await inspectPNG(await readFile(await download.path()));
    await download.saveAs(path.join(output, 'priority-snapshot.png'));
    assert.deepEqual(await readState(), before, 'Image export must not mutate saved data');
    await page.locator('#modal [data-close]').first().click();
  });

  await test('Composition exports every level beyond the scroll area and supports mood filtering', async () => {
    await nav('strings');
    await page.locator('.score-scroll').evaluate(node => { node.scrollTop = node.scrollHeight; });
    await page.getByTestId('strings-snapshot').click();
    let event = page.waitForEvent('download');
    await page.locator('#snapshot-svg').click();
    let download = await event;
    const svg = await readFile(await download.path(), 'utf8');
    const data = await inspectSVG(svg);
    assert.equal(data.parseError, null); assert.equal(data.view, 'strings');
    assert.deepEqual(data.levels, Array.from({ length: 12 }, (_, i) => 12 - i));
    assert.deepEqual(data.items.sort(), ['snapshot-high', 'snapshot-low', 'snapshot-unplaced']);
    assert.match(data.text, /Personal meaning 12/); assert.match(data.text, /Personal meaning 1/);
    await download.saveAs(path.join(output, 'composition-snapshot.svg'));
    event = page.waitForEvent('download');
    await page.locator('#snapshot-png').click();
    download = await event;
    const size = await inspectPNG(await readFile(await download.path()));
    assert.ok(size.height > 2000, 'All twelve levels appear in the PNG');
    await download.saveAs(path.join(output, 'composition-snapshot.png'));
    await page.locator('#modal [data-close]').first().click();
    await page.locator('#match-only').check();
    await page.getByTestId('strings-snapshot').click();
    event = page.waitForEvent('download');
    await page.locator('#snapshot-svg').click();
    download = await event;
    const filtered = await inspectSVG(await readFile(await download.path(), 'utf8'));
    assert.deepEqual(filtered.items, ['snapshot-high']);
    assert.equal(filtered.levels.length, 12);
    await page.locator('#modal [data-close]').first().click();
    await page.locator('#match-only').uncheck();
  });

  await test('Map removal and snapshot controls remain usable on mobile', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await nav('priority');
    await page.locator('[data-unplace="snapshot-low"]').click();
    assert.equal((await readState()).items.find(item => item.id === 'snapshot-low').priority, null);
    await page.locator('#toast [data-toast-action]').click();
    assert.deepEqual((await readState()).items.find(item => item.id === 'snapshot-low').priority, { x: 25, y: 25 });
    await page.getByTestId('priority-snapshot').click();
    const dialog = await page.locator('#modal').boundingBox();
    assert.ok(dialog.x >= 0 && dialog.x + dialog.width <= 390);
    const event = page.waitForEvent('download');
    await page.locator('#snapshot-png').click();
    const download = await event;
    await inspectPNG(await readFile(await download.path()));
    await page.locator('#modal [data-close]').first().click();
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(width <= 391, 'New controls must not cause mobile horizontal overflow');
    await page.screenshot({ path: path.join(output, 'map-removal-mobile.png'), fullPage: true });
  });

  assert.deepEqual(errors, [], 'Browser should not emit uncaught JavaScript errors');
  console.log(JSON.stringify({ passed: reports.length, screenshots: output, consoleErrors: errors.length }, null, 2));
} catch (error) {
  await page.screenshot({ path: path.join(output, 'failure.png'), fullPage: true }).catch(() => {});
  console.error(error);
  console.error('Browser errors:', errors);
  process.exitCode = 1;
} finally {
  await context.close();
  await browser.close();
}
