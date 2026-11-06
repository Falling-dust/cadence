/** Keep resized cards and their remove buttons inside the map, without moving saved coordinates. */
export function layoutMapCards(root) {
  const matrix = root.querySelector('.matrix');
  if (!matrix) return;
  matrix.style.minHeight = '';
  let tallest = 0;
  for (const card of matrix.querySelectorAll('.map-entry')) {
    const { width, height } = card.getBoundingClientRect();
    card.style.setProperty('--half-width', `${width / 2 + 4}px`);
    card.style.setProperty('--half-height', `${height / 2 + 4}px`);
    tallest = Math.max(tallest, height);
  }
  // A narrow card with a long title may exceed the usual board height. Let the
  // board grow instead of shrinking its text or clipping the card controls.
  if (tallest + 16 > matrix.clientHeight) matrix.style.minHeight = `${Math.ceil(tallest + 16)}px`;
}
