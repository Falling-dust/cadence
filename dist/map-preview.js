import { layoutMapCards } from './layout.js';
import { t } from './i18n.js';

// The pointer identifies a point on the axes. The card may be inset at an edge
// to keep its title visible; both the preview and the saved card use that same layout.
export function mapPoint(matrix, clientX, clientY) {
  const bounds = matrix.getBoundingClientRect();
  const percent = n => Math.max(0, Math.min(100, Math.round(n * 100)));
  return {
    x: percent((clientX - bounds.left) / bounds.width),
    y: percent(1 - (clientY - bounds.top) / bounds.height),
  };
}

export function createMapPreview(matrix, item, cardMarkup) {
  const existing = matrix.querySelector(`.map-card[data-item-id="${CSS.escape(item.id)}"]`)?.closest('.map-entry');
  const overlay = document.createElement('div');
  overlay.className = 'map-preview';
  overlay.dataset.mapPreview = '';
  overlay.setAttribute('aria-hidden', 'true');
  overlay.inert = true;
  overlay.innerHTML = `<i class="map-guide-x"></i><i class="map-guide-y"></i>${cardMarkup({...item, priority:{x:50,y:50}})}
    <i class="map-preview-point"></i><div class="map-preview-readout"><span>${t('Urgency','紧急性')} <b></b></span><span>${t('Importance','重要性')} <b></b></span></div>`;
  const card = overlay.querySelector('.map-entry');
  card.classList.add('map-preview-card');
  // A preview is decoration, not a second item for editing, dragging or deletion.
  for (const el of overlay.querySelectorAll('button')) {
    for (const key of Object.keys(el.dataset)) delete el.dataset[key];
    el.tabIndex = -1;
  }
  card.style.removeProperty('--x');
  card.style.removeProperty('--y');
  const readout = overlay.querySelector('.map-preview-readout');
  const [ux, iy] = readout.querySelectorAll('b');
  ux.textContent = iy.textContent = '100';
  existing?.classList.add('map-original-hidden');
  matrix.classList.add('has-map-preview');
  matrix.append(overlay);
  // Measure once on entry. Moving the pointer just changes CSS variables and text.
  layoutMapCards(matrix.parentElement);
  overlay.style.setProperty('--label-half', (readout.offsetWidth / 2 + 6) + 'px');
  let lastX, lastY;
  function move(x,y) {
    const point = mapPoint(matrix,x,y);
    if (lastX!==point.x || lastY!==point.y) {
      lastX = point.x; lastY = point.y;
      overlay.dataset.x = ux.textContent = String(lastX);
      overlay.dataset.y = iy.textContent = String(lastY);
      overlay.style.setProperty('--x', lastX + '%');
      overlay.style.setProperty('--y', (100-lastY) + '%');
      overlay.classList.toggle('label-below', lastY >= 50);
      // Read the inset calculated for the actual card, including custom map scale.
      readout.style.setProperty('--card-half',card.style.getPropertyValue('--half-height'));
    }
    return point;
  }
  function clear() {
    overlay.remove();
    existing?.classList.remove('map-original-hidden');
    matrix.classList.remove('has-map-preview');
    if (matrix.isConnected) layoutMapCards(matrix.parentElement);
  }
  return {matrix,move,clear};
}

