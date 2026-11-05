import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSnapshot } from '../dist/snapshots.js';

const date = new Date('2026-11-05T07:08:09.000Z');
const item = (id, options = {}) => ({ id, title: `Item ${id}`, kind: 'matter', level: 2, scoreX: 50, priority: { x: 50, y: 50 }, color: null, completed: false, notes: 'Private notes should not be exported', ...options });
const state = (items = []) => ({ items, mood: { label: 'My rhythm', level: 2 }, settings: { levelCount: 3, levelDescriptions: ['', 'My custom meaning', ''] } });
const capture = (view, items, options = {}) => buildSnapshot({ view, state: state(items), items, createdAt: date, ...options });

test('map snapshots keep importance upward and urgency rightward, with bounded cards', () => {
  const items = [item('low', { priority: { x: 0, y: 0 } }), item('high', { priority: { x: 100, y: 100 } })];
  const { svg, width, height, filenameBase } = capture('priority', items);
  assert.equal(width, 1440);
  assert.ok(height > 1000);
  assert.match(svg, new RegExp(`width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"`));
  assert.match(filenameBase, /^cadence-priority-map-\d{4}-\d{2}-\d{2}-\d{6}$/);
  const anchors = [...svg.matchAll(/data-item-id="([^"]+)"[^>]*data-anchor-x="([\d.]+)" data-anchor-y="([\d.]+)"/g)];
  assert.equal(anchors.length, 2);
  assert.ok(Number(anchors[0][2]) < Number(anchors[1][2]), 'Urgency increases rightward');
  assert.ok(Number(anchors[0][3]) > Number(anchors[1][3]), 'Importance increases upward');
  for (const match of svg.matchAll(/<g data-item-id="[^"]+"[^>]*><title>[^<]*<\/title><rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)) {
    const [, x, y, w, h] = match.map(Number);
    assert.ok(x >= 0 && y >= 0 && x + w <= width && y + h <= height);
  }
});

test('snapshots respect supplied filters, omit unplaced map items, and exclude private notes', () => {
  const visible = item('visible');
  const excluded = item('excluded');
  const unplaced = item('unplaced', { priority: null });
  const initial = state([visible, excluded, unplaced]);
  const snapshot = capture('priority', [visible, unplaced], { state: initial, filterLabel: 'Matter · Search: visible' });
  assert.match(snapshot.svg, /data-item-id="visible"/);
  assert.doesNotMatch(snapshot.svg, /data-item-id="excluded"|data-item-id="unplaced"/);
  assert.match(snapshot.svg, /View: Matter · Search: visible/);
  assert.doesNotMatch(snapshot.svg, /Private notes/);
  assert.deepEqual(initial, state([visible, excluded, unplaced]), 'Export never mutates saved state');
});

test('XML-special titles, emoji, and user colors remain safe and complete', () => {
  const strange = item('id"<', { title: '<script>alert("A & B")</script> 🎵 中文', color: '#000000' });
  const legacy = item('legacy');
  delete legacy.color;
  const { svg } = capture('priority', [strange, legacy]);
  assert.match(svg, /&lt;script&gt;alert\(&quot;A &amp; B&quot;\)&lt;\/script&gt; 🎵 中文/);
  assert.match(svg, /data-item-id="id&quot;&lt;"/);
  assert.doesNotMatch(svg, /<script>|<foreignObject|https?:\/\/[^w]/);
  assert.match(svg, /fill="#000000"/);
  assert.match(svg, /fill="#ffffff"/);
  assert.match(svg, /data-item-id="legacy"/);
  assert.equal((svg.match(/data-item-id=/g) || []).length, 2);
});

test('all twelve frequency levels export in descending order beyond the visible scroll area', () => {
  const initial = state([item('lowest', { level: 1 }), item('highest', { level: 12 }), item('work', { kind: 'business', level: 5 })]);
  initial.settings = { levelCount: 12, levelDescriptions: Array.from({ length: 12 }, (_, i) => `Meaning ${i + 1}`) };
  const { svg, height, filenameBase } = capture('strings', initial.items, { state: initial });
  const levels = [...svg.matchAll(/<g data-level="(\d+)"/g)].map(match => Number(match[1]));
  assert.deepEqual(levels, Array.from({ length: 12 }, (_, i) => 12 - i));
  assert.match(svg, /data-item-id="lowest"/);
  assert.match(svg, /data-item-id="highest"/);
  assert.doesNotMatch(svg, /data-item-id="work"/);
  assert.match(svg, /Meaning 12/);
  assert.match(svg, /Meaning 1</);
  assert.ok(height > 12 * 150);
  assert.match(filenameBase, /^cadence-composition-/);
});

test('same-frequency notes with the same position stack without overlap and retain long titles', () => {
  const title = 'A'.repeat(180);
  const entries = [item('first', { title }), item('second', { title }), item('third', { title })];
  const { svg, height } = capture('strings', entries);
  const boxes = [...svg.matchAll(/<g data-item-id="[^"]+"[^>]*><title>[^<]*<\/title><rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].map(match => match.slice(1).map(Number));
  assert.equal(boxes.length, 3);
  assert.match(svg, new RegExp(`<title>${title}</title>`));
  for (let index = 1; index < boxes.length; index++) assert.ok(boxes[index][1] > boxes[index - 1][1] + boxes[index - 1][3]);
  assert.ok(boxes[2][1] + boxes[2][3] < height);
});

test('empty boards have valid dimensions and invalid snapshot requests fail clearly', () => {
  const map = capture('priority', []);
  const composition = capture('strings', []);
  assert.match(map.svg, /No placed items in this view/);
  assert.equal((composition.svg.match(/<g data-level=/g) || []).length, 3);
  assert.ok(Number.isFinite(map.height) && Number.isFinite(composition.height));
  assert.throws(() => capture('focus', []), /priority map or composition/);
  assert.throws(() => capture('strings', [], { createdAt: 'nonsense' }), /date is invalid/);
});
