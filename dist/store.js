import { emptyFocus, validateFocus, entryFields } from './focus-model.js';
import { lifeProgress, validateLife } from './life-model.js';
import { localDate } from './dates.js';
import { WORKSPACE_MODULES, packWorkspace, unpackWorkspace, mergeWorkspace } from './workspace-transfer.js';
export { WORKSPACE_MODULES };
/** Shared, versioned state for every Cadence module. No network or account needed. */
const STORAGE_KEY = 'cadence.v1';
const MAX_IMPORT_LENGTH = 5_000_000;
const MAX_TIMESTAMP = 4_102_444_800_000; // 2100-01-01; rejects malformed timestamp units.

const clone = value => JSON.parse(JSON.stringify(value));
const fail = message => { throw new Error(message); };
const object = (value, name) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${name} must be an object.`);
  return value;
};
const string = (value, name, max, allowEmpty = false) => {
  if (typeof value !== 'string' || value.length > max || (!allowEmpty && !value.trim())) {
    fail(`${name} must be ${allowEmpty ? 'text' : 'non-empty text'} of at most ${max} characters.`);
  }
  return value;
};
const number = (value, name, min, max, integer = false) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    fail(`${name} must be ${integer ? 'an integer' : 'a number'} between ${min} and ${max}.`);
  }
  return value;
};
const bool = (value, name) => {
  if (typeof value !== 'boolean') fail(`${name} must be true or false.`);
  return value;
};
const identifier = (value, name) => string(value, name, 120);
const reference = (value, name) => value === null ? null : identifier(value, name);
const timestamp = (value, name) => number(value, name, 0, MAX_TIMESTAMP, true);
const itemColor = value => {
  // Version-1 workspaces created before color customization have no color field.
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) {
    fail('Item color must be null or a six-digit hexadecimal color such as #3a7456.');
  }
  return value.toLowerCase();
};

const emptyChecklist = () => ({ activities: [], collapsed: { daily: false, once: false } });

function validateChecklist(value) {
  if (value === undefined) return emptyChecklist(); // Older version-one workspaces.
  const list = object(value, 'Checklist');
  const collapsed = object(list.collapsed, 'Checklist groups');
  if (!Array.isArray(list.activities) || list.activities.length > 10_000) fail('The checklist supports up to 10,000 activities.');
  const ids = new Set();
  const activities = list.activities.map((value, index) => {
    const activity = object(value, `Checklist activity ${index + 1}`);
    const id = identifier(activity.id, 'Activity ID');
    if (ids.has(id)) fail(`Duplicate activity ID: ${id}.`);
    ids.add(id);
    const { kind, completedOn } = activity;
    if (kind !== 'daily' && kind !== 'once') fail('Activity type must be daily or once.');
    if (completedOn !== null) {
      // This is a calendar date, not an instant. Reject impossible dates such as February 30.
      const parsed = typeof completedOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(completedOn)
        ? new Date(completedOn + 'T00:00:00Z') : null;
      if (!parsed || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== completedOn) {
        fail('Activity completion must be null or a valid calendar date (YYYY-MM-DD).');
      }
    }
    return { id, title: string(activity.title, 'Activity title', 180), kind, completedOn };
  });
  return { activities, collapsed: { daily: bool(collapsed.daily, 'Daily group folded'), once: bool(collapsed.once, 'One-time group folded') } };
}

/** Validate an entire backup, returning only recognized schema fields. */
export function validateState(input) {
  object(input, 'Backup');
  if (input.version !== 1) fail('This backup version is not supported. Expected version 1.');
  const settings = object(input.settings, 'Settings');
  const levelCount = number(settings.levelCount, 'Number of frequency levels', 1, 12, true);
  if (!Array.isArray(settings.levelDescriptions) || settings.levelDescriptions.length < levelCount || settings.levelDescriptions.length > 12) {
    fail('Frequency descriptions must include every active level, with no more than 12 entries.');
  }
  const levelDescriptions = settings.levelDescriptions.map((value, i) => string(value, `Level ${i + 1} description`, 160, true));
  // Missing appearance fields belong to older version-1 backups, not corrupt data.
  const paletteInput = settings.savedColors === undefined ? [] : settings.savedColors;
  if (!Array.isArray(paletteInput) || paletteInput.length > 32) fail('Saved colors must be a list of at most 32 colors.');
  const paletteIds = new Set(), paletteHexes = new Set();
  const savedColors = paletteInput.map((value, index) => {
    const entry = object(value, `Saved color ${index + 1}`);
    const id = identifier(entry.id, 'Saved color ID');
    const name = string(entry.name, 'Saved color name', 40).trim();
    const color = itemColor(entry.color);
    if (color === null) fail('Saved colors require a six-digit hexadecimal color.');
    if (paletteIds.has(id)) fail(`Duplicate saved color ID: ${id}.`);
    if (paletteHexes.has(color)) fail(`Duplicate saved color: ${color}.`);
    paletteIds.add(id); paletteHexes.add(color);
    return { id, name, color };
  });
  const moodInput = object(input.mood, 'Mood');
  const mood = { label: string(moodInput.label, 'Mood label', 60), level: number(moodInput.level, 'Current frequency', 1, levelCount, true) };
  if (!Array.isArray(input.items) || input.items.length > 10_000) fail('Items must be a list of at most 10,000 items.');
  const itemIds = new Set();
  const items = input.items.map((value, index) => {
    const item = object(value, `Item ${index + 1}`);
    const id = identifier(item.id, 'Item ID');
    if (itemIds.has(id)) fail(`Duplicate item ID: ${id}.`);
    itemIds.add(id);
    if (!['business', 'matter'].includes(item.kind)) fail('Item type must be business or matter.');
    let priority = null;
    if (item.priority !== null) {
      object(item.priority, 'Priority position');
      priority = { x: number(item.priority.x, 'Urgency', 0, 100), y: number(item.priority.y, 'Importance', 0, 100) };
    }
    const createdAt = string(item.createdAt, 'Creation date', 32);
    if (!/^\d{4}-\d{2}-\d{2}T/.test(createdAt) || !Number.isFinite(Date.parse(createdAt)) || Date.parse(createdAt) < 0 || Date.parse(createdAt) > MAX_TIMESTAMP) {
      fail('Item creation date must be a valid ISO date between 1970 and 2100.');
    }
    return {
      id, title: string(item.title, 'Item title', 180), kind: item.kind, color: itemColor(item.color),
      opacity: item.opacity === undefined ? 1 : number(item.opacity, 'Card opacity', 0, 1),
      mapScale: item.mapScale === undefined ? 1 : number(item.mapScale, 'Map card size', 0.75, 1.5),
      notes: string(item.notes, 'Item notes', 4000, true),
      level: number(item.level, 'Item frequency', 1, levelCount, true),
      priority, scoreX: number(item.scoreX, 'Score position', 0, 100),
      completed: bool(item.completed, 'Completion status'), createdAt: new Date(createdAt).toISOString(),
    };
  });
  const focus = validateFocus(input.focus);
  const projectIds = new Set(focus.projects.map(project => project.id));
  let timer = null;
  if (input.timer !== null) {
    const active = object(input.timer, 'Timer');
    timer = { itemId: reference(active.itemId, 'Timer item ID'), title: string(active.title, 'Timer title', 180), startedAt: timestamp(active.startedAt, 'Timer start'), ...entryFields(active, projectIds) };
  }
  if (!Array.isArray(input.sessions) || input.sessions.length > 50_000) fail('Sessions must be a list of at most 50,000 records.');
  const sessionIds = new Set();
  const sessions = input.sessions.map((value, index) => {
    const session = object(value, `Session ${index + 1}`);
    const id = identifier(session.id, 'Session ID');
    if (sessionIds.has(id)) fail(`Duplicate session ID: ${id}.`);
    sessionIds.add(id);
    const startedAt = timestamp(session.startedAt, 'Session start');
    const endedAt = timestamp(session.endedAt, 'Session end');
    if (endedAt < startedAt) fail('A session cannot end before it starts.');
    const durationMs = number(session.durationMs, 'Session duration', 0, endedAt - startedAt, true);
    return { id, itemId: reference(session.itemId, 'Session item ID'), title: string(session.title, 'Session title', 180), startedAt, endedAt, durationMs, ...entryFields(session, projectIds) };
  });
  return { version: 1, items, mood, settings: { levelCount, levelDescriptions, savedColors }, timer, sessions, focus, checklist: validateChecklist(input.checklist), life: validateLife(input.life) };
}

export function createInitialState({ demo = true } = {}) {
  const createdAt = new Date().toISOString();
  const make = (id, title, kind, level, priority, scoreX = 50) => ({ id, title, kind, color: null, opacity: 1, mapScale: 1, level, priority, scoreX, notes: '', completed: false, createdAt });
  return {
    version: 1,
    items: demo ? [
      make('demo-proposal', 'Draft the project proposal', 'business', 3, { x: 78, y: 80 }),
      make('demo-planning', 'Plan next month', 'business', 3, { x: 29, y: 74 }),
      make('demo-email', 'Reply to emails', 'business', 3, { x: 76, y: 30 }),
      make('demo-portfolio', 'Refresh the portfolio', 'business', 3, null),
      make('demo-reading', 'Read a chapter', 'matter', 2, null, 25),
      make('demo-walk', 'Take a mindful walk', 'matter', 3, { x: 23, y: 27 }, 55),
      make('demo-sketch', 'Sketch an idea', 'matter', 4, null, 40),
    ] : [],
    mood: { label: 'Focused', level: 3 },
    settings: { levelCount: 5, levelDescriptions: ['', '', '', '', ''], savedColors: [] },
    timer: null,
    sessions: [],
    focus: emptyFocus(),
    checklist: emptyChecklist(),
    life: validateLife(),
  };
}

function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

let storageStatus = { ok: true, message: 'Saved on this device' };
let state = freeze(createInitialState());
const listeners = new Set();
let lastStored = null;

function storage() {
  if (typeof globalThis.localStorage === 'undefined') fail('Browser storage is unavailable.');
  return globalThis.localStorage;
}

try {
  const saved = storage().getItem(STORAGE_KEY);
  if (saved !== null) {
    if (saved.length > MAX_IMPORT_LENGTH) fail('Saved data exceeds the supported size.');
    state = freeze(validateState(JSON.parse(saved)));
    lastStored = saved;
  }
} catch (error) {
  // Reading must never replace malformed data. Export/recovery remains a user choice.
  storageStatus = { ok: false, message: `Could not load saved data: ${error.message} Changes are currently in memory; export a backup before leaving.` };
}

function save(text) {
  try {
    storage().setItem(STORAGE_KEY, text);
    lastStored = text;
    storageStatus = { ok: true, message: 'Saved on this device' };
  } catch (error) {
    storageStatus = { ok: false, message: `Could not save on this device: ${error.message} Export a backup before leaving.` };
  }
}

function commit(nextState) {
  const serialized = JSON.stringify(nextState);
  if (new TextEncoder().encode(serialized).length > MAX_IMPORT_LENGTH) fail('Workspace is full. Export a backup and remove unused records before adding more.');
  state = freeze(nextState);
  save(serialized);
  for (const listener of [...listeners]) {
    try { listener(state); } catch (error) { console.error('Cadence subscriber failed:', error); }
  }
  return state;
}

// Honor a newer copy written by another tab (including a deep link from the browser extension).
// Keep malformed external writes untouched and keep unsaved in-memory work available for export.
function refreshFromStorage(notify = false) {
  if (!storageStatus.ok) return;
  try {
    const saved = storage().getItem(STORAGE_KEY);
    if (saved === null || saved === lastStored || saved.length > MAX_IMPORT_LENGTH) return;
    const fresh = validateState(JSON.parse(saved));
    state = freeze(fresh); lastStored = saved;
    if (notify) for (const listener of [...listeners]) listener(state);
  } catch { /* Invalid or unavailable storage cannot replace the in-memory copy. */ }
}
globalThis.addEventListener?.('storage', event => { if (event.key === STORAGE_KEY) refreshFromStorage(true); });

/** Stable, read-only snapshot. Call update() to edit it. */
export function getState() { return state; }

/** Edits are transactional: invalid changes do not affect state or saved data. */
export function update(mutator) {
  if (typeof mutator !== 'function') fail('An update callback is required.');
  refreshFromStorage();
  const draft = clone(state);
  mutator(draft);
  const count = draft.settings?.levelCount;
  if (Number.isInteger(count) && count >= 1 && count <= 12) {
    // A reduced scale retains every activity, moving former upper levels to the new top.
    for (const item of draft.items ?? []) {
      if (Number.isInteger(item.level)) item.level = Math.min(count, Math.max(1, item.level));
    }
    if (Number.isInteger(draft.mood?.level)) draft.mood.level = Math.min(count, Math.max(1, draft.mood.level));
    if (Array.isArray(draft.settings.levelDescriptions)) {
      while (draft.settings.levelDescriptions.length < count) draft.settings.levelDescriptions.push('');
    }
  }
  const next = validateState(draft);
  // Validate new entries against the device calendar. Previously saved dates
  // and memories can outlive a time zone change or a shorter timeline.
  const today = localDate();
  if (next.life.birthday !== state.life.birthday && next.life.birthday !== null && next.life.birthday > today) {
    fail('Birthday must be today or earlier.');
  }
  const anchor = next.life.ageAnchor, previousAnchor = state.life.ageAnchor;
  if (anchor && anchor.asOf > today && (anchor.asOf !== previousAnchor?.asOf || anchor.age !== previousAnchor?.age)) {
    fail('The age entry date must be today or earlier.');
  }
  if (next.life.memories) {
    const { completed } = lifeProgress(next.life, today);
    for (const [year, text] of Object.entries(next.life.memories)) {
      if (text !== state.life.memories?.[year] && Number(year) > completed) fail('Memories can be added to completed years.');
    }
  }
  return commit(next);
}

export function subscribe(listener) {
  if (typeof listener !== 'function') fail('A subscription callback is required.');
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getStorageStatus() { return { ...storageStatus }; }
export function exportData(modules = WORKSPACE_MODULES) {
  refreshFromStorage(true);
  const snapshot = packWorkspace(state, modules);
  const pretty = JSON.stringify(snapshot, null, 2);
  const encoder = new TextEncoder();
  if (encoder.encode(pretty).length <= MAX_IMPORT_LENGTH) return pretty;
  const compact = JSON.stringify(snapshot);
  if (encoder.encode(compact).length > MAX_IMPORT_LENGTH) fail('Export exceeds the 5 MB limit.');
  return compact;
}

function prepareImport(text) {
  const encoder = new TextEncoder();
  if (typeof text !== 'string' || text.length > MAX_IMPORT_LENGTH || encoder.encode(text).length > MAX_IMPORT_LENGTH) {
    fail('Choose a JSON backup no larger than 5 MB.');
  }
  let input;
  try { input = JSON.parse(text); } catch { fail('This file is not valid JSON. Choose a Cadence backup.'); }
  const transfer = unpackWorkspace(input);
  const candidate = validateState(mergeWorkspace(state, transfer));
  if (encoder.encode(JSON.stringify(candidate)).length > MAX_IMPORT_LENGTH) fail('The combined workspace exceeds the 5 MB limit.');
  return {modules:transfer.modules, candidate};
}

export function inspectImport(text) {
  refreshFromStorage(true);
  const {modules} = prepareImport(text);
  return {modules, full:modules.length === WORKSPACE_MODULES.length};
}

/** Rebuild against the latest recipient state when the user confirms. */
export function importData(text) {
  refreshFromStorage(true);
  return commit(prepareImport(text).candidate);
}

export function resetData({ demo = true } = {}) { return commit(validateState(createInitialState({ demo }))); }
