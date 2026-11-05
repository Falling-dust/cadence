/** Solid item colors with readable text on any user-selected background. */
export const ITEM_PALETTE = [
  ['Sage', '#e8eedb'], ['Peach', '#f7decf'], ['Sky', '#dfeaf6'],
  ['Lavender', '#ebe1f4'], ['Honey', '#f7ecc9'], ['Rose', '#f4dde5'],
  ['Evergreen', '#325e4b'], ['Slate', '#364152'],
];

function channels(hex) {
  if (typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex)) throw new Error('Choose a six-digit hex color, such as #325e4b.');
  return [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
}

export function luminance(hex) {
  const values = channels(hex).map(value => {
    const s = value / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
}

export function contrastRatio(first, second) {
  const a = luminance(first), b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export function itemColors(hex) {
  const background = hex.toLowerCase();
  const rgb = channels(background);
  const foreground = contrastRatio(background, '#ffffff') >= contrastRatio(background, '#000000') ? '#ffffff' : '#000000';
  const target = foreground === '#ffffff' ? 255 : 0;
  const border = '#' + rgb.map(channel => Math.round(channel * 0.7 + target * 0.3).toString(16).padStart(2, '0')).join('');
  return { background, foreground, border };
}

export function itemColorStyle(color) {
  if (!color) return '';
  const { background, foreground, border } = itemColors(color);
  return `--item-bg:${background};--item-fg:${foreground};--item-border:${border};`;
}
