import { appearancePalette } from './colors.js';
import { t, getLocale, moodLabel } from './i18n.js';

const WIDTH = 1440;
const INK = '#283e34';
const MUTED = '#65765a';
const PAPER = '#fffefa';
const BG = '#f7f7f2';
const BORDER = '#e1e6d8';
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const coordinate = value => clamp(Number.isFinite(value) ? value : 50, 0, 100);
const round = value => Math.round(value * 100) / 100;

// Keep arbitrary item text inside XML text/attribute values, including imported text.
function xml(value) {
  return Array.from(String(value ?? '')).map(char => {
    const point = char.codePointAt(0);
    return (point < 32 && point !== 9 && point !== 10 && point !== 13)
      || (point >= 0xd800 && point <= 0xdfff) || point === 0xfffe || point === 0xffff ? '\ufffd' : char;
  }).join('').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[char]));
}

// Conservative metrics avoid a browser/font dependency in layout and in SVG exports.
function characterWidth(char, size) {
  if (/\p{Mark}/u.test(char)) return 0;
  if (/\s/u.test(char)) return size * 0.34;
  if (/[ilI.,'`:;!|]/.test(char)) return size * 0.32;
  if (/[MW@#%&]/.test(char)) return size * 0.98;
  if (/[A-Z]/.test(char)) return size * 0.76;
  if (/[^\u0000-\u024f]/u.test(char)) return size * 1.12;
  return size * 0.62;
}

function wrap(value, width, size) {
  const words = String(value ?? '').replace(/\s+/gu, ' ').trim().split(' ').filter(Boolean);
  const lines = [];
  let line = '', used = 0;
  const flush = () => { if (line) lines.push(line); line = ''; used = 0; };
  for (const word of words) {
    const wordWidth = Array.from(word).reduce((sum, char) => sum + characterWidth(char, size), 0);
    const gap = line ? characterWidth(' ', size) : 0;
    if (line && used + gap + wordWidth > width) flush();
    if (wordWidth <= width) {
      if (line) { line += ' '; used += characterWidth(' ', size); }
      line += word; used += wordWidth;
      continue;
    }
    for (const char of Array.from(word)) {
      const next = characterWidth(char, size);
      if (line && used + next > width) flush();
      line += char; used += next;
    }
  }
  flush();
  return lines.length ? lines : [''];
}

function text(value, x, y, size = 16, fill = INK, attributes = '') {
  return `<text x="${round(x)}" y="${round(y)}" font-size="${size}" fill="${fill}" ${attributes}>${xml(value)}</text>`;
}

function lines(values, x, y, size = 16, fill = INK, lineHeight = 24, attributes = '') {
  return `<text x="${round(x)}" y="${round(y)}" font-size="${size}" fill="${fill}" ${attributes}>${values.map((value, i) => `<tspan x="${round(x)}" dy="${i ? lineHeight : 0}">${xml(value)}</tspan>`).join('')}</text>`;
}

function rect(x, y, width, height, fill, stroke = '', radius = 12, attributes = '') {
  return `<rect x="${round(x)}" y="${round(y)}" width="${round(width)}" height="${round(height)}" rx="${radius}" fill="${fill}"${stroke ? ` stroke="${stroke}"` : ''} ${attributes}/>`;
}

function line(x1, y1, x2, y2, stroke = BORDER, attributes = '') {
  return `<line x1="${round(x1)}" y1="${round(y1)}" x2="${round(x2)}" y2="${round(y2)}" stroke="${stroke}" ${attributes}/>`;
}

function colors(item, level = null) {
  return appearancePalette(item, level === null ? 'map' : 'score', level ?? 0);
}

function dateParts(date) {
  const pad = number => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function header(view, state, filterLabel, date) {
  const label = view === 'priority' ? t('THE BIG PICTURE', '纵览全局') : t('YOUR OWN COMPOSITION', '你的专属乐谱');
  const title = view === 'priority' ? t('Priority map', '优先级地图') : t('Find your frequency.', '找到自己的频率。');
  const subtitle = view === 'priority'
    ? t('Importance increases upward. Urgency increases to the right.', '越向上越重要，越向右越紧急。')
    : t('Mood: {mood}  ·  My frequency: Level {level}', '心情：{mood}  ·  我的频率：等级 {level}', { mood: state.mood?.label ? moodLabel(state.mood.label) : t('My rhythm', '我的节奏'), level: state.mood?.level || 1 });
  const subtitleLines = wrap(subtitle, WIDTH - 128, 17);
  const filterLines = filterLabel ? wrap(t('View: {filter}', '显示范围：{filter}', { filter: filterLabel }), WIDTH - 128, 14) : [];
  const subtitleExtra = (subtitleLines.length - 1) * 25;
  const height = 200 + subtitleExtra + filterLines.length * 22;
  const stamp = date.toLocaleString(getLocale(), { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });
  return {
    height,
    markup: text('cadence.', 64, 48, 26, '#365d48', 'font-weight="700"')
      + text(stamp, WIDTH - 64, 46, 14, MUTED, 'text-anchor="end"')
      + text(label, 64, 93, 14, MUTED, 'letter-spacing="1.8"')
      + text(title, 64, 144, 42, INK, 'font-family="Georgia,serif"')
      + lines(subtitleLines, 64, 177, 17, MUTED, 25)
      + (filterLines.length ? lines(filterLines, 64, 205 + subtitleExtra, 14, MUTED, 22) : ''),
  };
}

function cardTypography(item, width, scale = 1) {
  const padding = 16 * scale, labelSize = Math.max(14, 14 * scale), titleSize = Math.max(14, 17 * scale);
  const label = `${item.kind === 'business' ? t('BUSINESS', '事务') : t('MATTER', '生活')}${item.completed ? t(' · COMPLETE', ' · 已完成') : ''}`;
  const labelLines = wrap(label, width - padding * 2, labelSize);
  const labelLineHeight = Math.max(18, 20 * scale);
  const titleY = Math.max(57 * scale, 27 * scale + labelSize + 12 * scale) + (labelLines.length - 1) * labelLineHeight;
  return { padding, labelSize, titleSize, labelLines, labelLineHeight, titleY };
}

function itemCard(item, x, y, width, height, titleLines, palette, extra = '', scale = 1) {
  const { padding, labelSize, titleSize, labelLines, labelLineHeight, titleY } = cardTypography(item, width, scale);
  return `<g data-item-id="${xml(item.id)}" data-opacity="${palette.fillOpacity}" data-map-scale="${scale}" ${extra}><title>${xml(item.title)}</title>`
    + rect(x, y, width, height, palette.background, palette.border, 12 * scale, `fill-opacity="${palette.fillOpacity}"`)
    + lines(labelLines, x + padding, y + 27 * scale, labelSize, palette.foreground, labelLineHeight, 'letter-spacing="0.4"')
    + lines(titleLines, x + padding, y + titleY, titleSize, palette.foreground, Math.max(22, 25 * scale), `font-weight="500"${item.completed ? ' text-decoration="line-through"' : ''}`)
    + '</g>';
}

function priorityMarkup(items, top) {
  const plot = { x: 106, y: top + 26, width: 1270, height: 760 };
  const halfWidth = plot.width / 2, halfHeight = plot.height / 2;
  const quadrants = [
    [0, 0, '#f6f6ed', '02', t('Plan with care', '从容规划'), t('Important, less urgent', '重要，但不紧急')],
    [1, 0, '#faf1e5', '01', t('Make it happen', '现在行动'), t('Important & urgent', '重要且紧急')],
    [0, 1, '#f5f6f1', '04', t('Leave some space', '留些余地'), t('Less important, less urgent', '不太重要，也不紧急')],
    [1, 1, '#f8f3ec', '03', t('Keep it simple', '简单处理'), t('Urgent, less important', '紧急，但不太重要')],
  ];
  let markup = `<defs><clipPath id="map-clip">${rect(plot.x, plot.y, plot.width, plot.height, '#fff', '', 14)}</clipPath><pattern id="map-dots" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="0.8" fill="#d5dbc9"/></pattern></defs>`;
  markup += `<g data-board="priority" data-plot-x="${plot.x}" data-plot-y="${plot.y}" data-plot-width="${plot.width}" data-plot-height="${plot.height}">`;
  markup += '<g clip-path="url(#map-clip)">';
  for (const [col, row, fill] of quadrants) markup += rect(plot.x + col * halfWidth, plot.y + row * halfHeight, halfWidth, halfHeight, fill, '', 0);
  markup += rect(plot.x, plot.y, plot.width, plot.height, 'url(#map-dots)', '', 0) + '</g>';
  markup += rect(plot.x, plot.y, plot.width, plot.height, 'none', BORDER, 14);
  markup += line(plot.x + halfWidth, plot.y, plot.x + halfWidth, plot.y + plot.height, '#b6c2a9', 'stroke-dasharray="5 5"');
  markup += line(plot.x, plot.y + halfHeight, plot.x + plot.width, plot.y + halfHeight, '#b6c2a9', 'stroke-dasharray="5 5"');
  for (const [col, row, , number, title, subtitle] of quadrants) {
    const x = plot.x + col * halfWidth, y = plot.y + row * halfHeight;
    markup += text(number, x + halfWidth - 24, y + 31, 14, MUTED, 'text-anchor="end"');
    markup += text(title, x + 24, y + 43, 23, col ? '#967247' : '#637a52', 'font-family="Georgia,serif"');
    markup += text(subtitle, x + 24, y + 70, 14, MUTED);
  }
  for (const item of items) {
    const scale = clamp(Number.isFinite(item.mapScale) ? item.mapScale : 1, 0.75, 1.5);
    const cardWidth = 240 * scale;
    const { titleSize, titleY } = cardTypography(item, cardWidth, scale);
    const titleLines = wrap(item.title, cardWidth - 32 * scale, titleSize);
    const cardHeight = Math.max(104 * scale, titleY + (titleLines.length - 1) * Math.max(22, 25 * scale) + 16 * scale + titleSize * 0.3);
    const urgency = coordinate(item.priority.x), importance = coordinate(item.priority.y);
    const anchorX = plot.x + plot.width * urgency / 100;
    const anchorY = plot.y + plot.height * (1 - importance / 100);
    const x = clamp(anchorX - cardWidth / 2, plot.x + 7, plot.x + plot.width - cardWidth - 7);
    const y = clamp(anchorY - cardHeight / 2, plot.y + 7, plot.y + plot.height - cardHeight - 7);
    markup += itemCard(item, x, y, cardWidth, cardHeight, titleLines, colors(item), `data-urgency="${urgency}" data-importance="${importance}" data-anchor-x="${round(anchorX)}" data-anchor-y="${round(anchorY)}"`, scale);
  }
  if (!items.length) {
    markup += text(t('A little space for what comes next.', '为接下来的事留一点空间。'), plot.x + halfWidth, plot.y + halfHeight - 15, 24, MUTED, 'text-anchor="middle"');
    markup += text(t('No placed items in this view.', '当前视图中还没有放置事项。'), plot.x + halfWidth, plot.y + halfHeight + 21, 17, MUTED, 'text-anchor="middle"');
  }
  markup += text(t('IMPORTANCE →', '重要程度 →'), 53, plot.y + halfHeight, 15, MUTED, `text-anchor="middle" transform="rotate(-90 53 ${plot.y + halfHeight})" letter-spacing="1.4"`);
  markup += text(t('LESS URGENT', '较不紧急'), plot.x, plot.y + plot.height + 38, 14, MUTED);
  markup += text(t('URGENCY →', '紧急程度 →'), plot.x + halfWidth, plot.y + plot.height + 38, 15, MUTED, 'text-anchor="middle" letter-spacing="1.4"');
  markup += text(t('MORE URGENT', '更加紧急'), plot.x + plot.width, plot.y + plot.height + 38, 14, MUTED, 'text-anchor="end"');
  markup += '</g>';
  return { markup, bottom: plot.y + plot.height + 66 };
}

function compositionMarkup(items, state, top) {
  const count = state.settings.levelCount;
  const cardWidth = 240, laneX = 344, laneWidth = WIDTH - laneX - 74;
  let markup = '<g data-board="strings">', y = top + 16;
  for (let level = count; level >= 1; level--) {
    const tracks = [];
    const levelItems = items.filter(item => item.level === level);
    const description = state.settings.levelDescriptions[level - 1] || (state.mood?.level === level ? t('Your current frequency', '你当前的频率') : t('Your own meaning', '含义由你定义'));
    const descriptionLines = wrap(description, 178, 14);
    for (const item of levelItems) {
      const titleLines = wrap(item.title, cardWidth - 32, 17);
      const height = Math.max(104, 76 + (titleLines.length - 1) * 25);
      const x = clamp(laneX + laneWidth * coordinate(item.scoreX) / 100 - cardWidth / 2, laneX + 5, laneX + laneWidth - cardWidth - 5);
      let index = 0;
      while (tracks[index]?.some(card => x < card.x + cardWidth + 16 && x + cardWidth + 16 > card.x)) index++;
      (tracks[index] ||= []).push({ item, x, height, titleLines });
    }
    const heights = tracks.length ? tracks.map(track => Math.max(104, ...track.map(card => card.height))) : [104];
    const trackHeight = heights.reduce((sum, height) => sum + height, 0) + (heights.length - 1) * 16;
    const rowHeight = Math.max(152, trackHeight + 36, 94 + descriptionLines.length * 21);
    const current = state.mood?.level === level;
    markup += `<g data-level="${level}" data-row-y="${y}" data-row-height="${rowHeight}">`;
    if (current) markup += rect(64, y, WIDTH - 128, rowHeight, '#f0f4e9', '#dfe7d5', 14);
    markup += text(String(level).padStart(2, '0'), 86, y + 53, 32, '#82966e', 'font-family="Georgia,serif" font-style="italic"');
    markup += text(t('String Frequency', '弦频'), 143, y + 35, 14, MUTED);
    markup += text(t('Level {level}', '等级 {level}', { level }), 143, y + 61, 18, '#526d3e', 'font-weight="600"');
    markup += lines(descriptionLines, 143, y + 88, 14, MUTED, 21);
    let trackY = y + (rowHeight - trackHeight) / 2;
    heights.forEach((height, index) => {
      const center = trackY + height / 2;
      for (let staff = -2; staff <= 2; staff++) markup += line(laneX, center + staff * 13, laneX + laneWidth, center + staff * 13, '#d4deca');
      for (const card of tracks[index] || []) {
        const cardY = trackY + (height - card.height) / 2;
        markup += itemCard(card.item, card.x, cardY, cardWidth, card.height, card.titleLines, colors(card.item, count - level + 1), `data-frequency="${level}" data-score-x="${coordinate(card.item.scoreX)}"`);
      }
      trackY += height + 16;
    });
    markup += '</g>';
    y += rowHeight + 12;
  }
  return { markup: markup + '</g>', bottom: y + 12 };
}

/** Render a portable image of the requested board without changing any saved data. */
export function buildSnapshot({ view, state, items = state?.items, filterLabel = '', createdAt = new Date() } = {}) {
  if (!['priority', 'strings'].includes(view)) throw new Error(t("Choose the priority map or composition to save a snapshot.", "请选择优先级地图或乐谱来保存快照。"));
  if (!state || !Array.isArray(items)) throw new Error(t("The board is not ready for a snapshot.", "面板尚未准备好，请稍后重试。"));
  const date = createdAt instanceof Date ? new Date(createdAt) : new Date(createdAt);
  if (!Number.isFinite(date.getTime())) throw new Error(t("The snapshot date is invalid.", "快照日期无效。"));
  if (view === 'strings' && (!Number.isInteger(state.settings?.levelCount) || state.settings.levelCount < 1 || state.settings.levelCount > 12 || !Array.isArray(state.settings.levelDescriptions))) {
    throw new Error(t("The composition has an invalid frequency scale.", "乐谱中的频率等级设置无效。"));
  }
  const selected = view === 'priority'
    ? items.filter(item => item.priority !== null && item.priority !== undefined)
    : items.filter(item => item.kind === 'matter' && item.level >= 1 && item.level <= state.settings.levelCount);
  const heading = header(view, state, filterLabel, date);
  const board = view === 'priority' ? priorityMarkup(selected, heading.height) : compositionMarkup(selected, state, heading.height);
  const height = Math.ceil(board.bottom + 85);
  const name = view === 'priority' ? 'priority-map' : 'composition';
  const title = view === 'priority' ? t("Cadence priority map snapshot", "Cadence 优先级地图快照") : t("Cadence composition snapshot", "Cadence 乐谱快照");
  const subtitle = t(selected.length === 1 ? '{count} item' : '{count} items', '{count} 个事项', { count: selected.length }) + ' · ' + (view === 'strings' ? t('All frequency levels included', '包含全部频率等级') : t('Your collection is kept separately', '收藏中的事项单独保留'));
  const savedLabel = t('Saved {date}.', '保存时间：{date}。', { date: date.toISOString() });
  const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" lang="${getLocale()}" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" role="img" aria-labelledby="snapshot-title snapshot-desc" data-view="${view}" data-created-at="${date.toISOString()}"><title id="snapshot-title">${xml(title)}</title><desc id="snapshot-desc">${xml(subtitle)}. ${xml(savedLabel)}${filterLabel ? ` ${xml(filterLabel)}.` : ''}</desc><style>text{font-family:Arial,Helvetica,'Microsoft YaHei','PingFang SC',sans-serif}text[font-family]{font-family:Georgia,'Microsoft YaHei','PingFang SC',serif}</style>${rect(0, 0, WIDTH, height, BG, '', 0)}${rect(32, 16, WIDTH - 64, height - 32, PAPER, BORDER, 22)}${heading.markup}${board.markup}${line(64, board.bottom + 16, WIDTH - 64, board.bottom + 16)}${text(subtitle, 64, board.bottom + 48, 14, MUTED)}${text(t("A little structure. More room to be you.", "一点条理，更多自在。"), WIDTH - 64, board.bottom + 48, 14, MUTED, 'text-anchor="end"')}</svg>`;
  return { svg, width: WIDTH, height, filenameBase: `cadence-${name}-${dateParts(date)}` };
}

function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Save a PNG or editable vector SVG locally; no upload or third-party request. */
export async function downloadSnapshot({ format = 'png', ...options } = {}) {
  if (!['png', 'svg'].includes(format)) throw new Error(t("Choose PNG or SVG for your snapshot.", "请选择 PNG 或 SVG 格式。"));
  if (typeof document === 'undefined') throw new Error(t("Snapshot downloads need a browser.", "请在浏览器中下载快照。"));
  const snapshot = buildSnapshot(options);
  const filename = `${snapshot.filenameBase}.${format}`;
  const svgBlob = new Blob([snapshot.svg], { type: 'image/svg+xml;charset=utf-8' });
  if (format === 'svg') {
    saveBlob(svgBlob, filename);
    return { filename, width: snapshot.width, height: snapshot.height };
  }
  const scale = Math.min(2, 16384 / snapshot.width, 16384 / snapshot.height, Math.sqrt(24_000_000 / (snapshot.width * snapshot.height)));
  if (scale < 1) throw new Error(t("This board is too large for a readable PNG. Save it as SVG, or filter the items first.", "此面板过大，无法生成清晰的 PNG。请保存为 SVG，或先筛选事项。"));
  const width = Math.floor(snapshot.width * scale), height = Math.floor(snapshot.height * scale);
  const svgUrl = URL.createObjectURL(svgBlob);
  try {
    const image = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error(t("Your browser could not render this PNG. Save the snapshot as SVG instead.", "浏览器无法生成此 PNG，请保存为 SVG。")));
      image.src = svgUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error(t("Your browser cannot create this PNG. Save the snapshot as SVG instead.", "浏览器无法创建此 PNG，请保存为 SVG。"));
    context.fillStyle = BG;
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const png = await new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error(t("The PNG could not be saved. Try SVG instead.", "无法保存 PNG，请尝试 SVG。"))), 'image/png'));
    saveBlob(png, filename);
    return { filename, width, height };
  } catch (error) {
    if (error instanceof Error && /SVG|snapshot|PNG/.test(error.message)) throw error;
    throw new Error(t("The PNG could not be saved in this browser. Try SVG instead.", "此浏览器无法保存 PNG，请尝试 SVG。"));
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}
