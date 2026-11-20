import test from 'node:test';
import assert from 'node:assert/strict';
import { localInputTime, readLocalTime, parseTags, entryRates } from '../dist/focus-entry.js';

test('editing an entry without changing its displayed local time retains millisecond precision', () => {
  const original = new Date(2024, 11, 31, 23, 59, 0, 911).getTime();
  assert.equal(readLocalTime(localInputTime(original), original), original);
  assert.equal(readLocalTime(localInputTime(original).slice(0, 16), original), original);
  const nextDay = new Date(2025, 0, 1, 0, 1, 0, 0).getTime();
  assert.equal(readLocalTime(localInputTime(nextDay), original), nextDay);
  for (const bad of ['2026-02-29T10:00', '2026-03-32T10:01', '2026-11-10T25:00', '2026-11-10T23:60', '2026-11-10', '2200-01-01T00:00']) {
    assert.ok(Number.isNaN(readLocalTime(bad)), bad);
  }
});

test('tags accept Chinese and English commas, retain original case and reject oversized sets', () => {
  assert.deepEqual(parseTags('Design, 设计， design,Research, 研究，设计'), ['Design', '设计', 'Research', '研究']);
  assert.deepEqual(parseTags(' , ， '), []);
  assert.equal(parseTags(Array.from({length:16}, (_,i) => 'Tag' + i).join(',')).length, 16);
  assert.throws(() => parseTags(Array.from({length:17}, (_,i) => 'Tag' + i).join(',')));
  assert.throws(() => parseTags('a'.repeat(41)));
});

test('new work snapshots the current project rates including zero, independent of prior sessions', () => {
  const prior = {rate: 100, costRate: 27.5};
  const project = {rate: 0, costRate: 40};
  const next = entryRates(project, prior);
  assert.deepEqual(next, {rate: 0, costRate: 40});
  project.costRate = 60;
  assert.equal(next.costRate, 40);
  assert.deepEqual(entryRates(null, prior), prior);
  assert.deepEqual(entryRates(null), {rate: 0,costRate: 0});
});
