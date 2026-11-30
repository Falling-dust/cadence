export const WORKSPACE_MODULES = Object.freeze(['priority', 'strings', 'focus', 'checklist', 'life']);
export const FOCUS_FILE_FORMAT = 'cadence-focus-1';
const FORMAT = 'cadence-modules-1';

function moduleSelection(ids) {
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length ||
      ids.some(id => !WORKSPACE_MODULES.includes(id))) {
    throw new Error('Choose at least one valid module. Module names must be unique.');
  }
  return WORKSPACE_MODULES.filter(id => ids.includes(id));
}

function fieldsFor(modules) {
  const fields = [];
  if (modules.includes('priority') || modules.includes('strings')) fields.push('items', 'settings', 'mood');
  if (modules.includes('focus')) fields.push('focus', 'timer', 'sessions');
  if (modules.includes('checklist')) fields.push('checklist');
  if (modules.includes('life')) fields.push('life');
  return fields;
}

export function packWorkspace(state, selection) {
  const modules = moduleSelection(selection);
  if (modules.length === WORKSPACE_MODULES.length) return state;
  const data = Object.fromEntries(fieldsFor(modules).map(key => [key, state[key]]));
  const priority = modules.includes('priority'), strings = modules.includes('strings');
  if (priority && !strings) {
    data.items = state.items.map(({scoreX, ...item}) => item);
  } else if (strings && !priority) {
    data.items = state.items.filter(item => item.kind === 'matter').map(({priority, mapScale, ...item}) => item);
  }
  return {format:FORMAT, modules, data};
}

export function unpackWorkspace(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Expected a Cadence backup.');
  if (!Object.hasOwn(input, 'format')) return {modules:WORKSPACE_MODULES, data:input, legacy:true};
  if (input.format === FOCUS_FILE_FORMAT) {
    const {focus, timer, sessions} = input;
    if (!focus || !Object.hasOwn(input, 'timer') || !Array.isArray(sessions)) throw new Error('Incomplete Focus backup.');
    return {modules:['focus'], data:{focus,timer,sessions}, legacy:false};
  }
  if (input.format !== FORMAT) throw new Error('This backup format is not supported.');
  const modules = moduleSelection(input.modules);
  const {data} = input;
  const expected = fieldsFor(modules);
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
      expected.some(key => !Object.hasOwn(data, key)) || Object.keys(data).some(key => !expected.includes(key))) {
    throw new Error('The backup contents do not match the selected modules.');
  }
  if (Object.hasOwn(data, 'items') && (!Array.isArray(data.items) || !data.settings ||
      !Object.hasOwn(data.settings, 'savedColors'))) throw new Error('Missing board data in module backup.');
  return {modules, data, legacy:false};
}

function mergeStrings(base, incoming, next, importedFocus) {
  const existing = new Map(base.items.map(item => [item.id, item]));
  const matters = incoming.map(item => {
    if (item?.kind !== 'matter') throw new Error('A strings-only collection must contain Matter items.');
    const local = existing.get(item.id);
    const mapped = local?.kind === 'matter' ? local : null;
    return {...item, priority:mapped?.priority ?? null, mapScale:mapped?.mapScale ?? 1};
  });
  const matterIds = new Set(matters.map(item => item.id));
  const renamed = new Map();
  // A Business and an imported Matter may have independently acquired the same
  // ID. Preserve the imported ID and avoid reviving old Focus links when naming the Business.
  const reserved = new Set([...existing.keys(), ...matterIds]);
  for (const entry of next.sessions) reserved.add(entry.itemId);
  if (next.timer) reserved.add(next.timer.itemId);
  let serial = 0, index = 0;
  const items = [];
  for (const local of base.items) {
    if (local.kind === 'matter') {
      if (index < matters.length) items.push(matters[index++]);
      continue;
    }
    let id = local.id;
    if (matterIds.has(id)) {
      do { id = 'cadence-business-' + (++serial); } while (reserved.has(id));
      reserved.add(id);
      renamed.set(local.id, id);
    }
    items.push({...local, id, level:Math.min(local.level, next.settings.levelCount)});
  }
  next.items = items.concat(matters.slice(index));
  if (!importedFocus && renamed.size) {
    const relink = entry => renamed.has(entry.itemId) ? {...entry, itemId:renamed.get(entry.itemId)} : entry;
    next.sessions = next.sessions.map(relink);
    if (next.timer) next.timer = relink(next.timer);
  }
}

/** Build a candidate without changing either input. The store validates its entire schema before committing. */
export function mergeWorkspace(base, transfer) {
  const {modules, data, legacy} = transfer;
  if (legacy) return data;
  const next = {...base, ...data};
  const priority = modules.includes('priority'), strings = modules.includes('strings');
  if (strings && !priority) {
    mergeStrings(base, data.items, next, modules.includes('focus'));
  } else if (priority && !strings) {
    const existing = new Map(base.items.map(item => [item.id, item]));
    next.items = data.items.map(item => {
      const local = existing.get(item.id);
      const scoreX = local && local.kind === item.kind ? local.scoreX : 50;
      return {...item, scoreX};
    });
  }
  return next;
}
