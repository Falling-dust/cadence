import { t } from './i18n.js';

export function scorePosition(lane, clientX) {
  const r = lane.getBoundingClientRect();
  return Math.max(0, Math.min(100, Math.round((clientX - r.left) * 100 / r.width)));
}

// The live and saved score share this packing rule. Process notes in collection
// order; each gets the first row where its full width fits without covering a neighbor.
export function layoutScoreLane(lane) {
  const rows = [];
  const origin = lane.getBoundingClientRect();
  for (const card of lane.querySelectorAll('.score-card:not([hidden])')) {
    const rect = card.getBoundingClientRect();
    const left = rect.left - origin.left, right = left + rect.width;
    let index = 0;
    while (rows[index]?.some(p => left < p.right + 9 && right + 9 > p.left)) index++;
    (rows[index] ||= []).push({left, right, height:rect.height, card});
  }
  let top = 8;
  for (const row of rows) {
    const height = row.reduce((n,p) => Math.max(n,p.height),60);
    for (const p of row) p.card.style.top = (top + height / 2) + 'px';
    top += height + 7;
  }
  lane.style.minHeight = Math.max(76, top + 1) + 'px';
}

export function createScorePreview(lane, item, state, renderNote, order) {
  const scroller = lane.closest('.score-scroll');
  const original = scroller.querySelector(`.score-card[data-item-id="${CSS.escape(item.id)}"]`);
  const origin = original?.closest('.score-lane');
  const level = Number(lane.dataset.level);
  const row = lane.closest('.score-row');
  const label = row.querySelector('.score-level-label');
  const next = Array.from(lane.querySelectorAll('.score-card')).find(note => order.get(note.dataset.itemId) > order.get(item.id));
  // Render in the destination's color scheme with the user's own card appearance.
  const template = document.createElement('template');
  template.innerHTML = renderNote({...item,level},state.settings.levelCount);
  const note = template.content.firstElementChild;
  for (const key of Object.keys(note.dataset)) delete note.dataset[key];
  note.dataset.scorePreview = ''; note.dataset.level = String(level);
  note.setAttribute('aria-hidden','true'); note.inert = true; note.tabIndex = -1;
  const marker = document.createElement('i');
  marker.dataset.scoreMarker = ''; marker.setAttribute('aria-hidden','true');
  const readout = document.createElement('div');
  readout.className = 'score-preview-readout'; readout.setAttribute('aria-hidden','true');
  const levelText = document.createElement('strong'), positionText = document.createElement('span');
  levelText.textContent = t('Level {n}','等级 {n}',{n:level});
  readout.append(levelText,positionText);
  let last = -1;
  if (original) original.hidden = true;
  if (origin && origin !== lane) layoutScoreLane(origin);
  lane.insertBefore(note,next??null);
  lane.append(marker); label.append(readout); row.classList.add('score-preview-row');

  function move(clientX) {
    const x = scorePosition(lane,clientX);
    if (x !== last) {
      last = x;
      note.dataset.x = String(x);
      note.style.setProperty('--x',x + '%');
      marker.style.left = x + '%';
      positionText.textContent = t('Position {x}%','位置 {x}%',{x});
      layoutScoreLane(lane);
    }
    return {level,scoreX:x};
  }
  function clear() {
    note.remove(); marker.remove(); readout.remove(); row.classList.remove('score-preview-row');
    if (original) original.hidden = false;
    layoutScoreLane(lane);
    if (origin && origin !== lane) layoutScoreLane(origin);
  }
  return {move,clear};
}

