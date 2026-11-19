import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState, validateState, importData, exportData } from '../dist/store.js';
import { activityDone } from '../dist/checklist.js';

const activity = (kind, completedOn) => ({ id: kind, title: ' Read 阅读 <together> ', kind, completedOn });

test('opening a pre-checklist workspace preserves every field and starts both groups open', () => {
  const legacy = createInitialState();
  delete legacy.checklist;
  const { checklist, ...rest } = validateState(legacy);
  assert.deepEqual(rest, legacy);
  assert.deepEqual(checklist, { activities: [], collapsed: { daily: false, once: false } });
});

test('only daily completion expires; leap-day and year boundaries preserve activity definitions', () => {
  for (const [today, tomorrow] of [['2024-02-29', '2024-03-01'], ['2026-12-31', '2027-01-01']]) {
    for (const kind of ['daily', 'once']) {
      const item = activity(kind, today);
      assert.ok(activityDone(item, today));
      assert.equal(activityDone(item, tomorrow), kind === 'once');
      assert.equal(item.completedOn, today);
      assert.equal(activityDone(activity(kind, null), today), false);
    }
  }
});

test('checklist backups preserve fold states and titles; malformed replacements are atomic', () => {
  const workspace = createInitialState();
  workspace.checklist.activities = [activity('daily', '2024-02-29'), activity('once', null)];
  workspace.checklist.collapsed.once = true;
  importData(JSON.stringify(workspace));
  const before = exportData();
  assert.deepEqual(JSON.parse(before), workspace);
  for (const mutate of [
    c => { c.activities = null; }, c => { c.activities.push(c.activities[0]); },
    c => { c.activities[0].kind = 'weekly'; }, c => { c.activities[0].title = '   '; },
    c => { c.activities[0].completedOn = '2023-02-29'; }, c => { c.activities[0].completedOn = '2026-11-19T00:00:00Z'; },
    c => { c.activities[0].completedOn = false; }, c => { delete c.activities[0].completedOn; },
    c => { c.collapsed.once = 'true'; }, c => { c.activities = Array(10001).fill(c.activities[0]); },
  ]) {
    const next = JSON.parse(before);
    mutate(next.checklist);
    assert.throws(() => importData(JSON.stringify(next)));
    assert.equal(exportData(), before);
  }
});
