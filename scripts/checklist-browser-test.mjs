// Run alongside npm start. Uses the same optional Playwright settings as the other smoke suites.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createInitialState } from '../dist/store.js';

const bundled = 'C:/Users/dell/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
const modulePath = process.env.PLAYWRIGHT_MODULE || (existsSync(bundled) ? bundled : 'playwright');
const { chromium } = await import(path.isAbsolute(modulePath) ? pathToFileURL(modulePath).href : modulePath);
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await chromium.launch({ executablePath: process.env.BROWSER_EXECUTABLE || (existsSync(edge) ? edge : undefined) });
const context = await browser.newContext({ timezoneId: 'America/Los_Angeles', viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await context.newPage();
const base = process.env.BASE_URL || 'http://127.0.0.1:4175';
const output = fileURLToPath(new URL('../artifacts/', import.meta.url));
const errors = []; page.on('pageerror', e => errors.push(e.message));
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('cadence.v1')));
const group = kind => page.locator(`[data-checklist-group="${kind}"]`);
const fold = kind => page.locator(`[data-fold-group="${kind}"]`);
const box = title => page.getByRole('checkbox', { name: title, exact: true });
const toggle = title => page.getByText(title, { exact: true }).click();
const editor = page.locator('#activity-form');
const input = editor.locator('[name=title]');
const submit = () => editor.locator('[type=submit]').click();
const add = async (kind, title) => { await group(kind).locator('[data-activity-add]').click(); await input.fill(title); await submit(); };
const importFile = async data => {
  await page.locator('.avatar').click();
  await page.locator('#backup-file').setInputFiles({ name: 'cadence.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
  await page.locator('#confirm-action').click();
};
let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log(`PASS ${name}`); };
const daily = 'Read ten pages 阅读', once = 'Book the piano lesson', quoted = 'Practice <C & G> 🎵';
const legacy = createInitialState(); delete legacy.checklist;
try {
  await mkdir(output, { recursive: true });
  await page.clock.install({ time: new Date('2026-11-19T07:30:00Z') }); // Nov 18, 23:30 in Los Angeles
  await page.addInitScript(value => { if (!localStorage.getItem('cadence.v1')) localStorage.setItem('cadence.v1', JSON.stringify(value)); }, legacy);
  await page.goto(`${base}/#checklist`);
  await test('Old workspaces open the new tab with empty groups without rewriting saved data', async () => {
    assert.equal(await page.getByTestId('nav-checklist').getAttribute('aria-current'), 'page');
    assert.equal(await page.locator('.main-nav button').count(), 5);
    assert.equal(await page.locator('.checklist-empty').count(), 2);
    assert.deepEqual(await state(), legacy);
  });
  await test('Create both kinds, reject a blank title, and mark or reopen with a click or Space', async () => {
    await page.getByRole('button', { name: 'New activity', exact: true }).click();
    await input.fill('   '); await submit();
    assert.equal(await editor.isVisible(), true);
    await input.fill(daily); await submit(); await add('once', once);
    await toggle(daily); await toggle(once);
    assert.equal(await group('daily').locator('.group-count').textContent(), '1 of 1 done');
    assert.equal((await state()).checklist.activities[0].completedOn, '2026-11-18');
    await box(once).focus(); await page.keyboard.press('Space');
    assert.equal(await box(once).isChecked(), false);
    assert.ok(await box(once).evaluate(el => el === document.activeElement));
    await page.keyboard.press('Space'); assert.ok(await box(once).isChecked());
    assert.deepEqual((await state()).items, legacy.items);
  });
  await test('Local midnight resets Daily in an open tab without disturbing One-time or an unsaved draft', async () => {
    await page.getByRole('button', { name: 'New activity', exact: true }).click(); await input.fill(quoted);
    const before = await state();
    await page.clock.fastForward('00:31:00');
    assert.equal(await group('daily').locator('input[type=checkbox]').isChecked(), false);
    assert.equal(await group('once').locator('input[type=checkbox]').isChecked(), true);
    assert.equal(await group('daily').locator('.group-count').textContent(), '0 of 1 done');
    assert.match(await page.locator('.today-label').textContent(), /19/);
    assert.equal(await input.inputValue(), quoted); assert.deepEqual(await state(), before);
    await submit(); assert.equal(await box(quoted).count(), 1);
    await toggle(daily); assert.equal((await state()).checklist.activities[0].completedOn, '2026-11-19');
    // A suspended tab can miss its deadline. A resume event must update it immediately.
    await page.clock.setSystemTime(new Date('2026-11-21T08:01:00Z'));
    await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
    assert.equal(await box(daily).isChecked(), false); assert.ok(await box(once).isChecked());
  });
  await test('Groups fold independently with the keyboard and keep their state through navigation and reload', async () => {
    await fold('daily').focus(); await page.keyboard.press('Enter');
    assert.equal(await fold('daily').getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('#activities-daily').isVisible(), false);
    assert.equal(await fold('once').getAttribute('aria-expanded'), 'true');
    assert.ok(await fold('daily').evaluate(el => el === document.activeElement));
    await page.getByTestId('nav-strings').click(); await page.getByTestId('nav-checklist').click(); await page.reload();
    assert.equal(await fold('daily').getAttribute('aria-expanded'), 'false');
    assert.ok(await box(once).isChecked());
  });
  await test('Renaming and moving preserves the displayed completion state, and deletion requires confirmation', async () => {
    await page.getByRole('button', { name: `Edit ${once}`, exact: true }).click();
    const renamed = 'Confirm the lesson'; await input.fill(renamed); await editor.locator('[value=daily]').check(); await submit();
    assert.equal(await fold('daily').getAttribute('aria-expanded'), 'true'); assert.ok(await box(renamed).isChecked());
    await page.getByRole('button', { name: `Edit ${daily}`, exact: true }).click(); await editor.locator('[value=once]').check(); await submit();
    assert.equal(await group('once').getByRole('checkbox', { name: daily }).isChecked(), false);
    const edit = page.getByRole('button', { name: `Edit ${renamed}` });
    await edit.click(); await page.locator('[data-delete-activity]').click(); await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.ok(await box(renamed).isChecked());
    await edit.click(); await page.locator('[data-delete-activity]').click(); await page.locator('#confirm-action').click();
    assert.equal(await box(renamed).count(), 0); assert.deepEqual((await state()).items, legacy.items);
  });
  await test('JSON export and replacement restore checklist progress, personal titles and folds', async () => {
    await toggle(quoted); await fold('once').click();
    const before = await state(); await page.locator('.avatar').click();
    const event = page.waitForEvent('download'); await page.locator('#export-data').click();
    const backup = JSON.parse(await readFile(await (await event).path(), 'utf8'));
    assert.deepEqual(backup, before); await page.locator('#modal [data-close]').first().click();
    await importFile(legacy); assert.equal(await page.locator('.checklist-empty').count(), 2);
    await importFile(backup); assert.ok(await box(quoted).isChecked());
    assert.equal(await fold('once').getAttribute('aria-expanded'), 'false'); assert.deepEqual(await state(), before);
  });
  await test('Both languages and all five destinations fit narrow screens; personal text remains unchanged', async () => {
    await fold('once').click(); await add('daily', 'Take a lunchtime walk'); await add('once', 'Send the invitation');
    await page.clock.fastForward(4000); // Let the add confirmation dismiss before capturing the list.
    await page.screenshot({ path: path.join(output, 'checklist-desktop.png'), fullPage: true });
    const before = await state();
    for (const language of ['zh-CN', 'en']) {
      await page.locator(`[data-language="${language}"]`).click();
      const expected = language === 'en' ? 'Checklist' : '行动清单';
      assert.equal(await page.getByTestId('nav-checklist').textContent(), expected);
      for (const width of [320, 375, 600, 768, 1051, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${language}/${width}: no overflow`);
        const tabs = await page.locator('.nav-item').evaluateAll(nodes => nodes.map(n => { const r = n.getBoundingClientRect(); return { x: r.left, right: r.right, w: r.width }; }));
        assert.ok(tabs.every(r => r.x >= 0 && r.right <= width + 1 && r.w >= 44));
      }
      await page.setViewportSize({ width: 320, height: 844 });
      if (language === 'zh-CN') {
        await page.screenshot({ path: path.join(output, 'checklist-zh-mobile.png'), fullPage: true });
        await group('once').getByRole('button', { name: '添加一次性活动' }).click();
        assert.ok(await editor.getByRole('radio', { name: '一次性活动' }).isChecked());
        assert.ok(await editor.getByRole('button', { name: '添加活动' }).isVisible()); await page.keyboard.press('Escape');
      }
      assert.equal(await box(quoted).isChecked(), true); assert.deepEqual(await state(), before);
    }
  });
  assert.deepEqual(errors, []); console.log(JSON.stringify({ passed, consoleErrors: errors.length }, null, 2));
} catch (error) {
  await page.screenshot({ path: path.join(output, 'checklist-failure.png'), fullPage: true }).catch(() => {});
  console.error(error); console.error(errors); process.exitCode = 1;
} finally { await browser.close(); }
