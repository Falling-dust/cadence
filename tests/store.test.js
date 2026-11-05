import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState, validateState } from '../dist/store.js';

let uniqueImport = 0;
async function freshStore(value = null, overrides = {}) {
  const records = new Map(value === null ? [] : [['cadence.v1', value]]);
  let writes = 0;
  globalThis.localStorage = {
    getItem: key => records.get(key) ?? null,
    setItem: (key, val) => { writes += 1; records.set(key, val); },
    ...overrides,
  };
  const store = await import(`../dist/store.js?test=${++uniqueImport}`);
  return { store, records, get writes() { return writes; } };
}

test('demo items and empty workspace satisfy the same schema', () => {
  const demo = validateState(createInitialState());
  assert.equal(demo.items.length, 7);
  assert.equal(demo.items.filter(item => item.kind === 'matter').length, 3);
  assert.equal(validateState(createInitialState({ demo: false })).items.length, 0);
  assert.equal(demo.items.find(item => item.id === 'demo-proposal').priority.x, 78);
});

test('shared Matter edits persist once and remain the same record in both views', async () => {
  const { store, records } = await freshStore();
  let notifications = 0;
  const unsubscribe = store.subscribe(() => { notifications += 1; });
  store.update(draft => {
    const matter = draft.items.find(item => item.id === 'demo-reading');
    matter.title = 'Read a science chapter';
    matter.level = 4;
    matter.priority = { x: 33, y: 66 };
  });
  const priorityView = store.getState().items.filter(item => item.priority);
  const frequencyView = store.getState().items.filter(item => item.kind === 'matter');
  assert.strictEqual(priorityView.find(item => item.id === 'demo-reading'), frequencyView.find(item => item.id === 'demo-reading'));
  assert.equal(frequencyView.find(item => item.id === 'demo-reading').level, 4);
  assert.equal(JSON.parse(records.get('cadence.v1')).items.find(item => item.id === 'demo-reading').title, 'Read a science chapter');
  assert.equal(notifications, 1);
  unsubscribe();
  store.update(draft => { draft.mood.label = 'Thoughtful'; });
  assert.equal(notifications, 1);
});

test('lowering a custom scale preserves activities and descriptions', async () => {
  const { store } = await freshStore();
  store.update(draft => { draft.settings.levelDescriptions[3] = 'My personal fourth category'; });
  store.update(draft => { draft.settings.levelCount = 2; });
  assert.equal(store.getState().items.length, 7);
  assert.ok(store.getState().items.every(item => item.level <= 2));
  assert.equal(store.getState().mood.level, 2);
  store.update(draft => { draft.settings.levelCount = 8; });
  assert.equal(store.getState().settings.levelDescriptions.length, 8);
  assert.equal(store.getState().settings.levelDescriptions[3], 'My personal fourth category');
});

test('bad imports and failed edits are transactional', async () => {
  const { store, records } = await freshStore();
  store.update(draft => { draft.mood.label = 'Calm'; });
  const before = store.exportData();
  const saved = records.get('cadence.v1');
  assert.throws(() => store.importData('{broken'), /valid JSON/);
  const duplicate = JSON.parse(before);
  duplicate.items.push({ ...duplicate.items[0] });
  assert.throws(() => store.importData(JSON.stringify(duplicate)), /Duplicate item/);
  assert.throws(() => store.update(draft => { draft.items[0].priority.x = Infinity; }), /Urgency/);
  assert.equal(store.exportData(), before);
  assert.equal(records.get('cadence.v1'), saved);
  assert.throws(() => { store.getState().mood.label = 'Mutation outside update'; }, TypeError);
});

test('rejects malformed version, types, bounds, timestamps and session durations', () => {
  const cases = [
    [state => { state.version = 2; }, /version/],
    [state => { state.settings.levelCount = 13; }, /frequency levels/],
    [state => { state.mood.level = '3'; }, /Current frequency/],
    [state => { state.items[0].completed = 'false'; }, /Completion status/],
    [state => { state.items[0].title = 'x'.repeat(181); }, /Item title/],
    [state => { state.items[0].createdAt = 'yesterday'; }, /ISO date/],
    [state => { state.items[0].level = 0; }, /Item frequency/],
    [state => { state.items[0].scoreX = -1; }, /Score position/],
    [state => { state.timer = { itemId: null, title: 'Focus', startedAt: -1 }; }, /Timer start/],
    [state => { state.sessions = [{ id: 's', itemId: null, title: 'Focus', startedAt: 200, endedAt: 100, durationMs: 0 }]; }, /before it starts/],
    [state => { state.sessions = [{ id: 's', itemId: null, title: 'Focus', startedAt: 100, endedAt: 200, durationMs: 300 }]; }, /duration/],
  ];
  for (const [mutate, pattern] of cases) {
    const state = createInitialState();
    mutate(state);
    assert.throws(() => validateState(state), pattern);
  }
});

test('timer survives reload, and session history survives deleting its activity', async () => {
  const { store, records } = await freshStore();
  const startedAt = Date.now() - 60_000;
  store.update(draft => { draft.timer = { itemId: 'demo-reading', title: 'Read a chapter', startedAt }; });
  const reloaded = (await freshStore(records.get('cadence.v1'))).store;
  assert.equal(reloaded.getState().timer.startedAt, startedAt);
  reloaded.update(draft => {
    const endedAt = Date.now();
    draft.sessions.push({ id: 'session-1', ...draft.timer, endedAt, durationMs: endedAt - draft.timer.startedAt });
    draft.timer = null;
    draft.items = draft.items.filter(item => item.id !== 'demo-reading');
  });
  assert.equal(reloaded.getState().sessions[0].title, 'Read a chapter');
  assert.equal(reloaded.getState().timer, null);
  assert.equal(validateState(JSON.parse(reloaded.exportData())).sessions.length, 1);
});

test('corrupt storage is preserved on load; save denial remains exportable', async () => {
  const corrupt = await freshStore('{do not overwrite this');
  assert.equal(corrupt.writes, 0);
  assert.equal(corrupt.records.get('cadence.v1'), '{do not overwrite this');
  assert.equal(corrupt.store.getStorageStatus().ok, false);
  assert.equal(corrupt.store.getState().items.length, 7);

  const denied = await freshStore(null, { setItem() { throw new Error('Quota exceeded'); } });
  denied.store.update(draft => { draft.mood.label = 'Reflective'; });
  assert.equal(denied.store.getStorageStatus().ok, false);
  assert.match(denied.store.getStorageStatus().message, /Export a backup/);
  assert.equal(JSON.parse(denied.store.exportData()).mood.label, 'Reflective');
});

test('valid backup round-trips and removes unrecognized fields', async () => {
  const { store } = await freshStore();
  const input = createInitialState({ demo: false });
  input.mood.label = 'My own mood';
  input.unrecognized = '<script>bad()</script>';
  store.importData(JSON.stringify(input));
  assert.equal(store.getState().items.length, 0);
  assert.equal(store.getState().mood.label, 'My own mood');
  assert.equal('unrecognized' in store.getState(), false);
  assert.deepEqual(JSON.parse(store.exportData()), validateState(input));
});

test('older version-1 workspaces load and import with default colors without losing data', async () => {
  const legacy = createInitialState();
  for (const item of legacy.items) delete item.color;
  legacy.items[0].notes = 'Keep my existing notes and coordinates';
  legacy.mood.label = 'My saved mood';
  const original = JSON.stringify(legacy);
  const loaded = await freshStore(original);
  assert.equal(loaded.store.getStorageStatus().ok, true);
  assert.equal(loaded.writes, 0);
  assert.equal(loaded.records.get('cadence.v1'), original);
  assert.ok(loaded.store.getState().items.every(item => item.color === null));
  const withoutColors = JSON.parse(loaded.store.exportData());
  for (const item of withoutColors.items) delete item.color;
  assert.deepEqual(withoutColors, legacy);

  loaded.store.resetData({ demo: false });
  loaded.store.importData(original);
  assert.equal(loaded.store.getState().version, 1);
  assert.equal(loaded.store.getState().items[0].notes, legacy.items[0].notes);
  assert.deepEqual(loaded.store.getState().items[0].priority, legacy.items[0].priority);
  assert.ok(loaded.store.getState().items.every(item => item.color === null));
});

test('custom colors normalize and survive shared edits, level changes, reloads and backups', async () => {
  const { store, records } = await freshStore();
  store.update(draft => {
    draft.items.find(item => item.id === 'demo-reading').color = '#A1B2C3';
    draft.items.find(item => item.id === 'demo-reading').priority = { x: 25, y: 75 };
  });
  store.update(draft => {
    draft.items.find(item => item.id === 'demo-reading').title = 'Read something new';
    draft.settings.levelCount = 1;
    draft.mood.label = 'A new mood';
  });
  const matter = store.getState().items.find(item => item.id === 'demo-reading');
  assert.equal(matter.color, '#a1b2c3');
  assert.equal(matter.level, 1);
  assert.strictEqual(store.getState().items.filter(item => item.priority).find(item => item.id === matter.id), matter);
  assert.strictEqual(store.getState().items.filter(item => item.kind === 'matter').find(item => item.id === matter.id), matter);
  const backup = store.exportData();
  const reloaded = (await freshStore(records.get('cadence.v1'))).store;
  assert.equal(reloaded.getState().items.find(item => item.id === matter.id).color, '#a1b2c3');
  reloaded.resetData({ demo: false });
  reloaded.importData(backup);
  assert.equal(reloaded.exportData(), backup);
  reloaded.update(draft => { draft.items.find(item => item.id === matter.id).color = null; });
  assert.equal(reloaded.getState().items.find(item => item.id === matter.id).color, null);
});

test('invalid colors cannot alter current items or replace saved backups', async () => {
  const { store, records } = await freshStore();
  store.update(draft => { draft.items[0].color = '#123456'; });
  const before = store.exportData();
  const saved = records.get('cadence.v1');
  const invalid = ['red', '#123', '#12345678', '#gggggg', ' #123456', '#123456 ', '', 'url(https://example.com)', '#123456; color:red', 123456, false, {}, ['#123456']];
  for (const color of invalid) {
    assert.throws(() => store.update(draft => { draft.items[0].color = color; }), /Item color/);
    const input = JSON.parse(before);
    input.items[0].color = color;
    assert.throws(() => store.importData(JSON.stringify(input)), /Item color/);
    assert.equal(store.exportData(), before);
    assert.equal(records.get('cadence.v1'), saved);
  }
});
