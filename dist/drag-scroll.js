// Speed rises towards an edge. Limit the zone to a fraction of the visible
// height so opposing edges never overlap on a short screen.
function edgeAmount(y, top, bottom) {
  const zone = Math.min(52, (bottom - top) / 9);
  if (zone <= 0) return 0;
  if (y < top + zone) return -Math.ceil(10 * Math.min(1, (top + zone - y) / zone));
  if (y > bottom - zone) return Math.ceil(10 * Math.min(1, (y - bottom + zone) / zone));
  return 0;
}

function intent(element, amount) {
  if (!element || !amount) return null;
  const room = amount < 0 ? element.scrollTop : element.scrollHeight - element.clientHeight - element.scrollTop;
  return room >= 0.5 ? { element, amount } : null;
}

export function dragScrollIntent(view, { clientX: x, clientY: y, pointerType }) {
  if (view !== 'priority' && view !== 'strings') return null;
  const height = window.innerHeight;
  const page = pointerType === 'touch' ? intent(document.scrollingElement, edgeAmount(y, 0, height)) : null;
  if (view !== 'strings') return page;

  const panel = document.elementFromPoint(x, y)?.closest('.score-scroll');
  if (!panel) return page;
  const { top, bottom } = panel.getBoundingClientRect();
  // When only a slice of the score has entered the phone viewport, reveal the
  // rest of the panel before scrolling through its levels inside that slice.
  if (page && ((page.amount < 0 && top < 0) || (page.amount > 0 && bottom > height))) return page;
  return intent(panel, edgeAmount(y, Math.max(0, top), Math.min(height, bottom))) || page;
}

export function scrollDragStep(request) {
  if (!request) return false;
  const { element, amount } = request;
  const before = element.scrollTop;
  element.scrollBy({ top: amount, behavior: 'instant' });
  return element.scrollTop !== before;
}
