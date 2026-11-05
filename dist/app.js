import { getState, update, subscribe, exportData, importData, resetData, getStorageStatus } from './store.js';
import { renderFocus, bindFocus } from './focus.js';
import { ITEM_PALETTE, itemColors, itemColorStyle } from './colors.js';
import { downloadSnapshot } from './snapshots.js';

const app = document.querySelector('#app');
const modal = document.querySelector('#modal');
let view = ['priority', 'strings', 'focus'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'priority';
let filter = 'all';
let search = '';
let matchingOnly = false;
let showCompleted = false;
let cleanupFocus;
let toastTimeout;
let ignoreClickUntil = 0;

export const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const paths = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  strings: '<path d="M3 6h18M3 12h18M3 18h18"/><circle cx="8" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="10" cy="18" r="2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  settings: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/>',
  arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
  chevron: '<path d="m8 10 4 4 4-4"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  grip: '<circle cx="9" cy="5" r=".8"/><circle cx="15" cy="5" r=".8"/><circle cx="9" cy="12" r=".8"/><circle cx="15" cy="12" r=".8"/><circle cx="9" cy="19" r=".8"/><circle cx="15" cy="19" r=".8"/>',
  business: '<rect x="3" y="7" width="18" height="13" rx="3"/><path d="M8 7V4h8v3M3 12c5 4 13 4 18 0M12 13v3"/>',
  matter: '<path d="M19 4C7 2 3 9 7 15s14 1 12-11Z"/><path d="m5 21 9-11"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5"/>',
  upload: '<path d="M12 16V4m-4 4 4-4 4 4M4 16v5h16v-5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7v.5"/>',
  play: '<path d="m8 4 12 8-12 8Z"/>',
  spark: '<path d="m12 3 2.3 6.7L21 12l-6.7 2.3L12 21l-2.3-6.7L3 12l6.7-2.3Z"/>',
};
export function icon(name) { return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.clock}</svg>`; }
function toast(message, { actionLabel, onAction, duration = 3500 } = {}) {
  const el = document.querySelector('#toast');
  el.replaceChildren(document.createTextNode(message));
  el.classList.toggle('has-action', !!onAction);
  if (onAction) {
    const action = document.createElement('button');
    action.type = 'button'; action.textContent = actionLabel || 'Undo';
    action.dataset.toastAction = 'true';
    action.addEventListener('click', () => { clearTimeout(toastTimeout); el.classList.remove('visible'); onAction(); });
    el.append(action);
  }
  el.classList.add('visible');
  clearTimeout(toastTimeout); toastTimeout = setTimeout(() => el.classList.remove('visible'), duration);
}
function levelName(n) { return `String Frequency Level ${n}`; }
function levelOptions(state, selected) { return Array.from({ length: state.settings.levelCount }, (_, i) => `<option value="${i + 1}" ${i + 1 === selected ? 'selected' : ''}>${levelName(i + 1)}${state.settings.levelDescriptions[i] ? ` · ${escape(state.settings.levelDescriptions[i])}` : ''}</option>`).join(''); }
function visibleItems(state) { return state.items.filter(i => (showCompleted || !i.completed) && (view !== 'strings' || i.kind === 'matter') && (view === 'strings' || filter === 'all' || i.kind === filter) && i.title.toLowerCase().includes(search.toLowerCase())); }

function header(state) {
  const saved = getStorageStatus().ok;
  return `<header class="topbar"><a class="brand" href="#priority" aria-label="Cadence home"><span class="brand-symbol"><i></i><i></i><i></i><i></i></span><span>cadence<span class="brand-dot">.</span></span></a>
    <nav class="main-nav" aria-label="Workspace modules">${[['priority', 'grid', 'Priority map'], ['strings', 'strings', 'Mood & strings'], ['focus', 'clock', 'Focus timer']].map(([id, glyph, title]) => `<button data-view="${id}" data-testid="nav-${id}" class="nav-item ${view === id ? 'active' : ''}" ${view === id ? 'aria-current="page"' : ''}>${icon(glyph)}<span>${title}</span>${id === 'focus' && state.timer ? '<span class="live-dot"></span>' : ''}</button>`).join('')}</nav>
    <div class="topbar-end"><span class="local-status" title="Your data is stored in this browser. Export a backup in Settings."><span></span> ${saved ? 'Saved on this device' : 'Unsaved · export a backup'}</span><button class="avatar" data-action="settings" aria-label="Open workspace settings">${icon('settings')}</button></div></header>`;
}
function moodPanel(state) {
  return `<section class="mood-panel"><div class="section-label">A MOMENT FOR YOU <span class="small-spark">✧</span></div><h2>How are you feeling?</h2><button class="mood-choice" data-action="mood"><span class="mood-face">${moodFace(state.mood.label)}</span><span><strong>${escape(state.mood.label)}</strong><small>My frequency · Level ${state.mood.level}</small></span>${icon('chevron')}</button><p>Your rhythm, your rules.</p></section>`;
}
function moodFace(label) { return ({ Focused: '◉', Calm: '☁', Creative: '✧', Restless: '≈', 'Low energy': '☾', Bright: '☀' })[label] || '◌'; }
function libraryCard(item) {
  const placed = view === 'priority' && !!item.priority;
  return `<button style="${itemColorStyle(item.color)}" class="library-card ${item.color ? 'has-custom-color' : ''} ${item.kind} ${placed ? 'is-placed' : ''} ${item.completed ? 'is-complete' : ''}" data-drag-id="${escape(item.id)}" data-item-id="${escape(item.id)}" data-edit="${escape(item.id)}" aria-label="Edit ${escape(item.title)}${placed ? ', on the map' : ''}"><span class="item-type-icon">${icon(item.kind)}</span><span class="library-card-text"><strong>${escape(item.title)}</strong><small>${item.completed ? 'Completed' : view === 'strings' ? `Level ${item.level}${getState().settings.levelDescriptions[item.level - 1] ? ' · ' + escape(getState().settings.levelDescriptions[item.level - 1]) : ''}` : placed ? 'On your map' : item.kind === 'business' ? 'Business' : 'Matter'}</small></span><span class="card-grip">${icon(placed ? 'check' : 'grip')}</span></button>`;
}
function library(state) {
  const items = visibleItems(state);
  return `<aside class="sidebar">${view === 'priority' ? moodPanel(state) : ''}<section class="library-panel" ${view === 'priority' ? 'data-drop-collection aria-label="Collection; drop mapped items here to remove their placement"' : ''}><div class="library-heading"><h2>${view === 'priority' ? 'Your collection' : 'Your matters'}</h2><span class="count-badge">${items.length}</span></div><p class="section-description">${view === 'priority' ? 'A home for everything on your mind.' : 'Little things that fit your frequency.'}</p><label class="search-box">${icon('search')}<input id="search" type="search" placeholder="Find an item…" aria-label="Search items" value="${escape(search)}"></label>
      ${view === 'priority' ? `<div class="filter-tabs" role="group" aria-label="Filter by kind">${[['all', 'All'], ['business', 'Business'], ['matter', 'Matter']].map(([id, text]) => `<button data-filter="${id}" class="${filter === id ? 'active' : ''}" aria-pressed="${filter === id}">${text}</button>`).join('')}</div>` : '<div class="shared-note">' + icon('matter') + ' Shared with your priority map</div>'}
      <div class="library-items">${items.length ? items.map(libraryCard).join('') : '<div class="empty-state compact">A little space for something new.<br>Add an item to get started.</div>'}</div><button class="add-item" data-action="add" data-testid="add-item">${icon('plus')} Add ${view === 'strings' ? 'a matter' : 'an item'}</button><label class="completed-toggle"><input id="show-completed" type="checkbox" ${showCompleted ? 'checked' : ''}> Show completed</label>${view === 'priority' ? `<p class="collection-return-hint">${icon('arrow')} Drag a mapped item back here to keep it in your collection.</p>` : ''}</section><div class="sidebar-note">${icon('info')}<p>${view === 'priority' ? 'Drag an item onto the map. Its place in your collection is always kept.' : 'Each matter is a note. Give it a level, then arrange it on your score.'}</p></div></aside>`;
}
function mapCard(item) {
  return `<div class="map-entry" style="--x:${item.priority.x}%;--y:${100 - item.priority.y}%;${itemColorStyle(item.color)}"><button class="map-card ${item.color ? 'has-custom-color' : ''} ${item.kind} ${item.completed ? 'is-complete' : ''}" style="${itemColorStyle(item.color)}" data-item-id="${escape(item.id)}" data-drag-id="${escape(item.id)}" data-edit="${escape(item.id)}" data-location="map" aria-label="${escape(item.title)}, importance ${Math.round(item.priority.y)}, urgency ${Math.round(item.priority.x)}. Enter to edit, arrow keys to move, Delete to remove from map only."><span class="map-card-kind">${icon(item.kind)} ${item.kind === 'business' ? 'Business' : 'Matter'}</span><strong>${escape(item.title)}</strong></button><button class="map-remove" data-unplace="${escape(item.id)}" title="Remove from map; keep in collection" aria-label="Remove ${escape(item.title)} from map; keep in collection">${icon('close')}</button></div>`;
}
function priorityBoard(state) {
  const items = visibleItems(state).filter(i => i.priority);
  return `<section class="board-panel"><div class="board-heading"><div><div class="section-label">THE BIG PICTURE</div><h2>A little perspective.</h2></div><div class="board-tools"><button class="button secondary snapshot-button" data-action="snapshot" data-testid="priority-snapshot">${icon('download')} Snapshot</button><button class="text-button" data-action="guide">${icon('info')} How it works</button></div></div><div class="matrix-wrap"><div class="axis-label axis-y">IMPORTANCE ${icon('arrow')}</div><div class="matrix" data-testid="priority-board" aria-label="Priority coordinate map, importance increases upward, urgency increases rightward"><div class="quadrant q-plan"><span class="quadrant-number">02</span><span>Plan with care</span><small>Important, less urgent</small></div><div class="quadrant q-do"><span class="quadrant-number">01</span><span>Make it happen</span><small>Important & urgent</small></div><div class="quadrant q-later"><span class="quadrant-number">04</span><span>Leave some space</span><small>Less important, less urgent</small></div><div class="quadrant q-quick"><span class="quadrant-number">03</span><span>Keep it simple</span><small>Urgent, less important</small></div><div class="crosshair"></div>${items.map(mapCard).join('')}${!items.length ? '<div class="map-empty">' + icon('plus') + '<strong>Give your thoughts a place.</strong><span>Drag an item here, or open one to set its coordinates.</span></div>' : ''}</div><div class="axis-label axis-x"><span>LESS URGENT</span><strong>URGENCY ${icon('arrow')}</strong><span>MORE URGENT</span></div></div><div class="board-footer"><div class="legend"><span><i class="dot business-dot"></i>Business</span><span><i class="dot matter-dot"></i>Matter</span></div><span>${icon('grip')} Drag to find the right place</span></div></section>`;
}
function scoreBoard(state) {
  const items = visibleItems(state).filter(i => !matchingOnly || i.level === state.mood.level);
  const levels = Array.from({ length: state.settings.levelCount }, (_, i) => state.settings.levelCount - i);
  return `<section class="board-panel score-panel"><div class="board-heading"><div><div class="section-label">YOUR OWN COMPOSITION</div><h2>Find your frequency.</h2></div><div class="board-tools"><button class="button secondary snapshot-button" data-action="snapshot" data-testid="strings-snapshot">${icon('download')} Snapshot</button><button class="text-button" data-action="levels">${icon('settings')} Tune your levels</button></div></div><div class="score-toolbar"><span class="frequency-pill">${icon('spark')} ${escape(state.mood.label)} · Level ${state.mood.level}</span><label class="match-toggle"><input type="checkbox" id="match-only" ${matchingOnly ? 'checked' : ''}> My frequency only</label></div><div class="score-scroll" data-testid="score-board">${levels.map(level => `<div class="score-row ${level === state.mood.level ? 'is-current' : ''}"><div class="score-level-label"><span class="level-number">${String(level).padStart(2, '0')}</span><div><strong>String Frequency</strong><span>Level ${level}</span><small>${escape(state.settings.levelDescriptions[level - 1] || (level === state.mood.level ? 'Your current frequency' : 'Your own meaning'))}</small></div></div><div class="score-lane" data-level="${level}" aria-label="${levelName(level)}"><div class="staff-lines"></div>${items.filter(i => i.level === level).map(i => `<button class="score-card ${i.color ? 'has-custom-color' : ''} ${i.completed ? 'is-complete' : ''}" data-edit="${escape(i.id)}" data-item-id="${escape(i.id)}" data-drag-id="${escape(i.id)}" data-location="score" style="--x:${i.scoreX}%;${itemColorStyle(i.color)}" aria-label="${escape(i.title)}, ${levelName(level)}. Enter to edit, arrow keys to move."><span class="note-symbol">♪</span><span>${escape(i.title)}</span></button>`).join('')}</div></div>`).join('')}</div><div class="board-footer"><span>${icon('strings')} Higher levels sit higher on the score.</span><span>Drag to rearrange · Your scale, your meaning</span></div></section>`;
}
function render() {
  cleanupFocus?.(); cleanupFocus = null;
  const state = getState();
  const descriptions = { priority: ['A little clarity. A little calm.', 'Make room for what matters.', 'Bring your priorities into focus, at your own pace.'], strings: ['LESS PRESSURE. MORE HARMONY.', 'Move to your own rhythm.', 'Let your mood meet the things you want to do.'], focus: ['ONE THING AT A TIME.', 'Give your time a little intention.', 'A quiet space to focus, and see where your time goes.'] };
  const [eyebrow, title, subtitle] = descriptions[view];
  const status = getStorageStatus();
  app.innerHTML = `${header(state)}<main><section class="page-heading"><div><p class="eyebrow">${eyebrow}</p><h1>${title}</h1><p class="page-subtitle">${subtitle}</p></div><div class="page-heading-actions"><span class="today-label">${new Intl.DateTimeFormat('en', { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date())}</span>${view !== 'focus' ? `<button class="button primary" data-action="add">${icon('plus')} New ${view === 'strings' ? 'matter' : 'item'}</button>` : ''}</div></section>${!status.ok ? `<div class="storage-warning" role="alert">${escape(status.message)} Export a backup from Settings to keep your work.</div>` : ''}${view !== 'focus' ? `<div class="workspace">${library(state)}${view === 'priority' ? priorityBoard(state) : scoreBoard(state)}</div>` : renderFocus({ state, update, escape, icon, toast })}<footer class="page-footer"><span><span class="mini-logo">〰</span> A little structure. More room to be you.</span><button class="text-button" data-action="settings">Your data & preferences ${icon('arrow')}</button></footer></main>`;
  if (view === 'focus') cleanupFocus = bindFocus({ root: app, state, update, escape, icon, toast });
  if (view === 'strings') layoutScoreCards();
}
// Keep notes with the same position individually reachable, including narrow screens.
function layoutScoreCards() {
  app.querySelectorAll('.score-lane').forEach(lane => {
    const origin = lane.getBoundingClientRect();
    const rows = [];
    lane.querySelectorAll('.score-card').forEach(card => {
      const rect = card.getBoundingClientRect();
      const left = rect.left - origin.left, right = left + rect.width;
      let row = 0;
      while (rows[row]?.some(p => left < p.right + 9 && right + 9 > p.left)) row++;
      (rows[row] ||= []).push({ left, right, height: rect.height, card });
    });
    let top = 8;
    rows.forEach(row => {
      const height = Math.max(60, ...row.map(p => p.height));
      row.forEach(p => { p.card.style.top = `${top + height / 2}px`; });
      top += height + 7;
    });
    lane.style.minHeight = `${Math.max(76, top + 1)}px`;
  });
}
window.addEventListener('resize', () => { if (view === 'strings') layoutScoreCards(); });
function openDialog(html) {
  modal.innerHTML = html;
  if (!modal.open) modal.showModal();
  modal.querySelector('[autofocus]')?.focus();
  modal.querySelectorAll('[data-close]').forEach(el => el.addEventListener('click', () => modal.close()));
}
function dialogHeading(kicker, title) { return `<div class="dialog-heading"><div><div class="section-label">${kicker}</div><h2>${title}</h2></div><button type="button" class="icon-button" data-close aria-label="Close dialog">${icon('close')}</button></div>`; }

function itemDialog(id) {
  const state = getState();
  const item = state.items.find(i => i.id === id);
  const kind = item?.kind || (view === 'strings' ? 'matter' : 'business');
  openDialog(`${dialogHeading(item ? 'A LITTLE ADJUSTMENT' : 'MAKE A LITTLE SPACE', item ? 'Edit your item' : 'What’s on your mind?')}<form id="item-form">${item?.priority ? `<section class="map-placement-notice"><div><strong>On your priority map</strong><p>Remove the placement and keep this item in your collection.</p></div><button type="button" class="button secondary" id="remove-from-map" data-testid="remove-from-map">Remove from map</button></section>` : ''}<label class="field">Title<input name="title" data-testid="item-title" required maxlength="120" placeholder="Something you want to do…" value="${escape(item?.title || '')}" autofocus></label><div class="form-grid"><label class="field">Kind<select name="kind" data-testid="item-kind"><option value="business" ${kind === 'business' ? 'selected' : ''}>Business</option><option value="matter" ${kind === 'matter' ? 'selected' : ''}>Matter</option></select></label><label class="field" id="level-field">Your frequency<select name="level" data-testid="item-level">${levelOptions(state, item?.level || state.mood.level)}</select></label></div><p class="field-hint" id="matter-hint">Matters appear in both your collection and your music score.</p>${colorControls(item?.color || null)}<label class="field">Notes <span class="optional">optional</span><textarea name="notes" rows="2" maxlength="2000" placeholder="A little context for your future self…">${escape(item?.notes || '')}</textarea></label><label class="check-field"><input type="checkbox" name="placed" ${item?.priority ? 'checked' : ''}> Place on the priority map</label><div class="placement-fields" id="placement-fields"><label class="range-field">Importance <output id="importance-value">${item?.priority?.y ?? 60}</output><input name="importance" type="range" min="0" max="100" value="${item?.priority?.y ?? 60}"></label><label class="range-field">Urgency <output id="urgency-value">${item?.priority?.x ?? 60}</output><input name="urgency" type="range" min="0" max="100" value="${item?.priority?.x ?? 60}"></label></div><label class="range-field" id="score-field">Position on score <output id="score-value">${item?.scoreX ?? 40}</output><input name="scoreX" type="range" min="0" max="100" value="${item?.scoreX ?? 40}"></label>${item ? `<label class="check-field"><input name="completed" type="checkbox" ${item.completed ? 'checked' : ''}> Mark as completed</label>` : ''}<div class="dialog-actions"><button type="button" class="button secondary" data-close>Cancel</button><button type="submit" class="button primary" data-testid="save-item">${icon('check')} ${item ? 'Save changes' : 'Add item'}</button></div></form>${item ? '<div class="item-delete-zone"><p>Deleting removes the item from your collection and both boards.</p><button type="button" class="button danger subtle" id="delete-item">Delete everywhere</button></div>' : ''}`);
  const form = modal.querySelector('form');
  bindColorControls(form);
  const toggleFields = () => {
    const matter = form.elements.kind.value === 'matter';
    modal.querySelector('#level-field').hidden = !matter;
    modal.querySelector('#matter-hint').hidden = !matter;
    modal.querySelector('#score-field').hidden = !matter;
    modal.querySelector('#placement-fields').hidden = !form.elements.placed.checked;
  };
  toggleFields();
  form.addEventListener('change', toggleFields);
  form.addEventListener('input', e => {
    const output = { importance: '#importance-value', urgency: '#urgency-value', scoreX: '#score-value' }[e.target.name];
    if (output) modal.querySelector(output).textContent = e.target.value;
  });
  form.addEventListener('submit', e => {
    e.preventDefault();
    const values = new FormData(form), title = values.get('title').trim();
    if (!title) { form.elements.title.setCustomValidity('Please give your item a title.'); form.elements.title.reportValidity(); form.elements.title.addEventListener('input', () => form.elements.title.setCustomValidity(''), { once: true }); return; }
    const changes = { title, color: values.get('selectedColor') || null, kind: values.get('kind'), notes: values.get('notes').trim(), level: Number(values.get('level')), priority: values.has('placed') ? { x: Number(values.get('urgency')), y: Number(values.get('importance')) } : null, scoreX: Number(values.get('scoreX')), completed: values.has('completed') };
    update(s => { if (item) Object.assign(s.items.find(i => i.id === id), changes); else s.items.push({ id: crypto.randomUUID(), createdAt: new Date().toISOString(), ...changes }); });
    modal.close(); toast(item ? 'Changes saved. Both boards are up to date.' : changes.kind === 'matter' ? 'Matter added to your collection and score.' : 'A new item, a little more clarity.');
  });
  modal.querySelector('#remove-from-map')?.addEventListener('click', () => { modal.close(); removeFromMap(id); });
  modal.querySelector('#delete-item')?.addEventListener('click', () => confirmDialog('Delete this item everywhere?', 'This deletes the item from your collection, priority map, and composition. To keep it in your collection, cancel and use Remove from map. Recorded focus sessions will be kept.', 'Delete everywhere', () => { update(s => { s.items = s.items.filter(i => i.id !== id); }); toast('Item deleted from your collection and both boards.'); }));
}

function colorControls(color) {
  return `<fieldset class="color-control"><legend>Item color</legend><input type="hidden" name="selectedColor" value="${color || ''}"><div class="color-swatches" role="group" aria-label="Choose an item color"><button type="button" class="color-default" data-color-reset aria-pressed="${!color}">Automatic</button>${ITEM_PALETTE.map(([name, value]) => `<button type="button" class="color-swatch" data-color="${value}" style="--swatch:${value};--swatch-fg:${itemColors(value).foreground}" aria-label="Use ${name}" title="${name}" aria-pressed="${color === value}"></button>`).join('')}</div><div class="custom-color-fields"><label class="field">Custom color<input name="color" data-testid="item-color" type="color" value="${color || '#325e4b'}"></label><label class="field">Hex color<input name="colorHex" data-testid="item-color-hex" type="text" placeholder="#325e4b" maxlength="7" pattern="#[0-9A-Fa-f]{6}" value="${color || ''}" spellcheck="false" autocomplete="off"></label></div><div class="color-preview" data-testid="color-preview" style="${itemColorStyle(color)}"><strong>Aa</strong><span>${color ? 'Your color, with readable text.' : 'Automatic colors follow the item type.'}</span></div><p class="field-hint">Your color follows this item across both boards. Placed collection copies stay dim.</p></fieldset>`;
}

function bindColorControls(form) {
  const selected = form.elements.selectedColor;
  const picker = form.elements.color;
  const hex = form.elements.colorHex;
  const setColor = value => {
    const color = value ? value.toLowerCase() : '';
    selected.value = color;
    hex.value = color;
    hex.setCustomValidity('');
    if (color) picker.value = color;
    form.querySelectorAll('[data-color]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.color === color)));
    form.querySelector('[data-color-reset]').setAttribute('aria-pressed', String(!color));
    const preview = form.querySelector('.color-preview');
    preview.setAttribute('style', itemColorStyle(color));
    preview.querySelector('span').textContent = color ? 'Your color, with readable text.' : 'Automatic colors follow the item type.';
  };
  form.querySelectorAll('[data-color]').forEach(button => button.addEventListener('click', () => setColor(button.dataset.color)));
  form.querySelector('[data-color-reset]').addEventListener('click', () => setColor(''));
  picker.addEventListener('input', () => setColor(picker.value));
  hex.addEventListener('input', () => {
    if (!hex.value) { setColor(''); return; }
    if (/^#[0-9a-f]{6}$/i.test(hex.value)) setColor(hex.value);
    else hex.setCustomValidity('Use # followed by six hex digits, for example #325e4b.');
  });
}

function confirmDialog(title, description, action, onConfirm) {
  openDialog(`${dialogHeading('JUST CHECKING', escape(title))}<p class="dialog-description">${escape(description)}</p><div class="dialog-actions"><button class="button secondary" data-close>Cancel</button><button class="button primary" id="confirm-action">${escape(action)}</button></div>`);
  modal.querySelector('#confirm-action').addEventListener('click', () => { try { onConfirm(); modal.close(); } catch (error) { toast(error.message); } });
}

function removeFromMap(id) {
  const item = getState().items.find(entry => entry.id === id);
  if (!item?.priority) return;
  const previous = { ...item.priority };
  update(state => { state.items.find(entry => entry.id === id).priority = null; });
  toast('Removed from map. Still in your collection.', {
    actionLabel: 'Undo', duration: 12000,
    onAction: () => {
      const current = getState().items.find(entry => entry.id === id);
      if (!current) { toast('This item has since been deleted.'); return; }
      if (current.priority) { toast('This item already has a new map position.'); return; }
      update(state => { state.items.find(entry => entry.id === id).priority = previous; });
      toast('Map placement restored.');
      app.querySelector(`.map-card[data-item-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
    },
  });
  app.querySelector(`.library-card[data-item-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
}

function snapshotDialog() {
  if (!['priority', 'strings'].includes(view)) return;
  const snapshotView = view;
  const state = getState();
  const items = visibleItems(state).filter(item => snapshotView === 'priority' ? item.priority : !matchingOnly || item.level === state.mood.level);
  const filters = [];
  if (snapshotView === 'priority' && filter !== 'all') filters.push(`${filter === 'business' ? 'Business' : 'Matter'} only`);
  if (search) filters.push(`Search: ${search}`);
  if (snapshotView === 'strings' && matchingOnly) filters.push(`Frequency Level ${state.mood.level} only`);
  filters.push(showCompleted ? 'Includes completed items' : 'Active items');
  const filterLabel = filters.join(' · ');
  const options = { view: snapshotView, state, items, filterLabel, createdAt: new Date() };
  const label = snapshotView === 'priority' ? 'Priority map' : 'Composition';
  openDialog(`${dialogHeading('KEEP A LITTLE PERSPECTIVE', 'Save a snapshot.')}<p class="dialog-description">Download an image of your ${snapshotView === 'priority' ? 'big picture' : 'composition'} to keep, print, or share.</p><div class="snapshot-summary"><strong>${label} · ${items.length} item${items.length === 1 ? '' : 's'}</strong><p>${escape(filterLabel)}</p>${snapshotView === 'strings' ? `<p>All ${state.settings.levelCount} frequency levels are included, even below the scroll area.</p>` : '<p>Includes the map, axes, and current item placements.</p>'}</div><p class="snapshot-note">Your current filters apply. Colors and titles are included. Notes stay private. Snapshots are images; use Export backup in Settings to save editable data.</p><div class="snapshot-formats"><button id="snapshot-png" class="button primary snapshot-format">${icon('download')} Download PNG</button><button id="snapshot-svg" class="button secondary snapshot-format">${icon('download')} Download SVG</button></div><p class="snapshot-note">PNG is ready to share. SVG stays sharp at any size.</p><p class="snapshot-progress" role="status" aria-live="polite"></p>`);
  const progress = modal.querySelector('.snapshot-progress');
  const buttons = [...modal.querySelectorAll('.snapshot-format')];
  buttons.forEach(button => button.addEventListener('click', async () => {
    if (button.disabled) return;
    buttons.forEach(entry => { entry.disabled = true; });
    progress.classList.remove('is-error'); progress.textContent = 'Preparing your snapshot…';
    try {
      const result = await downloadSnapshot({ ...options, format: button.id === 'snapshot-png' ? 'png' : 'svg' });
      if (progress.isConnected) progress.textContent = `Saved ${result.filename}`;
    } catch (error) {
      if (progress.isConnected) { progress.classList.add('is-error'); progress.textContent = `Could not save the snapshot. ${error.message || 'Please try again.'}`; }
    } finally {
      buttons.forEach(entry => { entry.disabled = false; });
    }
  }));
}

function moodDialog() {
  const state = getState();
  openDialog(`${dialogHeading('CHECK IN WITH YOURSELF', 'Every mood has a place.')}<form id="mood-form"><div class="mood-presets">${['Focused', 'Calm', 'Creative', 'Restless', 'Low energy', 'Bright'].map(label => `<button type="button" data-mood="${label}" class="mood-preset ${label === state.mood.label ? 'selected' : ''}"><span>${moodFace(label)}</span>${label}</button>`).join('')}</div><label class="field">Your mood<input name="label" required maxlength="40" value="${escape(state.mood.label)}" placeholder="Use your own words"></label><label class="field">My current frequency<select name="level">${levelOptions(state, state.mood.level)}</select></label><p class="field-hint">Choose any level that fits. The scale means what you want it to mean.</p><div class="dialog-actions"><button type="button" class="button secondary" data-close>Cancel</button><button class="button primary" type="submit">Save my mood</button></div></form>`);
  const form = modal.querySelector('form');
  modal.querySelectorAll('[data-mood]').forEach(b => b.addEventListener('click', () => { form.elements.label.value = b.dataset.mood; modal.querySelectorAll('[data-mood]').forEach(p => p.classList.toggle('selected', p === b)); }));
  form.addEventListener('submit', e => { e.preventDefault(); const label = form.elements.label.value.trim(); if (!label) return; update(s => { s.mood = { label, level: Number(form.elements.level.value) }; }); modal.close(); toast('Your mood is set. Find your matches in Mood & strings.'); });
}

function levelsDialog() {
  const state = getState();
  openDialog(`${dialogHeading('YOUR SCALE, YOUR MEANING', 'Tune your strings.')}<form id="levels-form"><label class="field">Number of frequency levels<input name="count" type="number" min="1" max="12" step="1" required value="${state.settings.levelCount}"></label><p class="field-hint">Use 1–12 levels. Higher numbers appear higher on the score. If you reduce the count, items above it move to the new highest level.</p><div id="level-descriptions"></div><div class="dialog-actions"><button type="button" class="button secondary" data-close>Cancel</button><button type="submit" class="button primary">Save my scale</button></div></form>`);
  const form = modal.querySelector('form');
  const descriptions = [...state.settings.levelDescriptions];
  const refresh = () => {
    modal.querySelectorAll('[data-description]').forEach(input => { descriptions[Number(input.dataset.description)] = input.value; });
    const count = Number(form.elements.count.value);
    if (!Number.isInteger(count) || count < 1 || count > 12) return;
    modal.querySelector('#level-descriptions').innerHTML = Array.from({ length: count }, (_, i) => `<label class="field level-description-field"><span>${levelName(i + 1)}</span><input name="description-${i}" data-description="${i}" maxlength="60" placeholder="What this level means to you" value="${escape(descriptions[i] || '')}"></label>`).join('');
  };
  refresh(); form.elements.count.addEventListener('input', refresh);
  form.addEventListener('submit', e => { e.preventDefault(); modal.querySelectorAll('[data-description]').forEach(input => { descriptions[Number(input.dataset.description)] = input.value.trim(); }); update(s => { s.settings.levelCount = Number(form.elements.count.value); s.settings.levelDescriptions = descriptions; }); modal.close(); toast('Your scale is ready.'); });
}

function download(name, text, type) { const url = URL.createObjectURL(new Blob([text], { type })); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
function settingsDialog() {
  openDialog(`${dialogHeading('MAKE YOURSELF AT HOME', 'Your workspace.')}<div class="settings-section"><h3>Your frequency scale</h3><p>Define your own levels and what each one means.</p><button class="button secondary" id="open-levels">${icon('strings')} Edit frequency levels</button></div><div class="settings-section"><h3>Keep your work close</h3><p>Data is saved in this browser on this device. Export a backup to move it elsewhere or keep a copy. Hosted and local versions have separate storage.</p><div class="settings-buttons"><button class="button secondary" id="export-data">${icon('download')} Export backup</button><button class="button secondary" id="import-data">${icon('upload')} Import backup</button></div><input type="file" id="backup-file" accept=".json,application/json" hidden></div><div class="settings-section"><h3>A fresh page</h3><p>The first visit includes example items to explore. Start an empty workspace when you’re ready.</p><button class="button secondary" id="clear-data">Start with a blank workspace</button></div><div class="settings-bottom"><span>Cadence · v1.2</span><button class="text-button" data-close>Done ${icon('check')}</button></div>`);
  modal.querySelector('#open-levels').addEventListener('click', levelsDialog);
  modal.querySelector('#export-data').addEventListener('click', () => { download(`cadence-backup-${new Date().toISOString().slice(0, 10)}.json`, exportData(), 'application/json'); toast('Backup exported.'); });
  modal.querySelector('#import-data').addEventListener('click', () => modal.querySelector('#backup-file').click());
  modal.querySelector('#backup-file').addEventListener('change', async e => { const file = e.target.files[0]; if (!file) return; if (file.size > 5 * 1024 * 1024) { toast('Please choose a backup smaller than 5 MB.'); return; } try { const text = await file.text(); JSON.parse(text); confirmDialog('Replace your workspace?', 'This backup will replace your current items, preferences, timer, and sessions. Export a backup first if you want to keep them.', 'Import backup', () => { importData(text); toast('Backup imported.'); }); } catch { toast('That file is not a readable JSON backup.'); } });
  modal.querySelector('#clear-data').addEventListener('click', () => confirmDialog('Start with a blank workspace?', 'All items and recorded sessions will be removed and any running timer will stop. Export a backup first to keep them.', 'Start fresh', () => { resetData({ demo: false }); toast('A fresh page, just for you.'); }));
}

function guideDialog() {
  openDialog(`${dialogHeading('A SMALL GUIDE', 'Find a place for each thought.')}<div class="guide-steps"><p><b>1. Collect.</b> Add Business items for work and responsibilities, or Matters for personal activities. Matters also appear in Mood & strings.</p><p><b>2. Place.</b> Drag a card onto the map. Up means more important; right means more urgent. The original stays in your collection and becomes dim.</p><p><b>3. Adjust.</b> Drag again to move it. Use the × on a map card, or drag it back to the collection, to remove only its placement. Undo restores it. Open a card to edit or complete it; Delete everywhere removes the entire item. Keyboard users can open a card to set exact coordinates or use arrow keys to move a focused board card.</p><p><b>4. Keep a snapshot.</b> Use Snapshot above either board to download a PNG or SVG image. The current filters apply; the composition includes every level, including rows below the scroll area.</p><p><b>5. Find your rhythm.</b> Set your mood and frequency, then explore matching Matters on the score. Every frequency level has the meaning you give it.</p></div><div class="dialog-actions"><span class="field-hint">Includes example items to help you explore.</span><button class="button primary" data-close>Got it ${icon('check')}</button></div>`);
}

app.addEventListener('click', e => {
  if (Date.now() < ignoreClickUntil) return;
  const nav = e.target.closest('[data-view]');
  if (nav) { location.hash = nav.dataset.view; return; }
  const filterButton = e.target.closest('[data-filter]');
  if (filterButton) { filter = filterButton.dataset.filter; render(); return; }
  const unplace = e.target.closest('[data-unplace]');
  if (unplace) { removeFromMap(unplace.dataset.unplace); return; }
  const edit = e.target.closest('[data-edit]');
  if (edit) { itemDialog(edit.dataset.edit); return; }
  const action = e.target.closest('[data-action]')?.dataset.action;
  ({ add: () => itemDialog(), mood: moodDialog, levels: levelsDialog, settings: settingsDialog, guide: guideDialog, snapshot: snapshotDialog })[action]?.();
});
app.addEventListener('input', e => { if (e.target.id === 'search') { const position = e.target.selectionStart; search = e.target.value; render(); const input = app.querySelector('#search'); input.focus(); if (position !== null) input.setSelectionRange(position, position); } });
app.addEventListener('change', e => { if (e.target.id === 'match-only') { matchingOnly = e.target.checked; render(); } if (e.target.id === 'show-completed') { showCompleted = e.target.checked; render(); } });
window.addEventListener('hashchange', () => { const next = location.hash.slice(1); if (['priority', 'strings', 'focus'].includes(next)) { view = next; search = ''; render(); } });
modal.addEventListener('click', e => { if (e.target === modal) { const r = modal.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) modal.close(); } });

// Pointer events support mouse, pen, and touch without a separate mobile drag path.
let drag = null;
app.addEventListener('pointerdown', e => {
  const card = e.target.closest('[data-drag-id]');
  if (!card || e.button !== 0) return;
  drag = { id: card.dataset.dragId, location: card.dataset.location, card, x: e.clientX, y: e.clientY, pointerId: e.pointerId, ghost: null };
});
window.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.pointerId) return;
  if (!drag.ghost && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 7) return;
  if (!drag.ghost) { drag.ghost = document.createElement('div'); drag.ghost.className = 'drag-ghost'; drag.ghost.textContent = getState().items.find(i => i.id === drag.id)?.title || ''; document.body.append(drag.ghost); document.body.classList.add('dragging'); document.body.classList.toggle('dragging-from-map', view === 'priority' && drag.location === 'map'); drag.card.classList.add('drag-origin'); }
  e.preventDefault(); drag.ghost.style.left = `${e.clientX + 12}px`; drag.ghost.style.top = `${e.clientY + 12}px`;
  document.querySelectorAll('.drop-active').forEach(el => el.classList.remove('drop-active'));
  document.elementFromPoint(e.clientX, e.clientY)?.closest(view === 'priority' ? (drag.location === 'map' ? '.matrix, [data-drop-collection]' : '.matrix') : '.score-lane')?.classList.add('drop-active');
}, { passive: false });
function endDrag(e) {
  if (!drag || (e.pointerId !== undefined && e.pointerId !== drag.pointerId)) return;
  const current = drag; drag = null;
  if (!current.ghost) return;
  current.ghost.remove(); current.card.classList.remove('drag-origin'); document.body.classList.remove('dragging', 'dragging-from-map'); document.querySelectorAll('.drop-active').forEach(el => el.classList.remove('drop-active'));
  ignoreClickUntil = Date.now() + 250;
  if (e.type !== 'pointerup') return;
  const target = document.elementFromPoint(e.clientX, e.clientY)?.closest(view === 'priority' ? (current.location === 'map' ? '.matrix, [data-drop-collection]' : '.matrix') : '.score-lane');
  if (!target) return;
  if (target.hasAttribute('data-drop-collection')) { removeFromMap(current.id); return; }
  const r = target.getBoundingClientRect();
  const x = Math.max(0, Math.min(100, (e.clientX - r.left) / r.width * 100));
  update(s => { const item = s.items.find(i => i.id === current.id); if (!item) return; if (view === 'priority') item.priority = { x: Math.round(x), y: Math.round(Math.max(0, Math.min(100, 100 - (e.clientY - r.top) / r.height * 100))) }; else if (item.kind === 'matter') { item.level = Number(target.dataset.level); item.scoreX = Math.round(x); } });
  toast(view === 'priority' ? 'Placed on your map. Your collection keeps its copy.' : 'A new place in your composition.');
}
window.addEventListener('pointerup', endDrag);
window.addEventListener('pointercancel', endDrag);
window.addEventListener('blur', () => endDrag({ type: 'blur' }));
app.addEventListener('keydown', e => {
  const card = e.target.closest('[data-location]');
  if (card?.dataset.location === 'map' && ['Delete', 'Backspace'].includes(e.key)) { e.preventDefault(); removeFromMap(card.dataset.itemId); return; }
  if (!card || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  e.preventDefault(); const id = card.dataset.itemId, location = card.dataset.location, step = e.shiftKey ? 10 : 2;
  update(s => { const item = s.items.find(i => i.id === id); if (location === 'map' && item.priority) { if (e.key === 'ArrowRight') item.priority.x += step; if (e.key === 'ArrowLeft') item.priority.x -= step; if (e.key === 'ArrowUp') item.priority.y += step; if (e.key === 'ArrowDown') item.priority.y -= step; item.priority.x = Math.max(0, Math.min(100, item.priority.x)); item.priority.y = Math.max(0, Math.min(100, item.priority.y)); } else if (location === 'score') { if (e.key === 'ArrowRight') item.scoreX = Math.min(100, item.scoreX + step); if (e.key === 'ArrowLeft') item.scoreX = Math.max(0, item.scoreX - step); if (e.key === 'ArrowUp') item.level = Math.min(s.settings.levelCount, item.level + 1); if (e.key === 'ArrowDown') item.level = Math.max(1, item.level - 1); } });
  app.querySelector(`[data-location="${location}"][data-item-id="${CSS.escape(id)}"]`)?.focus();
});
subscribe(render);
render();
