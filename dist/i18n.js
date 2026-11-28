// Interface language is a device preference, separate from editable workspace data.
const STORAGE_KEY = 'cadence.language';
export const LANGUAGES = Object.freeze(['en', 'zh-CN']);
let language = 'en';
try {
  const saved = globalThis.localStorage?.getItem(STORAGE_KEY);
  if (LANGUAGES.includes(saved)) language = saved;
} catch { /* A blocked storage API must not prevent the workspace opening. */ }

export function getLanguage() { return language; }
export function getLocale() { return language; }

/** Translate only app-owned copy. Escape interpolated user text at its HTML boundary. */
export function t(english, chinese, values = {}) {
  const template = language === 'zh-CN' && typeof chinese === 'string' ? chinese : english;
  return String(template).replace(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/g, (match, key) =>
    Object.hasOwn(values, key) ? String(values[key]) : match);
}

const moods = Object.freeze({ Focused: '专注', Calm: '平静', Creative: '充满创意', Restless: '心绪不宁', 'Low energy': '有些疲惫', Bright: '心情明朗' });
export function moodLabel(label) {
  return language === 'zh-CN' && Object.hasOwn(moods, label) ? moods[label] : label;
}

function updateDocumentLanguage() {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = language;
  document.title = t('Cadence — Find your own rhythm', 'Cadence — 找到自己的节奏');
  document.querySelector('meta[name="description"]')?.setAttribute('content', t(
    'Find your own rhythm. A personal priority map, mood and frequency board, focus timer, checklist, and life progress grid.',
    '找到自己的节奏。用优先级地图、心情与频率乐谱、专注计时器、行动清单和人生进度图，安排属于你的生活。'));
  document.querySelector('#modal')?.setAttribute('aria-label', t('Cadence dialog', 'Cadence 对话框'));
}

/** Apply immediately even if storage is blocked; report whether persistence succeeded. */
export function setLanguage(next) {
  if (!LANGUAGES.includes(next)) return false;
  language = next;
  updateDocumentLanguage();
  try {
    if (!globalThis.localStorage) return false;
    globalThis.localStorage.setItem(STORAGE_KEY, next);
    return true;
  } catch { return false; }
}

updateDocumentLanguage();
