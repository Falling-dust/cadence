import assert from 'node:assert/strict';
import test from 'node:test';

const disk = new Map();
globalThis.localStorage = {
  getItem: key => disk.get(key) ?? null,
  setItem: (key, value) => disk.set(key, value),
};
const { createInitialState, validateState, exportData, inspectImport, importData, getState, subscribe, WORKSPACE_MODULES } = await import('../dist/store.js');
const { packFocus, readFocusFile } = await import('../dist/focus-sync.js');
const modules = ['priority', 'strings', 'focus', 'checklist', 'life'];
const load = value => importData(JSON.stringify(value));

function workspace(name) {
  const state = createInitialState({ demo:false });
  const base = { color:'#123456', opacity:0.45, mapScale:1.35, notes:name + ' private note', level:2,
    completed:false, createdAt:'2025-05-01T10:00:00.000Z' };
  state.items = [
    {...base, id:'task-' + name, kind:'business', title:name + ' business', priority:{x:80, y:14}, scoreX:11},
    {...base, id:'shared', kind:'matter', title:name + ' matter', priority:{x:3, y:90}, scoreX:72},
    {...base, id:'note-' + name, kind:'matter', title:name + ' second note', priority:null, scoreX:2},
  ];
  state.mood = {label:name + ' mood', level:2};
  state.settings = {levelCount:2, levelDescriptions:['Quiet', name + ' vibrato'], savedColors:[{id:'teal', name:name + ' palette', color:'#123456'}]};
  const projectId = 'project-' + name, planId = 'plan-' + name, startedAt = 1710000000000;
  state.focus = {currency:'CNY', weeklyCapacity:25, dailyGoalHours:2, timeOff:[{date:'2025-05-02',hours:3}],
    projects:[{id:projectId, name:name + ' project', client:name + ' client', estimateHours:5, budget:2500, rate:100, costRate:60, archived:false}],
    plans:[{id:planId, projectId, title:name + ' plan', startDate:'2025-05-01', endDate:'2025-05-08', hours:3, status:'doing'}]};
  const entry = {itemId:'task-' + name, title:name + ' tracked time', startedAt, projectId, planId, tags:['music'], billable:true, rate:100, costRate:60};
  state.timer = {...entry};
  state.sessions = [{...entry, id:'session-' + name, endedAt:startedAt + 90000, durationMs:62000}];
  state.checklist = {activities:[{id:'check', kind:'daily', title:name + ' daily activity', completedOn:'2025-05-02'}], collapsed:{daily:true, once:false}};
  state.life = {birthday:null, lifespan:95, ageAnchor:{age:32, asOf:'2024-03-01'}, memories:{'3':name + ' life memory'}};
  return validateState(state);
}

test('default and explicit all-module files reproduce the full workspace on different recipients', () => {
  const source = workspace('author');
  load(source);
  const file = exportData();
  assert.deepEqual([...WORKSPACE_MODULES], modules);
  assert.deepEqual(JSON.parse(file), source);
  assert.deepEqual(JSON.parse(exportData([...modules].reverse())), source);
  assert.deepEqual(inspectImport(file), {full:true, modules});
  for (const target of [workspace('reader'), createInitialState({demo:false})]) {
    load(target);
    importData(file);
    assert.deepEqual(getState(), source);
    assert.deepEqual(JSON.parse(disk.get('cadence.v1')), source);
  }
});

test('each independent module exports just its content and replaces only that module, even when empty', () => {
  const source = workspace('author'), receiver = workspace('reader');
  const keys = {focus:['focus', 'timer', 'sessions'], checklist:['checklist'], life:['life']};
  for (const [module, fields] of Object.entries(keys)) {
    for (const snapshot of [source, createInitialState({demo:false})]) {
      load(snapshot);
      const file = exportData([module]);
      assert.deepEqual(inspectImport(file), {modules:[module], full:false});
      const data = JSON.parse(file).data;
      assert.deepEqual(Object.keys(data).sort(), [...fields].sort());
      load(receiver);
      const expected = {...receiver};
      for (const key of fields) expected[key] = snapshot[key];
      importData(file);
      assert.deepEqual(getState(), expected);
      importData(file);
      assert.deepEqual(getState(), expected);
    }
  }
});

test('each of the 31 module selections can be restored and re-exported identically', () => {
  const author = workspace('author'), reader = workspace('reader');
  for (let mask = 1; mask < 2 ** modules.length; mask++) {
    const selected = modules.filter((id, index) => (mask & (1 << index)) !== 0);
    load(author);
    const snapshot = exportData(selected);
    load(reader);
    importData(snapshot);
    assert.deepEqual(JSON.parse(exportData(selected)), JSON.parse(snapshot), selected.join(', '));
  }
});

test('Settings and the Focus restore action can exchange a Focus-only snapshot', () => {
  const author = workspace('author'), reader = workspace('reader');
  const native = packFocus(author);
  load(author);
  const selected = exportData(['focus']);
  assert.deepEqual(readFocusFile(selected, reader, {allowModuleExport:true}), native);
  assert.throws(() => readFocusFile(selected, reader)); // Live sync requires its dedicated format.
  load(reader);
  assert.deepEqual(inspectImport(JSON.stringify(native)), {modules:['focus'], full:false});
  const result = importData(JSON.stringify(native));
  assert.deepEqual(result, {...reader, focus:author.focus, timer:author.timer, sessions:author.sessions});
});

test('confirming a partial import keeps unrelated edits made after preview', () => {
  const author = workspace('author'), reader = workspace('reader');
  load(author);
  const snapshot = exportData(['checklist']);
  load(reader);
  inspectImport(snapshot);
  reader.life.memories['9'] = 'Written in another tab';
  disk.set('cadence.v1', JSON.stringify(reader));
  importData(snapshot);
  assert.deepEqual(getState(), {...reader, checklist:author.checklist});
});

test('separate board exports share Matter data and settings while retaining unselected coordinates', () => {
  const source = workspace('author'), receiver = workspace('reader');
  receiver.items[1].scoreX = 91;
  receiver.items[1].priority = {x:50,y:63};
  receiver.items[1].mapScale = .75;
  load(source);
  const mapFile = exportData(['priority']), scoreFile = exportData(['strings']), both = exportData(['strings','priority']);
  for (const file of [mapFile,scoreFile,both]) {
    assert.deepEqual(Object.keys(JSON.parse(file).data).sort(), ['items','mood','settings']);
    assert.ok(!file.includes('author life memory') && !file.includes('author project'));
  }
  assert.ok(JSON.parse(mapFile).data.items.every(i => !Object.hasOwn(i,'scoreX')));
  assert.ok(JSON.parse(scoreFile).data.items.every(i => i.kind === 'matter' && !Object.hasOwn(i,'priority') && !Object.hasOwn(i,'mapScale')));
  assert.ok(!scoreFile.includes('author business'));
  load(receiver);
  importData(mapFile);
  const map = getState();
  assert.deepEqual(map.items.map(i => i.id), source.items.map(i => i.id));
  assert.deepEqual(map.items.find(i => i.id === 'shared'), {...source.items[1], scoreX:91});
  assert.equal(map.items.find(i => i.id === 'note-author').scoreX, 50);
  assert.deepEqual(map.settings,source.settings);
  load(receiver);
  importData(scoreFile);
  const score = getState();
  assert.deepEqual(score.items.filter(i => i.kind === 'business'), [receiver.items[0]]);
  assert.deepEqual(score.items.filter(i => i.kind === 'matter'), [
    {...source.items[1], priority:{x:50,y:63}, mapScale:.75},
    {...source.items[2], priority:null, mapScale:1},
  ]);
  assert.deepEqual(score.mood,source.mood);
  assert.deepEqual(score.settings,source.settings);
  load(receiver);
  importData(both);
  assert.deepEqual(getState(), {...receiver, items:source.items, mood:source.mood, settings:source.settings});
});

test('a score-only import preserves a colliding Business and its retained Focus links across repeated imports', () => {
  const source = workspace('author'), receiver = workspace('reader');
  receiver.items = [{...receiver.items[0], id:'shared'}];
  receiver.timer.itemId = receiver.sessions[0].itemId = 'shared';
  load(source);
  const file = exportData(['strings']), withFocus = exportData(['strings','focus']);
  load(receiver);
  importData(file);
  const current = getState(), business = current.items.find(i => i.kind === 'business');
  assert.notEqual(business.id,'shared');
  assert.deepEqual({...business, id:'shared'}, receiver.items[0]);
  assert.equal(current.timer.itemId,business.id);
  assert.equal(current.sessions[0].itemId,business.id);
  assert.equal(current.items.find(i => i.id === 'shared').title, 'author matter');
  importData(file);
  assert.deepEqual(getState(),current);
  load(receiver);
  importData(withFocus);
  assert.deepEqual(getState().sessions,source.sessions);
  assert.deepEqual(getState().timer,source.timer);
});

test('legacy raw files migrate, malformed transfers and invalid selections leave saved content intact', () => {
  const legacy = workspace('legacy');
  delete legacy.life;
  delete legacy.checklist;
  assert.equal(inspectImport(JSON.stringify(legacy)).full,true);
  load(legacy);
  assert.deepEqual(getState(),validateState(legacy));
  const before = exportData(), stored = disk.get('cadence.v1');
  const parsed = JSON.parse(exportData(['life']));
  let writes = 0;
  const unsub = subscribe(() => writes++);
  try {
    for (const invalid of ['{', JSON.stringify({version:999}), JSON.stringify({...parsed, modules:[]}),
      JSON.stringify({...parsed, modules:['unknown']}), JSON.stringify({...parsed, data:{}}),
      JSON.stringify({...parsed, data:{...parsed.data, life:{birthday:null, lifespan:-2}}})]) {
      assert.throws(() => inspectImport(invalid));
      assert.throws(() => importData(invalid));
    }
    assert.throws(() => exportData([]));
    assert.throws(() => exportData(['unknown']));
    assert.equal(writes,0);
    assert.equal(exportData(),before);
    assert.equal(disk.get('cadence.v1'),stored);
  } finally { unsub(); }
});
