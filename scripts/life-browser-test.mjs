// Run alongside npm start. Optional browser/package overrides match the other smoke suites.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createInitialState } from '../dist/store.js';

const bundled = 'C:/Users/dell/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
const pkg = process.env.PLAYWRIGHT_MODULE || (existsSync(bundled) ? bundled : 'playwright');
const { chromium } = await import(path.isAbsolute(pkg) ? pathToFileURL(pkg).href : pkg);
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await chromium.launch({ executablePath: process.env.BROWSER_EXECUTABLE || (existsSync(edge) ? edge : undefined) });
const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, timezoneId: 'America/Los_Angeles' });
const page = await context.newPage();
const base = process.env.BASE_URL || 'http://127.0.0.1:4175';
const errors = [];
page.on('pageerror', error => errors.push(error.message));

const legacy = createInitialState();
delete legacy.life;
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('cadence.v1')));
const form = page.locator('#life-form');
const mode = name => form.locator('[name=lifeMode][value="' + name + '"]');
const age = form.locator('[name=age]');
const birthParts = ['birthYear', 'birthMonth', 'birthDay'].map(name => form.locator('[name=' + name + ']'));
const lifespan = form.locator('[name=lifespan]');
const yearCell = n => page.locator('button[data-life-year="' + n + '"]');
const memoryForm = page.locator('#life-memory-form');
const memory = memoryForm.locator('[name=memory]');
async function fillBirthday(year, month, day) {
  for (const [i, value] of [year, month, day].entries()) await birthParts[i].fill(value);
}
async function birthdayValues() {
  return Promise.all(birthParts.map(input => input.inputValue().then(Number)));
}
const save = () => page.locator('#life-form [type=submit]').click();
const view = name => page.locator('[data-life-view="' + name + '"]').click();
let passed = 0;
async function test(name, run) {
  await run();
  passed++;
  console.log('PASS ' + name);
}

async function cells(elapsed, current, future) {
  const statuses = await page.locator('.life-grid .life-cell').evaluateAll(nodes => nodes.map(n => n.dataset.status));
  assert.deepEqual(statuses, [
    ...Array(elapsed).fill('elapsed'),
    ...Array(current).fill('current'),
    ...Array(future).fill('future'),
  ], 'Every time unit has exactly one cell in chronological order');
}

async function paperFits() {
  const rect = await page.locator('.life-paper').boundingBox();
  assert.ok(rect && rect.width > 200 && Math.abs(rect.width / rect.height - 210 / 297) < 0.025,
    'The visible sheet should have portrait A4 proportions');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'No horizontal page overflow');
}

try {
  await page.clock.install({ time: new Date('2024-03-01T07:58:00Z') }); // February 29, 23:58 local time.
  await page.addInitScript(data => {
    if (!localStorage.getItem('cadence.v1')) localStorage.setItem('cadence.v1', JSON.stringify(data));
  }, legacy);
  await page.goto(base + '/#life');
  await test('An existing workspace opens a blank lifetime grid and a leap-year day grid before setup', async () => {
    assert.equal(await page.getByTestId('nav-life').getAttribute('aria-current'), 'page');
    assert.ok(await mode('age').isChecked());
    assert.equal(await age.inputValue(), '');
    assert.equal(await lifespan.inputValue(), '80');
    await cells(0, 0, 80);
    await paperFits();
    const reference = page.locator('a[href="https://www.ssa.gov/oact/tr/2026/lr5a4.html"]');
    await page.locator('.life-reference summary').click();
    assert.ok(await reference.isVisible());
    await page.locator('.life-reference summary').click();
    await view('year');
    await cells(59, 1, 306);
    assert.deepEqual(await state(), legacy, 'Viewing the grids leaves the legacy backup intact');
  });

  await test('Entering a current age and lifespan fills the years without a birthday', async () => {
    await view('lifetime');
    await age.fill('32');
    await lifespan.fill('90');
    await save();
    await cells(32, 1, 57);
    const profile = (await state()).life;
    assert.equal(profile.birthday, null);
    assert.deepEqual(profile.ageAnchor, { age: 32, asOf: '2024-02-29' });
    assert.equal(await page.locator('.life-grid button[data-life-year]').count(), 32);
    assert.equal(await yearCell(33).count(), 0);
    for (const invalid of ['-1', '151', '3.5']) {
      await age.fill(invalid);
      await save();
      assert.deepEqual((await state()).life, profile);
    }
    await page.reload();
    assert.ok(await mode('age').isChecked());
    assert.equal(await age.inputValue(), '32');
    await cells(32, 1, 57);
  });

  await test('A keyboard user can save a multiline memory for a completed year, including after a reload', async () => {
    const activity = 'First mountain hike\n终于登顶 <summer> & back';
    const cell = yearCell(12);
    await yearCell(11).focus();
    await page.keyboard.press('ArrowRight');
    assert.ok(await cell.evaluate(el => el === document.activeElement));
    await page.keyboard.press('Enter');
    assert.ok(await memory.isVisible());
    await memory.fill(activity);
    await memoryForm.locator('[type=submit]').click();
    assert.equal((await state()).life.memories['12'], activity);
    assert.ok(await cell.evaluate(el => el.hasAttribute('data-has-memory')));
    await page.reload();
    await cell.click();
    assert.equal(await memory.inputValue(), activity);
    await memory.fill('temporary edit');
    await page.keyboard.press('Escape');
    assert.equal((await state()).life.memories['12'], activity);
    await lifespan.fill('10');
    await save();
    assert.equal(await cell.count(), 0);
    assert.equal((await state()).life.memories['12'], activity);
    await lifespan.fill('90');
    await save();
    assert.ok(await cell.isVisible());
  });

  await test('A saved memory can be edited or removed in Chinese on a narrow screen', async () => {
    await page.setViewportSize({ width: 320, height: 844 });
    await page.locator('[data-language="zh-CN"]').click();
    const picker = page.locator('.life-year-picker');
    await picker.locator('select').selectOption('12');
    await picker.locator('[type=submit]').click();
    assert.match(await page.locator('dialog[open]').innerText(), /[\u3400-\u9fff]/u);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await memory.fill('徒步回忆\n和家人一起');
    await memoryForm.locator('[type=submit]').click();
    assert.equal((await state()).life.memories['12'], '徒步回忆\n和家人一起');
    await yearCell(12).click();
    await memoryForm.locator('[data-life-remove]').click();
    assert.equal(await memory.inputValue(), '');
    assert.equal((await state()).life.memories['12'], '徒步回忆\n和家人一起');
    await memoryForm.locator('[type=submit]').click();
    assert.equal((await state()).life.memories?.['12'], undefined);
    assert.equal(await yearCell(12).getAttribute('data-has-memory'), null);
    await page.locator('[data-language="en"]').click();
    await page.setViewportSize({ width: 1440, height: 960 });
  });

  await test('An existing birthday profile opens the typed fields and supports corrections without a date wheel', async () => {
    const previous = { ...legacy, life: { birthday: '1998-07-12', lifespan: 80 } };
    await page.evaluate(value => localStorage.setItem('cadence.v1', JSON.stringify(value)), previous);
    await page.reload();
    assert.ok(await mode('birthday').isChecked());
    assert.deepEqual(await birthdayValues(), [1998, 7, 12]);
    assert.equal(await form.locator('input[type=date]').count(), 0);
    assert.deepEqual(await state(), previous);
    await view('lifetime');
    await fillBirthday('2000', '3', '1');
    await lifespan.fill('93');
    await save();
    await cells(23, 1, 69);
    assert.deepEqual(await state(), { ...legacy, life: { birthday: '2000-03-01', lifespan: 93 } });
    const fills = await page.locator('.life-cell').evaluateAll(nodes => {
      const background = status => getComputedStyle(nodes.find(n => n.dataset.status === status)).backgroundColor;
      return [background('elapsed'), background('future')];
    });
    assert.notEqual(fills[0], fills[1], 'Elapsed and future cells are visibly distinct');
    await page.reload();
    assert.deepEqual(await birthdayValues(), [2000, 3, 1]);
    assert.equal(await lifespan.inputValue(), '93');
    await cells(23, 1, 69);
  });

  await test('Future birthdays and invalid lifespans leave the saved grid intact', async () => {
    const before = await state();
    for (const date of [['2024', '3', '1'], ['2023', '2', '29'], ['2000', '4', '31'], ['2000', '', '1']]) {
      await fillBirthday(...date);
      await save();
      assert.deepEqual(await state(), before);
    }
    await fillBirthday('2000', '3', '1');
    for (const invalid of ['0', '151', '1.5']) {
      await lifespan.fill(invalid);
      await save();
      assert.deepEqual(await state(), before);
    }
    await lifespan.fill('22');
    await save();
    await cells(22, 0, 0);
    await lifespan.fill('93');
    await save();
  });

  await test('Local midnight completes leap day and advances age on the birthday', async () => {
    await view('year');
    await cells(59, 1, 306);
    const before = await state();
    await page.clock.fastForward('00:03:00');
    await cells(60, 1, 305);
    await view('lifetime');
    await cells(24, 1, 68);
    assert.deepEqual(await state(), before, 'Calendar rollover is derived from the clock');
  });

  await test('Both paper views fit a 320-pixel screen in Chinese, and switching language preserves settings', async () => {
    const before = await state();
    await page.setViewportSize({ width: 320, height: 844 });
    await view('year');
    await page.locator('[data-language="zh-CN"]').click();
    assert.match(await page.getByTestId('nav-life').innerText(), /[\u3400-\u9fff]/u);
    assert.match(await page.locator('.life-paper').innerText(), /[\u3400-\u9fff]/u);
    await cells(60, 1, 305);
    await paperFits();
    await view('lifetime');
    await cells(24, 1, 68);
    await paperFits();
    await page.getByTestId('nav-priority').click();
    await page.getByTestId('nav-life').click();
    await page.locator('[data-language="en"]').click();
    assert.deepEqual(await birthdayValues(), [2000, 3, 1]);
    assert.equal(await lifespan.inputValue(), '93');
    assert.deepEqual(await state(), before);
  });

  await test('Age-only mode advances annually and saving another setting keeps the original anniversary', async () => {
    await mode('age').check();
    await age.fill('40');
    await save();
    await cells(40, 1, 52);
    const originalAnchor = (await state()).life.ageAnchor;
    assert.deepEqual(originalAnchor, { age: 40, asOf: '2024-03-01' });
    assert.equal((await state()).life.birthday, '2000-03-01');

    await page.clock.setSystemTime(new Date('2024-10-01T12:00:00Z'));
    await page.reload();
    await lifespan.fill('94');
    await save();
    assert.deepEqual((await state()).life.ageAnchor, originalAnchor);
    await page.clock.setSystemTime(new Date('2025-03-01T20:00:00Z'));
    await page.reload();
    await cells(41, 1, 52);
    assert.equal(await age.inputValue(), '41');
    await yearCell(41).click();
    await memory.fill('Private anniversary journal');
    await memoryForm.locator('[type=submit]').click();
    assert.equal((await state()).life.memories['41'], 'Private anniversary journal');
    await mode('birthday').check();
    assert.deepEqual(await birthdayValues(), [2000, 3, 1]);
    await save();
    await cells(25, 1, 68);
    assert.equal(await yearCell(41).count(), 0);
    assert.equal((await state()).life.memories['41'], 'Private anniversary journal');
  });

  await test('The print control produces a single A4 sheet for the active view', async () => {
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.evaluate(() => { window.print = () => { window.lifePrintRequested = true; }; });
    await page.locator('[data-life-print]').click();
    assert.equal(await page.evaluate(() => window.lifePrintRequested), true);
    for (const mode of ['lifetime', 'year']) {
      await view(mode);
      await page.emulateMedia({ media: 'print' });
      assert.ok(await page.locator('.life-paper').isVisible());
      assert.equal(await form.isVisible(), false);
      const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString('latin1');
      assert.equal((pdf.match(/\/Type\s*\/Page\b/g) || []).length, 1, 'Only the selected sheet prints');
      const size = pdf.match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/);
      assert.ok(size && Math.abs(Number(size[1]) - 595.28) < 2 && Math.abs(Number(size[2]) - 841.89) < 2, 'PDF page uses portrait A4 dimensions');
      await page.emulateMedia({ media: 'screen' });
    }
  });
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed, consoleErrors: errors.length }, null, 2));
} finally {
  await browser.close();
}
