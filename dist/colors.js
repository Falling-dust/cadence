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

const clamp = (value, min, max, fallback) => Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
export function blendColor(foreground, background, opacity) {
  const front = channels(foreground), back = channels(background);
  const alpha = clamp(opacity, 0, 1, 1);
  return '#' + front.map((value, index) => Math.round(value * alpha + back[index] * (1 - alpha)).toString(16).padStart(2, '0')).join('');
}

/** Shared by live cards and exported images. Opacity affects the fill, never the text. */
export function appearancePalette(item, context = 'map', levelIndex = 0, placed = false) {
  let palette;
  if (placed) palette = { background: '#eeefe9', border: '#e6e8df', foreground: '#747d6d' };
  else if (item.color) palette = itemColors(item.color);
  else if (context === 'score') palette = [
    { background: '#f7f9f0', border: '#d9e0ca', foreground: '#58713e' },
    { background: '#fdf6eb', border: '#eaddc8', foreground: '#8b6c3e' },
    { background: '#f3f1f8', border: '#e1ddeb', foreground: '#77658f' },
  ][((levelIndex % 3) + 3) % 3];
  else if (context === 'library') palette = item.kind === 'business'
    ? { background: '#fff7ed', border: '#f0e7d9', foreground: '#5e6555' }
    : { background: '#f4f6ec', border: '#e5e9dd', foreground: '#455c3a' };
  else palette = item.kind === 'business'
    ? { background: '#fffaf1', border: '#e8d7c1', foreground: '#445b38' }
    : { background: '#f5f9ec', border: '#d6dfc6', foreground: '#445b38' };
  const fillOpacity = clamp(item.opacity, 0, 1, 1);
  // Match the light paper behind the card; dark transparent fills need dark text
  // once the light board shows through. Keep the collection's placed state dim.
  const foreground = item.color && !placed
    ? itemColors(blendColor(palette.background, '#fffefa', fillOpacity)).foreground
    : palette.foreground;
  return { ...palette, foreground, fillOpacity };
}

export function itemAppearanceStyle(item, context = 'map', levelIndex = 0, placed = false) {
  const { background, foreground, border, fillOpacity } = appearancePalette(item, context, levelIndex, placed);
  const fill = fillOpacity === 1 ? background : `rgba(${channels(background).join(',')},${fillOpacity})`;
  const scale = clamp(item.mapScale, 0.75, 1.5, 1);
  return `--item-bg:${fill};--item-fg:${foreground};--item-border:${border};--card-scale:${scale};`;
}
