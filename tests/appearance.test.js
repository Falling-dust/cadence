import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState, validateState } from '../dist/store.js';
import { buildSnapshot } from '../dist/snapshots.js';

let storeInstance = 0;
async function freshStore(value = null) {
  const values = new Map(value === null ? [] : [['cadence.v1', value]]);
  let writes = 0;
  globalThis.localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, entry) => { writes++; values.set(key, entry); },
  };
  const store = await import(`../dist/store.js?appearance=${++storeInstance}`);
  return { store, values, get writes() { return writes; } };
}

test('legacy backups acquire appearance defaults without rewriting stored data on load', async () => {
  const legacy = createInitialState();
  delete legacy.settings.savedColors;
  for (const item of legacy.items) { delete item.opacity; delete item.mapScale; }
  legacy.items[0].notes = 'My original notes 原文';
  const saved = JSON.stringify(legacy);
  const loaded = await freshStore(saved);
  assert.equal(loaded.writes, 0);
  assert.equal(loaded.values.get('cadence.v1'), saved);
  const normalized = JSON.parse(loaded.store.exportData());
  assert.deepEqual(normalized.settings.savedColors, []);
  assert.ok(normalized.items.every(item => item.opacity === 1 && item.mapScale === 1));
  delete normalized.settings.savedColors;
  for (const item of normalized.items) { delete item.opacity; delete item.mapScale; }
  assert.deepEqual(normalized, legacy);
  loaded.store.resetData({ demo: false });
  loaded.store.importData(saved);
  assert.equal(loaded.store.getState().items[0].notes, legacy.items[0].notes);
  assert.equal(loaded.store.getState().items[0].opacity, 1);
});

test('card appearance and named colors round-trip, while deleting a saved color leaves cards intact', async () => {
  const { store, values } = await freshStore();
  store.update(state => {
    state.settings.savedColors = [{ id: 'palette-1', name: '深蓝 <my blue>', color: '#123ABC' }];
    Object.assign(state.items[0], { color: '#123ABC', opacity: 0.35, mapScale: 1.5 });
    Object.assign(state.items[1], { opacity: 0, mapScale: 0.75 });
  });
  assert.equal(store.getState().settings.savedColors[0].color, '#123abc');
  const backup = store.exportData();
  const reloaded = (await freshStore(values.get('cadence.v1'))).store;
  assert.equal(reloaded.exportData(), backup);
  reloaded.resetData({ demo: false });
  reloaded.importData(backup);
  assert.equal(reloaded.exportData(), backup);
  const cards = reloaded.getState().items;
  reloaded.update(state => { state.settings.savedColors = []; });
  assert.deepEqual(reloaded.getState().items, cards);
  assert.equal(reloaded.getState().items[0].color, '#123abc');
});

test('invalid appearance or palettes cannot partially change the current workspace', async () => {
  const { store, values } = await freshStore();
  store.update(state => { state.settings.savedColors.push({ id: 'one', name: 'Night', color: '#123456' }); });
  const before = store.exportData(), persisted = values.get('cadence.v1');
  const changes = [
    state => { state.items[0].opacity = -0.01; },
    state => { state.items[0].opacity = 1.01; },
    state => { state.items[0].opacity = '0.5'; },
    state => { state.items[0].opacity = null; },
    state => { state.items[0].mapScale = 0.74; },
    state => { state.items[0].mapScale = 1.51; },
    state => { state.items[0].mapScale = false; },
    state => { state.settings.savedColors = null; },
    state => { state.settings.savedColors[0].color = null; },
    state => { state.settings.savedColors[0].color = '#123; color:red'; },
    state => { state.settings.savedColors[0].name = ' '; },
    state => { state.settings.savedColors[0].name = 'x'.repeat(41); },
    state => { state.settings.savedColors[0].id = ''; },
    state => { state.settings.savedColors.push({ id: 'one', name: 'Other', color: '#ffffff' }); },
    state => { state.settings.savedColors.push({ id: 'two', name: 'Same hex', color: '#123456' }); },
    state => { state.settings.savedColors = Array.from({ length: 33 }, (_, i) => ({ id: String(i), name: `Color ${i}`, color: '#' + i.toString(16).padStart(6, '0') })); },
  ];
  for (const change of changes) {
    assert.throws(() => store.update(change));
    const invalid = JSON.parse(before); change(invalid);
    assert.throws(() => store.importData(JSON.stringify(invalid)));
    assert.equal(store.exportData(), before);
    assert.equal(values.get('cadence.v1'), persisted);
  }
  for (const invalid of [NaN, Infinity, -Infinity]) {
    assert.throws(() => store.update(state => { state.items[0].opacity = invalid; }));
    assert.throws(() => store.update(state => { state.items[0].mapScale = invalid; }));
  }
});

test('palette and appearance boundary values are accepted and normalized', () => {
  const state = createInitialState();
  state.settings.savedColors = Array.from({ length: 32 }, (_, i) => ({ id: String(i), name: `Color ${i}`, color: '#' + i.toString(16).padStart(6, '0') }));
  for (const opacity of [0, 0.05, 1]) for (const mapScale of [0.75, 1, 1.5]) {
    Object.assign(state.items[0], { opacity, mapScale });
    const validated = validateState(state);
    assert.equal(validated.items[0].opacity, opacity);
    assert.equal(validated.items[0].mapScale, mapScale);
    assert.equal(validated.settings.savedColors.length, 32);
  }
});

function snapshot(view, entries) {
  const state = createInitialState();
  state.items = entries;
  return buildSnapshot({ view, state, createdAt: new Date('2026-11-06T01:00:00Z') });
}
function cards(svg) {
  return [...svg.matchAll(/<g data-item-id="([^"]+)"([^>]*)><title>[^<]*<\/title>(<rect[^>]+\/>)((?:(?!<\/g>)[\s\S])*)<\/g>/g)].map(([, id, attrs, rect, content]) => ({
    id, attrs, rect, content,
    x: Number(rect.match(/\bx="([\d.]+)"/)[1]), y: Number(rect.match(/\by="([\d.]+)"/)[1]),
    width: Number(rect.match(/\bwidth="([\d.]+)"/)[1]), height: Number(rect.match(/\bheight="([\d.]+)"/)[1]),
  }));
}

test('map snapshots preserve anchor coordinates while scaling cards and only fading the fill', () => {
  const template = createInitialState().items[0];
  const entries = [
    { ...template, id: 'small', mapScale: 0.75, opacity: 0, color: '#000000', priority: { x: 0, y: 100 }, completed: true },
    { ...template, id: 'large', mapScale: 1.5, opacity: 0.4, color: '#123abc', priority: { x: 100, y: 0 }, title: '保持完整的中文标题'.repeat(12) },
  ];
  const { svg } = snapshot('priority', entries);
  const rendered = cards(svg);
  assert.equal(rendered.length, 2);
  assert.deepEqual(rendered.map(card => card.width), [180, 360]);
  const plot = svg.match(/data-plot-x="([\d.]+)" data-plot-y="([\d.]+)" data-plot-width="([\d.]+)" data-plot-height="([\d.]+)"/).slice(1).map(Number);
  for (const [index, card] of rendered.entries()) {
    assert.ok(card.x >= plot[0] && card.y >= plot[1]);
    assert.ok(card.x + card.width <= plot[0] + plot[2] && card.y + card.height <= plot[1] + plot[3]);
    assert.match(card.rect, new RegExp(`fill-opacity="${entries[index].opacity}"`));
    assert.doesNotMatch(card.attrs, /(?:^|\s)opacity=/);
    assert.doesNotMatch(card.content, /(?:^|\s)(?:fill-)?opacity=/);
    for (const size of card.content.matchAll(/font-size="([\d.]+)"/g)) assert.ok(Number(size[1]) >= 14);
  }
  assert.match(rendered[0].attrs, /data-urgency="0" data-importance="100"/);
  assert.match(rendered[1].attrs, /data-urgency="100" data-importance="0"/);
  assert.match(svg, new RegExp(`<title>${entries[1].title}</title>`));
});

test('composition snapshots use opacity but keep map size out of score geometry', () => {
  const original = createInitialState().items.find(item => item.kind === 'matter');
  const first = snapshot('strings', [{ ...original, mapScale: 0.75, opacity: 0.25 }]);
  const second = snapshot('strings', [{ ...original, mapScale: 1.5, opacity: 0.25 }]);
  assert.equal(first.svg, second.svg);
  const [card] = cards(first.svg);
  assert.equal(card.width, 240);
  assert.match(card.rect, /fill-opacity="0.25"/);
  const legacy = { ...original }; delete legacy.opacity; delete legacy.mapScale;
  assert.match(cards(snapshot('priority', [{ ...legacy, priority: { x: 50, y: 50 } }]).svg)[0].rect, /fill-opacity="1"/);
});
