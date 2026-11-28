import test from 'node:test';
import assert from 'node:assert/strict';
import { lifeProgress, yearProgress } from '../dist/life-model.js';
import { createInitialState, exportData, getState, importData, resetData, update, validateState } from '../dist/store.js';

test('lifetime cells count completed birthdays and stop at the chosen lifespan', () => {
  const life = { birthday: '2000-08-31', lifespan: 25 };
  for (const [today, age, completed, currentIndex] of [
    ['2000-08-30', null, 0, null],
    ['2000-08-31', 0, 0, 0],
    ['2024-08-30', 23, 23, 23],
    ['2024-08-31', 24, 24, 24],
    ['2025-08-31', 25, 25, null],
    ['2030-01-01', 29, 25, null],
  ]) {
    assert.deepEqual(lifeProgress(life, today), { total: 25, age, completed, currentIndex });
  }
  assert.deepEqual(lifeProgress({ birthday: null, lifespan: 150 }, '2026-01-01'),
    { total: 150, completed: 0, currentIndex: null, age: null });
});

test('February 29 birthdays advance on the last day of February', () => {
  const life = { birthday: '2000-02-29', lifespan: 150 };
  for (const [today, age] of [
    ['2001-02-27', 0], ['2001-02-28', 1], ['2001-03-01', 1],
    ['2004-02-28', 3], ['2004-02-29', 4], ['2100-02-28', 100],
  ]) {
    assert.equal(lifeProgress(life, today).age, age, today);
  }
});

test('year sheets count whole local calendar days and include exactly the days in that year', () => {
  for (const [today, total, completed] of [
    ['2024-01-01', 366, 0], ['2024-02-29', 366, 59], ['2024-03-01', 366, 60],
    ['2024-12-31', 366, 365], ['2025-01-01', 365, 0], ['2025-12-31', 365, 364],
    ['1900-03-01', 365, 59], ['2000-03-01', 366, 60], ['2100-03-01', 365, 59],
  ]) {
    assert.deepEqual(yearProgress(today), { total, completed, currentIndex: completed, year: Number(today.slice(0, 4)) });
  }
});

test('older workspaces gain an empty birthday and editable lifespan; backups and reset preserve the intended settings', () => {
  const legacy = createInitialState();
  delete legacy.life;
  const { life, ...retained } = validateState(legacy);
  assert.deepEqual(retained, legacy);
  assert.deepEqual(life, { birthday: null, lifespan: 80 });
  importData(JSON.stringify(legacy));
  update(s => { s.life = { birthday: '1968-02-29', lifespan: 96 }; });
  const backup = exportData();
  assert.deepEqual(JSON.parse(backup).life, { birthday: '1968-02-29', lifespan: 96 });
  resetData({ demo: false });
  assert.equal(getState().items.length, 0);
  assert.deepEqual(getState().life, life);
  importData(backup);
  assert.equal(exportData(), backup);
});

test('invalid life settings are atomic; a backup can cross the date line without blocking edits to other modules', () => {
  resetData();
  const before = exportData();
  for (const invalid of [
    null, [], {}, { birthday: '2023-02-29', lifespan: 80 }, { birthday: '0000-01-01', lifespan: 80 },
    { birthday: '2024-04-31', lifespan: 80 }, { birthday: '2001-01-01T12:00:00Z', lifespan: 80 },
    ...[0, 151, 80.5, '80', null].map(lifespan => ({ birthday: null, lifespan })),
  ]) {
    const input = JSON.parse(before);
    input.life = invalid;
    assert.throws(() => importData(JSON.stringify(input)));
    assert.throws(() => update(s => { s.life = invalid; }));
    assert.equal(exportData(), before);
  }
  // A newly entered future birthday is rejected. Existing data stays
  // available across time zones or when the receiving device's clock is behind.
  const future = { birthday: '9999-12-31', lifespan: 1 };
  assert.throws(() => update(s => { s.life = future; }));
  importData(JSON.stringify({ ...JSON.parse(before), life: future }));
  update(s => { s.mood.label = 'Calm'; });
  assert.deepEqual(getState().life, future);
  update(s => { s.life = { birthday: null, lifespan: 150 }; });
  assert.deepEqual(getState().life, { birthday: null, lifespan: 150 });
});
