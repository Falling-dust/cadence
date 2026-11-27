// Start Cadence first, or point BASE_URL at an existing development server.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createInitialState } from '../dist/store.js';

const bundled = 'C:/Users/dell/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
const pkg = process.env.PLAYWRIGHT_MODULE || (existsSync(bundled) ? bundled : 'playwright');
const { chromium } = await import(path.isAbsolute(pkg) ? pathToFileURL(pkg).href : pkg);
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await chromium.launch({ executablePath: process.env.BROWSER_EXECUTABLE || (existsSync(edge) ? edge : undefined) });
const base = process.env.BASE_URL || 'http://127.0.0.1:4175';
const artifacts = fileURLToPath(new URL('../artifacts/', import.meta.url));
const errors = [];
const id = 'preview-matter', title = 'Tune the piano 练琴 <duet>';
const note = id => '.score-lane .score-card[data-item-id="' + id + '"]:not([data-score-preview])';
const library = '.library-card[data-item-id="' + id + '"]';
const lane = n => '.score-lane[data-level="' + n + '"]';
const preview = '.score-card[data-score-preview]';
const guide = '[data-score-marker]';
const readout = '.score-preview-readout';
let passed = 0;
const failures = [];

async function scenario(name, options, run) {
  const { level = 1, levelCount = 3, scoreX = 14, mobile = false } = options;
  const context = await browser.newContext({
    viewport: mobile ? { width: 375, height: 844 } : { width: 1440, height: 1100 },
    isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce', locale: 'en-US',
  });
  try {
    const state = createInitialState();
    state.settings.levelCount = levelCount;
    state.settings.levelDescriptions = Array.from({ length: levelCount }, (_, i) => ['Quiet', 'Warm-up', 'Stage 演奏'][i] || '');
    state.mood.level = 3;
    const item = (id, title, level, scoreX) => ({ ...state.items[0], id, title, kind: 'matter', level, scoreX });
    state.items = [
      item('before', 'Another part', 3, 58),
      { ...item(id, title, level, scoreX), color: '#496c76', opacity: .65, priority: { x: 72, y: 29 } },
      item('after', 'Listen and follow', 3, 58),
    ];
    await context.addInitScript(({ state, mobile }) => {
      if (!localStorage.getItem('cadence.v1')) localStorage.setItem('cadence.v1', JSON.stringify(state));
      localStorage.setItem('cadence.language', mobile ? 'zh-CN' : 'en');
    }, { state, mobile });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(base + '/#strings', { waitUntil: 'domcontentloaded' });
    await page.locator(lane(3)).waitFor();
    await page.evaluate(async () => {
      await document.fonts.ready;
      const store = await import('./store.js');
      let commits = 0;
      store.subscribe(() => commits++);
      window.scoreTestState = () => ({
        memory: JSON.stringify(store.getState()), disk: localStorage.getItem('cadence.v1'), commits,
      });
    });
    await run(page, context);
    passed++;
    console.log('PASS ' + name);
  } catch (error) {
    failures.push(name);
    console.error('FAIL ' + name, error);
  } finally {
    await context.close();
  }
}

const snapshot = page => page.evaluate(() => window.scoreTestState());
const itemFrom = state => JSON.parse(state.memory).items.find(item => item.id === id);
const fill = node => getComputedStyle(node).backgroundColor;

async function bounds(locator) {
  const rect = await locator.boundingBox();
  assert.ok(rect, 'Expected visible bounds');
  return rect;
}

const center = b => ({ x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) });

function sameBounds(a, b) {
  for (const key of ['x', 'y', 'width', 'height']) {
    assert.ok(Math.abs(a[key] - b[key]) <= 2, key + ' differs between preview and release: ' + JSON.stringify({ a, b }));
  }
}

async function press(page, selector) {
  const element = page.locator(selector);
  await element.scrollIntoViewIfNeeded();
  const { x, y } = center(await bounds(element));
  await page.mouse.move(x, y);
  await page.mouse.down();
}

async function move(page, level, percent) {
  const rect = await bounds(page.locator(lane(level)));
  await page.mouse.move(Math.round(rect.x + rect.width * percent / 100), Math.round(rect.y + Math.min(35, rect.height / 2)));
}

async function live(page, level, percent, chinese = false) {
  // Waiting for dataset changes also covers successive moves inside the same lane.
  await page.waitForFunction(({ preview, level, percent }) => {
    const element = document.querySelector(preview);
    return element && Number(element.dataset.level) === level && Math.abs(Number(element.dataset.x) - percent) <= 1;
  }, { preview, level, percent }, { timeout: 3000 });
  const activeLane = page.locator(lane(level));
  const card = activeLane.locator(preview);
  assert.ok(await card.isVisible());
  assert.ok((await card.innerText()).includes(title));
  const x = await card.evaluate(n => Number(n.dataset.x));
  assert.ok(Number.isInteger(x));
  const label = await page.locator(readout).innerText();
  assert.ok(label.includes((chinese ? '等级 ' : 'Level ') + level), 'Readout shows the destination level: ' + label);
  assert.ok(label.includes((chinese ? '位置 ' : 'Position ') + x + '%'), 'Readout shows the current position: ' + label);
  const marker = await bounds(activeLane.locator(guide));
  const row = await bounds(activeLane);
  assert.ok(Math.abs(marker.x + marker.width / 2 - (row.x + row.width * x / 100)) <= 6, 'Guide must mark the score coordinate');
  return { x, bounds: await bounds(card), color: await card.evaluate(fill) };
}

async function hidden(page) {
  for (const selector of [preview, guide, readout]) {
    await page.locator(selector).waitFor({ state: 'hidden', timeout: 3000 });
  }
}

async function dropped(page) {
  await hidden(page);
  await page.waitForFunction(() => !document.body.classList.contains('dragging'));
}

try {
  await mkdir(artifacts, { recursive: true });
  await scenario('Library drag previews each level, collision order and final appearance, then saves once and supports Undo', {}, async page => {
    const before = await snapshot(page);
    const original = itemFrom(before);
    await press(page, library);
    await move(page, 2, 27);
    await live(page, 2, 27);
    assert.deepEqual(await snapshot(page), before);

    await move(page, 3, 58);
    const held = await live(page, 3, 58);
    const earlier = await bounds(page.locator(note('before')));
    const later = await bounds(page.locator(note('after')));
    assert.ok(earlier.y + earlier.height <= held.bounds.y + 1 && held.bounds.y + held.bounds.height <= later.y + 1, 'Collision order must match collection order');
    assert.deepEqual(await snapshot(page), before, 'Holding must not persist a move or notify subscribers');
    await page.screenshot({ path: path.join(artifacts, 'score-live-desktop.png') });
    await page.mouse.up();
    await dropped(page);

    const saved = await snapshot(page);
    assert.deepEqual(itemFrom(saved), { ...original, level: 3, scoreX: held.x });
    sameBounds(held.bounds, await bounds(page.locator(note(id))));
    sameBounds(earlier, await bounds(page.locator(note('before'))));
    sameBounds(later, await bounds(page.locator(note('after'))));
    assert.equal(await page.locator(note(id)).evaluate(fill), held.color);
    assert.equal(held.color, 'rgba(73, 108, 118, 0.65)');
    assert.equal(saved.commits, before.commits + 1);
    await page.locator('#toast [data-toast-action]').click();
    assert.equal((await snapshot(page)).memory, before.memory);
  });

  await scenario('Releasing outside and pressing Escape preserve both the collection and the score', {}, async page => {
    for (const how of ['outside', 'Escape']) {
      const before = await snapshot(page);
      await press(page, note(id));
      await move(page, 2, 35);
      await live(page, 2, 35);
      await page.mouse.move(4, 4);
      await hidden(page);
      if (how === 'Escape') {
        await move(page, 3, 64);
        await live(page, 3, 64);
        await page.keyboard.press('Escape');
        await hidden(page);
      }
      await page.mouse.up();
      await dropped(page);
      assert.deepEqual(await snapshot(page), before);
      assert.equal(await page.locator('dialog[open]').count(), 0);
    }
  });

  await scenario('A note moved into a stack on its current frequency retains its new position after a reload', { level: 3 }, async page => {
    const before = await snapshot(page);
    await press(page, note(id));
    await move(page, 3, 58);
    const held = await live(page, 3, 58);
    assert.deepEqual(await snapshot(page), before);
    await page.mouse.up();
    await dropped(page);
    sameBounds(held.bounds, await bounds(page.locator(note(id))));
    assert.deepEqual(itemFrom(await snapshot(page)), { ...itemFrom(before), scoreX: held.x });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator(note(id)).waitFor();
    assert.equal(await page.locator(note(id)).evaluate(n => n.closest('.score-lane').dataset.level), '3');
    assert.equal(await page.evaluate(id => JSON.parse(localStorage.getItem('cadence.v1')).items.find(i => i.id === id).scoreX, id), held.x);
  });

  await scenario('Moving from a crowded row to the one below it keeps a stable destination through release', { level: 3, scoreX: 58 }, async page => {
    const before = await snapshot(page);
    await press(page, note(id));
    await move(page, 2, 41);
    const held = await live(page, 2, 41);
    await page.mouse.up();
    await dropped(page);
    assert.deepEqual(itemFrom(await snapshot(page)), { ...itemFrom(before), level: 2, scoreX: held.x });
    sameBounds(held.bounds, await bounds(page.locator(note(id))));
  });

  await scenario('The current-frequency filter allows placing a library note on the visible frequency and undoing it', {}, async page => {
    await page.locator('#match-only').check();
    assert.equal(await page.locator(note(id)).count(), 0);
    const before = await snapshot(page);
    await press(page, library);
    await move(page, 3, 26);
    const held = await live(page, 3, 26);
    await page.mouse.up();
    await dropped(page);
    sameBounds(held.bounds, await bounds(page.locator(note(id))));
    assert.deepEqual(itemFrom(await snapshot(page)), { ...itemFrom(before), level: 3, scoreX: held.x });
    await page.locator('#toast [data-toast-action]').click();
    assert.equal(await page.locator(note(id)).count(), 0);
    assert.equal((await snapshot(page)).memory, before.memory);
  });

  await scenario('Touch shows Chinese coordinates near the edge and restores the note when canceled', { level: 3, mobile: true }, async (page, context) => {
    const client = await context.newCDPSession(page);
    const touch = (type, point) => client.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [{ ...point, id: 1 }] : [] });
    for (const how of ['cancel', 'drop']) {
      const before = await snapshot(page);
      await page.locator(note(id)).scrollIntoViewIfNeeded();
      const anchor = center(await bounds(page.locator(note(id))));
      const row = await bounds(page.locator(lane(3)));
      await touch('touchStart', anchor);
      await touch('touchMove', { x: Math.round(row.x + row.width * .95), y: anchor.y });
      const held = await live(page, 3, 95, true);
      assert.ok(held.bounds.x >= row.x - 1 && held.bounds.x + held.bounds.width <= row.x + row.width + 1, 'The edge note stays on the staff');
      assert.deepEqual(await snapshot(page), before);
      if (how === 'cancel') {
        await touch('touchCancel');
        await dropped(page);
        assert.deepEqual(await snapshot(page), before);
      } else {
        await page.screenshot({ path: path.join(artifacts, 'score-live-zh-mobile.png') });
        await touch('touchEnd');
        await dropped(page);
        sameBounds(held.bounds, await bounds(page.locator(note(id))));
        assert.deepEqual(itemFrom(await snapshot(page)), { ...itemFrom(before), scoreX: held.x });
      }
    }
  });

  await scenario('A stationary drag scrolls a long score and preserves the visible level after release', { levelCount: 12 }, async page => {
    const before = await snapshot(page);
    const scroll = page.locator('.score-scroll');
    await scroll.scrollIntoViewIfNeeded();
    const area = await bounds(scroll);
    const topLane = await bounds(page.locator(lane(12)));
    const pointer = { x: Math.round(topLane.x + topLane.width * .44), y: Math.round(area.y + area.height - 7) };
    await press(page, library);
    await page.mouse.move(pointer.x, pointer.y);
    // As different lanes pass under the stationary pointer, the coordinate readout must follow.
    await page.waitForFunction(({ preview, pointer }) => {
      const underPointer = document.elementFromPoint(pointer.x, pointer.y)?.closest('.score-lane');
      const shown = document.querySelector(preview);
      return shown && underPointer && Number(shown.dataset.level) <= 3 && shown.dataset.level === underPointer.dataset.level;
    }, { preview, pointer }, { timeout: 6000 });
    await page.waitForFunction(() => {
      const scroller = document.querySelector('.score-scroll');
      return scroller.scrollTop > 100 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;
    }, undefined, { timeout: 6000 });
    const level1 = await bounds(page.locator(lane(1)));
    const y = center(level1).y;
    await page.mouse.move(pointer.x, y);
    const held = await live(page, 1, 44);
    const offset = await scroll.evaluate(n => n.scrollTop);
    assert.deepEqual(await snapshot(page), before);
    await page.mouse.up();
    await dropped(page);
    assert.ok(Math.abs(await scroll.evaluate(n => n.scrollTop) - offset) <= 1, 'Dropping must preserve the score scroll position');
    sameBounds(held.bounds, await bounds(page.locator(note(id))));
    assert.deepEqual(itemFrom(await snapshot(page)), { ...itemFrom(before), level: 1, scoreX: held.x });
  });

  console.log(JSON.stringify({ passed, failed: failures.length, consoleErrors: errors.length }, null, 2));
  assert.deepEqual(errors, [], 'No uncaught browser errors');
  assert.deepEqual(failures, [], 'Every interaction should pass');
} finally {
  await browser.close();
}

