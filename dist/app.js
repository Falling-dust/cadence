import { startReminders } from './focus-reminders.js';
import { getState, update, subscribe, exportData, importData, resetData, getStorageStatus } from './store.js';
import { renderFocus, bindFocus, setFocusDraftTitle } from './focus.js';
import { ITEM_PALETTE, itemColors, itemAppearanceStyle } from './colors.js';
import { downloadSnapshot } from './snapshots.js';
import { t, getLanguage, setLanguage, getLocale, moodLabel } from './i18n.js';
import { layoutMapCards } from './layout.js';
import { createMapPreview, mapPoint } from './map-preview.js';
import { createScorePreview, layoutScoreLane, scorePosition } from './score-preview.js';
import { dragScrollIntent, scrollDragStep } from './drag-scroll.js';
import { renderLife, bindLife } from './life.js';
import { renderChecklist, bindChecklist } from './checklist.js';

const app = document.querySelector('#app');
const modal = document.querySelector('#modal');
const views = ['priority', 'strings', 'focus', 'checklist', 'life'];
function readView() {
  const hash = location.hash.slice(1);
  if (!hash.startsWith('focus?')) return hash;
  // Page titles stay in a fragment: no title or URL is sent to the site host.
  const title = new URLSearchParams(hash.slice(6)).get('title');
  if (title && !getState().timer) setFocusDraftTitle(title.slice(0,180));
  history.replaceState(null, '', location.pathname + location.search + '#focus');
  return 'focus';
}
const firstView = readView();
let view = views.includes(firstView) ? firstView : 'priority';
let filter = 'all';
let search = '';
let matchingOnly = false;
let showCompleted = false;
let cleanupView;
let toastTimeout;
let ignoreClickUntil = 0;

export const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const paths = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  strings: '<path d="M3 6h18M3 12h18M3 18h18"/><circle cx="8" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="10" cy="18" r="2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  life: '<path d="M6 3h12M6 21h12M7 3v3c0 3 3 4 5 6-2 2-5 3-5 6v3m10 0v-3c0-3-3-4-5-6 2-2 5-3 5-6V3"/><path d="M9 18h6"/>',
  print: '<path d="M7 8V3h10v5M7 17H4V9h16v8h-3"/><path d="M7 14h10v7H7zM16 11h1"/>',
  checklist: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m6 9 1.5 1.5L10 8m2 1h5M6.5 15h2m3.5 0h5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  flag: '<path d="M5 21V4m0 1c5-4 9 4 15 0l-2 5 2 4c-6 4-10-4-15 0"/>',
  pencil: '<path d="m15 5 4 4M4 20l5-1 11-11a2.8 2.8 0 0 0-4-4L5 15z"/>',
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
    action.type = 'button'; action.textContent = actionLabel || t("Undo", "撤销");
    action.dataset.toastAction = 'true';
    action.addEventListener('click', () => { clearTimeout(toastTimeout); el.classList.remove('visible'); onAction(); });
    el.append(action);
  }
  el.classList.add('visible');
  clearTimeout(toastTimeout); toastTimeout = setTimeout(() => el.classList.remove('visible'), duration);
}
function levelName(n) { return t('String Frequency Level {n}', '弦频等级 {n}', { n }); }
function kindLabel(kind) { return kind === 'business' ? t('Business', '事务') : t('Matter', '生活'); }
function colorLabel(name) { return t(name, { Sage: '鼠尾草绿', Peach: '蜜桃色', Sky: '天空蓝', Lavender: '薰衣草紫', Honey: '蜂蜜色', Rose: '玫瑰色', Evergreen: '常青绿', Slate: '石板灰' }[name]); }
function levelOptions(state, selected) { return Array.from({ length: state.settings.levelCount }, (_, i) => `<option value="${i + 1}" ${i + 1 === selected ? 'selected' : ''}>${levelName(i + 1)}${state.settings.levelDescriptions[i] ? ` · ${escape(state.settings.levelDescriptions[i])}` : ''}</option>`).join(''); }
function visibleItems(state) { return state.items.filter(i => (showCompleted || !i.completed) && (view !== 'strings' || i.kind === 'matter') && (view === 'strings' || filter === 'all' || i.kind === filter) && i.title.toLowerCase().includes(search.toLowerCase())); }

function header(state) {
  const saved = getStorageStatus().ok;
  return `<header class="topbar"><a class="brand" href="#priority" aria-label="${t("Cadence home", "Cadence 首页")}"><span class="brand-symbol"><i></i><i></i><i></i><i></i></span><span>cadence<span class="brand-dot">.</span></span></a>
    <nav class="main-nav" aria-label="${t("Workspace modules", "工作空间模块")}">${[['priority', 'grid', t("Priority map", "优先级地图")], ['strings', 'strings', t("Mood & strings", "心情与弦频")], ['focus', 'clock', t("Focus timer", "专注计时")], ['checklist', 'checklist', t("Checklist", "行动清单")], ['life', 'life', t("Life progress", "人生进度")]].map(([id, glyph, title]) => `<button data-view="${id}" data-testid="nav-${id}" class="nav-item ${view === id ? 'active' : ''}" ${view === id ? 'aria-current="page"' : ''}>${icon(glyph)}<span>${title}</span>${id === 'focus' && state.timer ? '<span class="live-dot"></span>' : ''}</button>`).join('')}</nav>
    <div class="topbar-end"><div class="language-switch" role="group" aria-label="${t('Interface language', '界面语言')}">${[['en', 'English'], ['zh-CN', '简体中文']].map(([code, label]) => `<button type="button" class="language-option" data-language="${code}" lang="${code}" aria-pressed="${getLanguage() === code}">${label}</button>`).join('')}</div><span class="local-status" title="${t("Your data is stored in this browser. Export a backup in Settings.", "数据保存在此浏览器中。可在设置中导出备份。")}"><span></span> ${saved ? t("Saved on this device", "已保存到此设备") : t("Unsaved · export a backup", "尚未保存 · 请导出备份")}</span><button class="avatar" data-action="settings" aria-label="${t("Open workspace settings", "打开工作空间设置")}">${icon('settings')}</button></div></header>`;
}
function moodPanel(state) {
  return `<section class="mood-panel"><div class="section-label">${t("A MOMENT FOR YOU", "留一点时间给自己")} <span class="small-spark">✧</span></div><h2>${t("How are you feeling?", "你现在心情如何？")}</h2><button class="mood-choice" data-action="mood"><span class="mood-face">${moodFace(state.mood.label)}</span><span><strong>${escape(moodLabel(state.mood.label))}</strong><small>${t("My frequency · Level {n}", "我的频率 · 等级 {n}", { n: state.mood.level })}</small></span>${icon('chevron')}</button><p>${t("Your rhythm, your rules.", "你的节奏，由你做主。")}</p></section>`;
}
function moodFace(label) { return ({ Focused: '◉', Calm: '☁', Creative: '✧', Restless: '≈', 'Low energy': '☾', Bright: '☀' })[label] || '◌'; }
function libraryCard(item) {
  const placed = view === 'priority' && !!item.priority;
  return `<button style="${itemAppearanceStyle(item, 'library', 0, placed)}" class="library-card appearance-card ${item.color ? 'has-custom-color' : ''} ${item.kind} ${placed ? 'is-placed' : ''} ${item.completed ? 'is-complete' : ''}" data-drag-id="${escape(item.id)}" data-item-id="${escape(item.id)}" data-edit="${escape(item.id)}" aria-label="${escape(t("Edit {title}{placed}", "编辑{title}{placed}", { title: item.title, placed: placed ? t(", on the map", "，已放入地图") : "" }))}"><span class="item-type-icon">${icon(item.kind)}</span><span class="library-card-text"><strong>${escape(item.title)}</strong><small>${item.completed ? t("Completed", "已完成") : view === 'strings' ? `${t("Level {n}", "等级 {n}", { n: item.level })}${getState().settings.levelDescriptions[item.level - 1] ? ' · ' + escape(getState().settings.levelDescriptions[item.level - 1]) : ''}` : placed ? t("On your map", "已放入地图") : item.kind === 'business' ? t("Business", "事务") : t("Matter", "生活")}</small></span><span class="card-grip">${icon(placed ? 'check' : 'grip')}</span></button>`;
}
function library(state) {
  const items = visibleItems(state);
  return `<aside class="sidebar">${view === 'priority' ? moodPanel(state) : ''}<section class="library-panel" ${view === 'priority' ? `data-drop-collection aria-label="${t("Collection; drop mapped items here to remove their placement", "收藏；将地图中的事项拖到这里即可移除其地图位置")}"` : ''}><div class="library-heading"><h2>${view === 'priority' ? t("Your collection", "你的收藏") : t("Your matters", "你的生活事项")}</h2><span class="count-badge">${items.length}</span></div><p class="section-description">${view === 'priority' ? t("A home for everything on your mind.", "为心中每件事留个位置。") : t("Little things that fit your frequency.", "找到与你的频率相合的小事。")}</p><label class="search-box">${icon('search')}<input id="search" type="search" placeholder="${t("Find an item…", "查找事项…")}" aria-label="${t("Search items", "搜索事项")}" value="${escape(search)}"></label>
      ${view === 'priority' ? `<div class="filter-tabs" role="group" aria-label="${t("Filter by kind", "按类型筛选")}">${[['all', t("All", "全部")], ['business', t("Business", "事务")], ['matter', t("Matter", "生活")]].map(([id, text]) => `<button data-filter="${id}" class="${filter === id ? 'active' : ''}" aria-pressed="${filter === id}">${text}</button>`).join('')}</div>` : '<div class="shared-note">' + icon('matter') + ` ${t("Shared with your priority map", "与优先级地图共享")}</div>`}
      <div class="library-items">${items.length ? items.map(libraryCard).join('') : `<div class="empty-state compact">${t("A little space for something new.", "为新事物留一点空间。")}<br>${t("Add an item to get started.", "添加一个事项，开始吧。")}</div>`}</div><button class="add-item" data-action="add" data-testid="add-item">${icon('plus')} ${view === 'strings' ? t("Add a matter", "添加生活事项") : t("Add an item", "添加事项")}</button><label class="completed-toggle"><input id="show-completed" type="checkbox" ${showCompleted ? 'checked' : ''}> ${t("Show completed", "显示已完成")}</label>${view === 'priority' ? `<p class="collection-return-hint">${icon('arrow')} ${t("Drag a mapped item back here to keep it in your collection.", "将地图中的事项拖回这里，保留在收藏中。")}</p>` : ''}</section><div class="sidebar-note">${icon('info')}<p>${view === 'priority' ? t("Drag an item onto the map. Its place in your collection is always kept.", "将事项拖入地图。收藏中的原事项始终保留。") : t("Each matter is a note. Give it a level, then arrange it on your score.", "每件生活事项都是一个音符。为它选择等级，再放到乐谱中。")}</p></div></aside>`;
}
function mapCard(item) {
  return `<div class="map-entry" style="--x:${item.priority.x}%;--y:${100 - item.priority.y}%;${itemAppearanceStyle(item, 'map')}"><button class="map-card appearance-card ${item.color ? 'has-custom-color' : ''} ${item.kind} ${item.completed ? 'is-complete' : ''}" style="${itemAppearanceStyle(item, 'map')}" data-item-id="${escape(item.id)}" data-drag-id="${escape(item.id)}" data-edit="${escape(item.id)}" data-location="map" aria-label="${escape(t("{title}, importance {importance}, urgency {urgency}. Enter to edit, arrow keys to move, Delete to remove from map only.", "{title}，重要性 {importance}，紧急性 {urgency}。按回车编辑，方向键移动，Delete 仅移除地图位置。", { title: item.title, importance: Math.round(item.priority.y), urgency: Math.round(item.priority.x) }))}"><span class="map-card-kind">${icon(item.kind)} ${item.kind === 'business' ? t("Business", "事务") : t("Matter", "生活")}</span><strong>${escape(item.title)}</strong></button><button class="map-remove" data-unplace="${escape(item.id)}" title="${t("Remove from map; keep in collection", "从地图移除；保留在收藏中")}" aria-label="${escape(t("Remove {title} from map; keep in collection", "将{title}从地图移除；保留在收藏中", { title: item.title }))}">${icon('close')}</button></div>`;
}
function priorityBoard(state) {
  const items = visibleItems(state).filter(i => i.priority);
  return `<section class="board-panel"><div class="board-heading"><div><div class="section-label">${t("THE BIG PICTURE", "一览全局")}</div><h2>${t("A little perspective.", "换个角度看全局。")}</h2></div><div class="board-tools"><button class="button secondary snapshot-button" data-action="snapshot" data-testid="priority-snapshot">${icon('download')} ${t("Snapshot", "快照")}</button><button class="text-button" data-action="guide">${icon('info')} ${t("How it works", "使用方法")}</button></div></div><div class="matrix-wrap"><div class="axis-label axis-y">${t("IMPORTANCE", "重要性")} ${icon('arrow')}</div><div class="matrix" data-testid="priority-board" aria-label="${t("Priority coordinate map, importance increases upward, urgency increases rightward", "优先级坐标图，越往上越重要，越往右越紧急")}"><div class="quadrant q-plan"><span class="quadrant-number">02</span><span>${t("Plan with care", "从容规划")}</span><small>${t("Important, less urgent", "重要，不太紧急")}</small></div><div class="quadrant q-do"><span class="quadrant-number">01</span><span>${t("Make it happen", "立即行动")}</span><small>${t("Important & urgent", "重要且紧急")}</small></div><div class="quadrant q-later"><span class="quadrant-number">04</span><span>${t("Leave some space", "留些空间")}</span><small>${t("Less important, less urgent", "不太重要，也不太紧急")}</small></div><div class="quadrant q-quick"><span class="quadrant-number">03</span><span>${t("Keep it simple", "简单处理")}</span><small>${t("Urgent, less important", "紧急，不太重要")}</small></div><div class="crosshair"></div>${items.map(mapCard).join('')}${!items.length ? '<div class="map-empty">' + icon('plus') + `<strong>${t("Give your thoughts a place.", "为想法找到位置。")}</strong><span>${t("Drag an item here, or open one to set its coordinates.", "将事项拖到这里，或打开事项设置坐标。")}</span></div>` : ''}</div><div class="axis-label axis-x"><span>${t("LESS URGENT", "较不紧急")}</span><strong>${t("URGENCY", "紧急性")} ${icon('arrow')}</strong><span>${t("MORE URGENT", "更加紧急")}</span></div></div><div class="board-footer"><div class="legend"><span><i class="dot business-dot"></i>${t("Business", "事务")}</span><span><i class="dot matter-dot"></i>${t("Matter", "生活")}</span></div><span>${icon('grip')} ${t("Drag to preview · Release to place", "拖动预览 · 松开放置")}</span></div></section>`;
}
function scoreNote(i, levelCount) {
  const level = i.level;
  return `<button class="score-card appearance-card ${i.color ? 'has-custom-color' : ''} ${i.completed ? 'is-complete' : ''}" data-edit="${escape(i.id)}" data-item-id="${escape(i.id)}" data-drag-id="${escape(i.id)}" data-location="score" style="--x:${i.scoreX}%;${itemAppearanceStyle(i, 'score', levelCount - level + 1)}" aria-label="${escape(t("{title}, {level}. Enter to edit, arrow keys to move.", "{title}，{level}。按回车编辑，方向键移动。", { title: i.title, level: levelName(level) }))}"><span class="note-symbol">♪</span><span>${escape(i.title)}</span></button>`;
}

function scoreBoard(state) {
  const items = visibleItems(state).filter(i => !matchingOnly || i.level === state.mood.level);
  const levels = Array.from({ length: state.settings.levelCount }, (_, i) => state.settings.levelCount - i);
  return `<section class="board-panel score-panel"><div class="board-heading"><div><div class="section-label">${t("YOUR OWN COMPOSITION", "谱写自己的乐章")}</div><h2>${t("Find your frequency.", "找到你的频率。")}</h2></div><div class="board-tools"><button class="button secondary snapshot-button" data-action="snapshot" data-testid="strings-snapshot">${icon('download')} ${t("Snapshot", "快照")}</button><button class="text-button" data-action="levels">${icon('settings')} ${t("Tune your levels", "调整频率等级")}</button></div></div><div class="score-toolbar"><span class="frequency-pill">${icon('spark')} ${escape(moodLabel(state.mood.label))} · ${t("Level {n}", "等级 {n}", { n: state.mood.level })}</span><label class="match-toggle"><input type="checkbox" id="match-only" ${matchingOnly ? 'checked' : ''}> ${t("My frequency only", "只显示我的频率")}</label></div><div class="score-scroll" data-testid="score-board">${levels.map(level => `<div class="score-row ${level === state.mood.level ? 'is-current' : ''}"><div class="score-level-label"><span class="level-number">${String(level).padStart(2, '0')}</span><div><strong>${t("String Frequency", "弦频")}</strong><span>${t("Level {n}", "等级 {n}", { n: level })}</span><small>${escape(state.settings.levelDescriptions[level - 1] || (level === state.mood.level ? t("Your current frequency", "你当前的频率") : t("Your own meaning", "由你赋予含义")))}</small></div></div><div class="score-lane" data-level="${level}" aria-label="${levelName(level)}"><div class="staff-lines"></div>${items.filter(i => i.level === level).map(i => scoreNote(i, state.settings.levelCount)).join('')}</div></div>`).join('')}</div><div class="board-footer"><span>${icon('strings')} ${t("Higher levels sit higher on the score.", "等级越高，在乐谱中的位置越高。")}</span><span>${t("Drag to preview · Release to place", "拖动预览 · 松开放置")}</span></div></section>`;
}
function formatHeadingDate(date) {
  return new Intl.DateTimeFormat(getLocale(), { weekday: 'short', month: 'short', day: 'numeric' }).format(date);
}
function render() {
  const scoreScrollTop = app.querySelector('.score-scroll')?.scrollTop ?? 0;
  if (drag) endDrag({type:'cancel'});
  cleanupView?.(); cleanupView = null;
  const state = getState();
  const descriptions = { priority: [t("A little clarity. A little calm.", "多一点清晰，多一点从容。"), t("Make room for what matters.", "为重要的事留出空间。"), t("Bring your priorities into focus, at your own pace.", "按自己的节奏，理清轻重缓急。")], strings: [t("LESS PRESSURE. MORE HARMONY.", "少一点压力，多一点和谐。"), t("Move to your own rhythm.", "跟随自己的节奏。"), t("Let your mood meet the things you want to do.", "让心情遇见你想做的事。")], focus: [t("ONE THING AT A TIME.", "一次专注一件事。"), t("Give your time a little intention.", "让时间花得更有心意。"), t("Plan your work, track your hours, and turn them into client reports.", "规划工作、记录工时，并为客户生成报告。")], checklist: [t("DAILY & ONE-TIME", "每日与一次性活动"), t("Your checklist.", "我的行动清单"), t("Keep track of daily routines and things you only need to do once.", "记下每天的习惯和只需做一次的事，完成一项就勾选一项。")],
    life: ['', t("Life progress", "人生进度"), t("See the years you’ve lived and the days of this year on a single sheet.", "用一张纸，看看已经走过的岁月和今年的每一天。")] };
  const [eyebrow, title, subtitle] = descriptions[view];
  const status = getStorageStatus();
  const isBoard = view === 'priority' || view === 'strings';
  const newButton = isBoard ? `<button class="button primary" data-action="add">${icon('plus')} ${view === 'strings' ? t("New matter", "新建生活事项") : t("New item", "新建事项")}</button>`
    : view === 'checklist' ? `<button class="button primary" data-activity-add="daily">${icon('plus')} ${t('New activity', '新建活动')}</button>` : '';
  const focusCtx = { root: app, state, update, escape, icon, toast, openDialog, modal, dialogHeading, confirmDialog, render };
  const content = isBoard ? `<div class="workspace">${library(state)}${view === 'priority' ? priorityBoard(state) : scoreBoard(state)}</div>`
    : view === 'checklist' ? renderChecklist(state.checklist, { escape, icon })
    : view === 'life' ? renderLife(state, { escape, icon }) : renderFocus(focusCtx);
  app.innerHTML = `${header(state)}<main><section class="page-heading"><div>${eyebrow ? `<p class="eyebrow">${eyebrow}</p>` : ''}<h1>${title}</h1><p class="page-subtitle">${subtitle}</p></div><div class="page-heading-actions"><span class="today-label">${formatHeadingDate(new Date())}</span>${newButton}</div></section>${!status.ok ? `<div class="storage-warning" role="alert">${escape(t(status.message + " Export a backup from Settings to keep your work.", "无法读取或保存此设备上的数据。当前修改暂存在内存中；离开前请从设置中导出备份。"))}</div>` : ''}${content}<footer class="page-footer"><span><span class="mini-logo">〰</span> ${t("A little structure. More room to be you.", "一点条理，更多自在。")}</span><button class="text-button" data-action="settings">${t("Your data & preferences", "数据与偏好设置")} ${icon('arrow')}</button></footer></main>`;
  if (view === 'life') cleanupView = bindLife({ root: app, getState, update, render, toast, modal, openDialog, dialogHeading });
  if (view === 'focus') cleanupView = bindFocus(focusCtx);
  if (view === 'checklist') cleanupView = bindChecklist({ root: app, modal, openDialog, dialogHeading, confirmDialog, icon, escape, toast, formatDate: formatHeadingDate });
  if (view === 'strings') {
    layoutScoreCards();
    app.querySelector('.score-scroll').scrollTop = scoreScrollTop;
  }
  if (view === 'priority') layoutMapCards(app);
}
// Keep notes with the same position individually reachable, including narrow screens.
function layoutScoreCards() {
  app.querySelectorAll('.score-lane').forEach(layoutScoreLane);
}
window.addEventListener('resize', () => { if (view === 'strings') layoutScoreCards(); if (view === 'priority') layoutMapCards(app); });
document.fonts?.ready.then(() => { if (view === 'strings') layoutScoreCards(); if (view === 'priority') layoutMapCards(app); });
function openDialog(html) {
  modal.innerHTML = html;
  if (!modal.open) modal.showModal();
  modal.querySelector('[autofocus]')?.focus();
  modal.querySelectorAll('[data-close]').forEach(el => el.addEventListener('click', () => modal.close()));
}
function dialogHeading(kicker, title) { return `<div class="dialog-heading"><div><div class="section-label">${kicker}</div><h2>${title}</h2></div><button type="button" class="icon-button" data-close aria-label="${t("Close dialog", "关闭对话框")}">${icon('close')}</button></div>`; }

function itemDialog(id) {
  const state = getState();
  const item = state.items.find(i => i.id === id);
  const kind = item?.kind || (view === 'strings' ? 'matter' : 'business');
  openDialog(`${dialogHeading(item ? t("A LITTLE ADJUSTMENT", "微调一下") : t("MAKE A LITTLE SPACE", "留一点空间"), item ? t("Edit your item", "编辑事项") : t("What’s on your mind?", "你想做些什么？"))}<form id="item-form">${item?.priority ? `<section class="map-placement-notice"><div><strong>${t("On your priority map", "已放入优先级地图")}</strong><p>${t("Remove the placement and keep this item in your collection.", "移除地图位置，同时保留收藏中的事项。")}</p></div><button type="button" class="button secondary" id="remove-from-map" data-testid="remove-from-map">${t("Remove from map", "从地图移除")}</button></section>` : ''}<label class="field">${t("Title", "标题")}<input name="title" data-testid="item-title" required maxlength="120" placeholder="${t("Something you want to do…", "一件你想做的事…")}" value="${escape(item?.title || '')}" autofocus></label><div class="form-grid"><label class="field">${t("Kind", "类型")}<select name="kind" data-testid="item-kind"><option value="business" ${kind === 'business' ? 'selected' : ''}>${t("Business", "事务")}</option><option value="matter" ${kind === 'matter' ? 'selected' : ''}>${t("Matter", "生活")}</option></select></label><label class="field" id="level-field">${t("Your frequency", "你的频率")}<select name="level" data-testid="item-level">${levelOptions(state, item?.level || state.mood.level)}</select></label></div><p class="field-hint" id="matter-hint">${t("Matters appear in both your collection and your music score.", "生活事项会同时出现在收藏和乐谱中。")}</p>${colorControls(item || { kind })}<label class="field">${t("Notes", "备注")} <span class="optional">${t("optional", "选填")}</span><textarea name="notes" rows="2" maxlength="2000" placeholder="${t("A little context for your future self…", "为未来的自己留一点说明…")}">${escape(item?.notes || '')}</textarea></label><label class="check-field"><input type="checkbox" name="placed" ${item?.priority ? 'checked' : ''}> ${t("Place on the priority map", "放入优先级地图")}</label><div class="placement-fields" id="placement-fields"><label class="range-field">${t("Importance", "重要性")} <output id="importance-value">${item?.priority?.y ?? 60}</output><input name="importance" type="range" min="0" max="100" value="${item?.priority?.y ?? 60}"></label><label class="range-field">${t("Urgency", "紧急性")} <output id="urgency-value">${item?.priority?.x ?? 60}</output><input name="urgency" type="range" min="0" max="100" value="${item?.priority?.x ?? 60}"></label></div><label class="range-field" id="score-field">${t("Position on score", "乐谱中的位置")} <output id="score-value">${item?.scoreX ?? 40}</output><input name="scoreX" type="range" min="0" max="100" value="${item?.scoreX ?? 40}"></label>${item ? `<label class="check-field"><input name="completed" type="checkbox" ${item.completed ? 'checked' : ''}> ${t("Mark as completed", "标为已完成")}</label>` : ''}<div class="dialog-actions"><button type="button" class="button secondary" data-close>${t("Cancel", "取消")}</button><button type="submit" class="button primary" data-testid="save-item">${icon('check')} ${item ? t("Save changes", "保存修改") : t("Add item", "添加事项")}</button></div></form>${item ? `<div class="item-delete-zone"><p>${t("Deleting removes the item from your collection and both boards.", "删除会将事项从收藏和两个面板中移除。")}</p><button type="button" class="button danger subtle" id="delete-item">${t("Delete everywhere", "从所有位置删除")}</button></div>` : ''}`);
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
    if (!title) { form.elements.title.setCustomValidity(t("Please give your item a title.", "请为事项填写标题。")); form.elements.title.reportValidity(); form.elements.title.addEventListener('input', () => form.elements.title.setCustomValidity(''), { once: true }); return; }
    const changes = { title, color: values.get('selectedColor') || null, opacity: Number(values.get('opacity')) / 100, mapScale: Number(values.get('mapScale')) / 100, kind: values.get('kind'), notes: values.get('notes').trim(), level: Number(values.get('level')), priority: values.has('placed') ? { x: Number(values.get('urgency')), y: Number(values.get('importance')) } : null, scoreX: Number(values.get('scoreX')), completed: values.has('completed') };
    update(s => { if (item) Object.assign(s.items.find(i => i.id === id), changes); else s.items.push({ id: crypto.randomUUID(), createdAt: new Date().toISOString(), ...changes }); });
    modal.close(); toast(item ? t("Changes saved. Both boards are up to date.", "修改已保存，两个面板已同步。") : changes.kind === 'matter' ? t("Matter added to your collection and score.", "生活事项已添加到收藏和乐谱。") : t("A new item, a little more clarity.", "添加一件事，思路更清晰。"));
  });
  modal.querySelector('#remove-from-map')?.addEventListener('click', () => { modal.close(); removeFromMap(id); });
  modal.querySelector('#delete-item')?.addEventListener('click', () => confirmDialog(t("Delete this item everywhere?", "从所有位置删除此事项？"), t("This deletes the item from your collection, priority map, and composition. To keep it in your collection, cancel and use Remove from map. Recorded focus sessions will be kept.", "这会从收藏、优先级地图和乐谱中删除此事项。若要保留收藏中的事项，请取消并选择“从地图移除”。已记录的专注时段会保留。"), t("Delete everywhere", "从所有位置删除"), () => { update(s => { s.items = s.items.filter(i => i.id !== id); }); toast(t("Item deleted from your collection and both boards.", "事项已从收藏和两个面板中删除。")); }));
}

function savedColorMarkup(selected) {
  const saved = getState().settings.savedColors || [];
  return saved.length ? saved.map(entry => `<div class="saved-color"><button type="button" class="saved-color-choice" data-saved-color="${escape(entry.id)}" data-color="${entry.color}" style="--swatch:${entry.color};--swatch-fg:${itemColors(entry.color).foreground}" aria-label="${escape(t('Use {name}, {color}', '使用{name}，{color}', { name: entry.name, color: entry.color }))}" aria-pressed="${selected === entry.color}"><span class="saved-color-dot" aria-hidden="true"></span><span>${escape(entry.name)}</span></button><button type="button" class="saved-color-remove" data-remove-color="${escape(entry.id)}" aria-label="${escape(t('Remove {name} from saved colors', '从已保存颜色中移除{name}', { name: entry.name }))}" title="${t('Remove saved color; keep existing cards unchanged', '移除保存的颜色，已有卡片保持不变')}">${icon('close')}</button></div>`).join('') : `<p class="saved-colors-empty">${t('Save a color below to build your own palette.', '在下方保存颜色，创建自己的调色板。')}</p>`;
}

function colorControls(item) {
  const color = item.color || null;
  const opacity = Math.round((item.opacity ?? 1) * 100);
  const scale = Math.round((item.mapScale ?? 1) * 100);
  return `<fieldset class="color-control"><legend>${t('Card appearance', '卡片外观')}</legend><input type="hidden" name="selectedColor" value="${color || ''}">
    <div class="color-swatches" role="group" aria-label="${t('Choose an item color', '选择事项颜色')}"><button type="button" class="color-default" data-color-reset aria-pressed="${!color}">${t('Automatic', '自动')}</button>${ITEM_PALETTE.map(([name, value]) => `<button type="button" class="color-swatch" data-color="${value}" style="--swatch:${value};--swatch-fg:${itemColors(value).foreground}" aria-label="${escape(t('Use {name}', '使用{name}', { name: colorLabel(name) }))}" title="${colorLabel(name)}" aria-pressed="${color === value}"></button>`).join('')}</div>
    <h3 class="saved-colors-heading">${t('My saved colors', '我保存的颜色')}</h3><div class="saved-color-list" role="group" aria-label="${t('My saved colors', '我保存的颜色')}" data-testid="saved-colors">${savedColorMarkup(color)}</div>
    <div class="custom-color-fields"><label class="field">${t('Custom color', '自定义颜色')}<input name="color" data-testid="item-color" type="color" value="${color || '#325e4b'}"></label><label class="field">${t('Hex color', '十六进制颜色')}<input name="colorHex" data-testid="item-color-hex" type="text" placeholder="#325e4b" maxlength="7" pattern="#[0-9A-Fa-f]{6}" value="${color || ''}" spellcheck="false" autocomplete="off"></label></div>
    <div class="save-color-fields"><label class="field">${t('Color name', '颜色名称')} <span class="optional">${t('optional', '选填')}</span><input name="colorName" data-testid="color-name" maxlength="40" placeholder="${t('For example, Study blue', '例如：学习蓝')}"></label><button type="button" class="button secondary" data-testid="save-color">${icon('plus')} ${t('Save color', '保存颜色')}</button></div><p class="field-hint">${t('Saved colors are available for every item. Saving or removing a color takes effect immediately; existing cards keep their colors.', '保存的颜色可用于所有事项。保存和移除颜色会立即生效；已有卡片的颜色保持不变。')}</p>
    <div class="appearance-controls"><label class="range-field">${t('Background opacity', '背景不透明度')} <output id="opacity-value">${opacity}%</output><input name="opacity" data-testid="item-opacity" type="range" min="0" max="100" step="5" value="${opacity}"></label><p class="field-hint">${t('0% is transparent; 100% is solid. Text stays readable.', '0% 为透明，100% 为完全不透明。文字保持清晰可读。')}</p><label class="range-field">${t('Map card size', '地图卡片大小')} <output id="map-scale-value">${scale}%</output><input name="mapScale" data-testid="item-map-scale" type="range" min="75" max="150" step="5" value="${scale}"></label><p class="field-hint">${t('Changes this card on the priority map. Text keeps a readable minimum size.', '调整此卡片在优先级地图上的大小。文字始终保持可读的最小字号。')}</p><button type="button" class="text-button" data-reset-appearance>${t('Reset opacity & size', '重置不透明度和大小')}</button></div>
    <div class="appearance-preview" aria-label="${t('Card appearance preview', '卡片外观预览')}"><div class="color-preview preview-card appearance-card" data-testid="color-preview" style="${itemAppearanceStyle(item, 'map')}"><strong>${escape(item.title || 'Aa')}</strong><span>${color ? t('Your color, with readable text.', '使用你选择的颜色，文字依然清晰。') : t('Automatic colors follow the item type.', '根据事项类型自动配色。')}</span></div></div><p class="field-hint">${t('Color and opacity follow this item across both boards. Placed collection copies stay dim. Save the item to apply appearance changes.', '颜色和不透明度会应用到两个面板。已放入地图的事项在收藏中仍显示为暗色。保存事项后，外观修改才会生效。')}</p></fieldset>`;
}

function bindColorControls(form) {
  const selected = form.elements.selectedColor;
  const picker = form.elements.color;
  const hex = form.elements.colorHex;
  const opacity = form.elements.opacity;
  const mapScale = form.elements.mapScale;
  const refreshPreview = () => {
    const preview = form.querySelector('.color-preview');
    preview.setAttribute('style', itemAppearanceStyle({ color: selected.value || null, kind: form.elements.kind.value, opacity: Number(opacity.value) / 100, mapScale: Number(mapScale.value) / 100 }, 'map'));
    preview.querySelector('strong').textContent = form.elements.title.value || 'Aa';
    preview.querySelector('span').textContent = selected.value ? t('Your color, with readable text.', '使用你选择的颜色，文字依然清晰。') : t('Automatic colors follow the item type.', '根据事项类型自动配色。');
    form.querySelector('#opacity-value').textContent = `${opacity.value}%`;
    form.querySelector('#map-scale-value').textContent = `${mapScale.value}%`;
  };
  const setColor = value => {
    const color = value ? value.toLowerCase() : '';
    selected.value = color;
    hex.value = color;
    hex.setCustomValidity('');
    if (color) picker.value = color;
    form.querySelectorAll('[data-color]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.color === color)));
    form.querySelector('[data-color-reset]').setAttribute('aria-pressed', String(!color));
    refreshPreview();
  };
  const refreshSaved = () => { form.querySelector('.saved-color-list').innerHTML = savedColorMarkup(selected.value); };
  form.addEventListener('click', event => {
    const swatch = event.target.closest('[data-color]');
    if (swatch) { setColor(swatch.dataset.color); return; }
    if (event.target.closest('[data-color-reset]')) { setColor(''); return; }
    if (event.target.closest('[data-reset-appearance]')) { opacity.value = '100'; mapScale.value = '100'; refreshPreview(); return; }
    const remove = event.target.closest('[data-remove-color]');
    if (remove) {
      update(state => { state.settings.savedColors = (state.settings.savedColors || []).filter(entry => entry.id !== remove.dataset.removeColor); });
      refreshSaved();
      toast(t('Saved color removed. Existing cards keep their colors.', '已移除保存的颜色，已有卡片的颜色保持不变。'));
      form.querySelector('[data-testid="save-color"]').focus();
      return;
    }
    if (event.target.closest('[data-testid="save-color"]')) {
      if (!hex.checkValidity()) { hex.reportValidity(); return; }
      const color = selected.value || picker.value;
      const saved = getState().settings.savedColors || [];
      const existing = saved.find(entry => entry.color === color);
      if (existing) { setColor(color); toast(t('This color is already saved as {name}.', '此颜色已保存为{name}。', { name: existing.name })); return; }
      if (saved.length >= 32) { toast(t('You can save up to 32 colors. Remove one before adding another.', '最多可保存 32 种颜色。请先移除一种，再添加新颜色。')); return; }
      const name = form.elements.colorName.value.trim() || color;
      update(state => { (state.settings.savedColors ||= []).push({ id: crypto.randomUUID(), name, color }); });
      refreshSaved();
      setColor(color);
      form.elements.colorName.value = '';
      toast(t('Color saved to your palette.', '颜色已保存到你的调色板。'));
    }
  });
  form.addEventListener('input', event => { if (['opacity', 'mapScale', 'title'].includes(event.target.name)) refreshPreview(); });
  form.elements.kind.addEventListener('change', refreshPreview);
  picker.addEventListener('input', () => setColor(picker.value));
  hex.addEventListener('input', () => {
    if (!hex.value) { setColor(''); return; }
    if (/^#[0-9a-f]{6}$/i.test(hex.value)) setColor(hex.value);
    else hex.setCustomValidity(t("Use # followed by six hex digits, for example #325e4b.", "请输入 # 加六位十六进制数字，例如 #325e4b。"));
  });
  refreshPreview();
}

function confirmDialog(title, description, action, onConfirm) {
  openDialog(`${dialogHeading(t("JUST CHECKING", "请确认"), escape(title))}<p class="dialog-description">${escape(description)}</p><div class="dialog-actions"><button class="button secondary" data-close>${t("Cancel", "取消")}</button><button class="button primary" id="confirm-action">${escape(action)}</button></div>`);
  modal.querySelector('#confirm-action').addEventListener('click', () => { try { onConfirm(); modal.close(); } catch (error) { toast(t(error.message, "无法完成操作。请检查备份文件的数据是否有效，当前数据未被替换。")); } });
}


function placeOnMap(id, position) {
  const same = (a,b) => a?.x === b?.x && a?.y === b?.y;
  const current = getState().items.find(i => i.id === id);
  if (!current || same(current.priority,position)) return;
  let previous;
  update(s => {
    const item = s.items.find(i => i.id === id);
    if (!item) return;
    previous = item.priority; item.priority = position;
  });
  if (previous === undefined || same(previous,position)) return;
  const message = t('Urgency {x} · Importance {y}', '紧急性 {x} · 重要性 {y}', position);
  toast(message, {actionLabel:t('Undo','撤销'), duration:9000, onAction:() => {
    let restored = false;
    update(s => {
      const item = s.items.find(i => i.id === id);
      if (item && same(item.priority,position)) { item.priority = previous; restored = true; }
    });
    toast(restored
      ? previous ? t('Previous map position restored.','已恢复原来的地图位置。') : t('Placement undone. The item is still in your collection.','已撤销放置。事项仍在收藏中。')
      : t('The item changed; its current position was kept.','事项已变更，保留了当前的位置。'));
    if (restored) app.querySelector(`.${previous?'map':'library'}-card[data-item-id="${CSS.escape(id)}"]`)?.focus({preventScroll:true});
  }});
}

function placeOnScore(id, position) {
  const same = item => item?.kind === 'matter' && item.level === position.level && item.scoreX === position.scoreX;
  const current = getState().items.find(i => i.id === id);
  if (current?.kind !== 'matter' || same(current)) return;
  let previous;
  update(state => {
    const item = state.items.find(i => i.id === id);
    if (item?.kind !== 'matter' || position.level > state.settings.levelCount || same(item)) return;
    previous = {level:item.level, scoreX:item.scoreX};
    Object.assign(item, position);
  });
  if (!previous) return;
  let message = t('Level {level} · Position {scoreX}%', '等级 {level} · 位置 {scoreX}%', position);
  if (matchingOnly && position.level !== getState().mood.level) {
    message += t(' · Hidden by frequency filter', ' · 已被频率筛选隐藏');
  }
  toast(message, {actionLabel:t('Undo','撤销'), duration:9000, onAction:() => {
    let restored = false;
    update(state => {
      const item = state.items.find(i => i.id === id);
      if (same(item) && previous.level <= state.settings.levelCount) {
        Object.assign(item, previous);
        restored = true;
      }
    });
    toast(restored ? t('Previous score position restored.', '已恢复原来的乐谱位置。')
      : t('The score has changed. Its current placement was kept.', '乐谱已变更，保留了当前的位置。'));
    const selector = '[data-item-id="' + CSS.escape(id) + '"]';
    (app.querySelector('.score-card' + selector) ?? app.querySelector('.library-card' + selector))?.focus({preventScroll:true});
  }});
}

function removeFromMap(id) {
  const item = getState().items.find(entry => entry.id === id);
  if (!item?.priority) return;
  const previous = { ...item.priority };
  update(state => { state.items.find(entry => entry.id === id).priority = null; });
  toast(t("Removed from map. Still in your collection.", "已从地图移除，仍保留在收藏中。"), {
    actionLabel: t("Undo", "撤销"), duration: 12000,
    onAction: () => {
      const current = getState().items.find(entry => entry.id === id);
      if (!current) { toast(t("This item has since been deleted.", "此事项已被删除。")); return; }
      if (current.priority) { toast(t("This item already has a new map position.", "此事项已有新的地图位置。")); return; }
      update(state => { state.items.find(entry => entry.id === id).priority = previous; });
      toast(t("Map placement restored.", "已恢复地图位置。"));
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
  if (snapshotView === 'priority' && filter !== 'all') filters.push(t("{kind} only", "仅{kind}", { kind: kindLabel(filter) }));
  if (search) filters.push(t("Search: {search}", "搜索：{search}", { search }));
  if (snapshotView === 'strings' && matchingOnly) filters.push(t("Frequency Level {n} only", "仅频率等级 {n}", { n: state.mood.level }));
  filters.push(showCompleted ? t("Includes completed items", "包含已完成事项") : t("Active items", "未完成事项"));
  const filterLabel = filters.join(' · ');
  const options = { view: snapshotView, state, items, filterLabel, createdAt: new Date() };
  const label = snapshotView === 'priority' ? t("Priority map", "优先级地图") : t("Composition", "乐谱");
  openDialog(`${dialogHeading(t("KEEP A LITTLE PERSPECTIVE", "留住这一刻的全貌"), t("Save a snapshot.", "保存快照。"))}<p class="dialog-description">${snapshotView === 'priority' ? t("Download an image of your big picture to keep, print, or share.", "下载全局地图图片，用于保存、打印或分享。") : t("Download an image of your composition to keep, print, or share.", "下载乐谱图片，用于保存、打印或分享。")}</p><div class="snapshot-summary"><strong>${label} · ${t(items.length === 1 ? "{n} item" : "{n} items", "{n} 个事项", { n: items.length })}</strong><p>${escape(filterLabel)}</p>${snapshotView === 'strings' ? `<p>${t("All {n} frequency levels are included, even below the scroll area.", "包含全部 {n} 个频率等级，也包括滚动区域外的行。", { n: state.settings.levelCount })}</p>` : `<p>${t("Includes the map, axes, and current item placements.", "包含地图、坐标轴和当前的事项位置。")}</p>`}</div><p class="snapshot-note">${t("Your current filters apply. Colors, background opacity, map card size, and titles are included. Notes stay private. Snapshots are images; use Export backup in Settings to save editable data.", "快照使用当前筛选条件，包含颜色、背景不透明度、地图卡片大小和标题，不包含备注。快照是图片；如需保存可编辑数据，请在设置中导出备份。")}</p><div class="snapshot-formats"><button id="snapshot-png" class="button primary snapshot-format">${icon('download')} ${t("Download PNG", "下载 PNG")}</button><button id="snapshot-svg" class="button secondary snapshot-format">${icon('download')} ${t("Download SVG", "下载 SVG")}</button></div><p class="snapshot-note">${t("PNG is ready to share. SVG stays sharp at any size.", "PNG 方便分享，SVG 在任意尺寸下都保持清晰。")}</p><p class="snapshot-progress" role="status" aria-live="polite"></p>`);
  const progress = modal.querySelector('.snapshot-progress');
  const buttons = [...modal.querySelectorAll('.snapshot-format')];
  buttons.forEach(button => button.addEventListener('click', async () => {
    if (button.disabled) return;
    buttons.forEach(entry => { entry.disabled = true; });
    progress.classList.remove('is-error'); progress.textContent = t("Preparing your snapshot…", "正在准备快照…");
    try {
      const result = await downloadSnapshot({ ...options, format: button.id === 'snapshot-png' ? 'png' : 'svg' });
      if (progress.isConnected) progress.textContent = t("Saved {filename}", "已保存 {filename}", { filename: result.filename });
    } catch (error) {
      if (progress.isConnected) { progress.classList.add('is-error'); progress.textContent = t("Could not save the snapshot. {error}", "无法保存快照。{error}", { error: error.message || t("Please try again.", "请重试。") }); }
    } finally {
      buttons.forEach(entry => { entry.disabled = false; });
    }
  }));
}

function moodDialog() {
  const state = getState();
  openDialog(`${dialogHeading(t("CHECK IN WITH YOURSELF", "听听自己的心情"), t("Every mood has a place.", "每种心情都有位置。"))}<form id="mood-form"><div class="mood-presets">${['Focused', 'Calm', 'Creative', 'Restless', 'Low energy', 'Bright'].map(label => `<button type="button" data-mood="${label}" class="mood-preset ${label === state.mood.label ? 'selected' : ''}"><span>${moodFace(label)}</span>${moodLabel(label)}</button>`).join('')}</div><label class="field">${t("Your mood", "你的心情")}<input name="label" required maxlength="40" value="${escape(moodLabel(state.mood.label))}" placeholder="${t("Use your own words", "用自己的话描述")}"></label><label class="field">${t("My current frequency", "我当前的频率")}<select name="level">${levelOptions(state, state.mood.level)}</select></label><p class="field-hint">${t("Choose any level that fits. The scale means what you want it to mean.", "选择适合你的等级。每个等级的含义由你定义。")}</p><div class="dialog-actions"><button type="button" class="button secondary" data-close>${t("Cancel", "取消")}</button><button class="button primary" type="submit">${t("Save my mood", "保存心情")}</button></div></form>`);
  const form = modal.querySelector('form');
  let selectedMood = state.mood.label;
  form.elements.label.addEventListener('input', () => { selectedMood = null; modal.querySelectorAll('[data-mood]').forEach(p => p.classList.remove('selected')); });
  modal.querySelectorAll('[data-mood]').forEach(b => b.addEventListener('click', () => { selectedMood = b.dataset.mood; form.elements.label.value = moodLabel(selectedMood); modal.querySelectorAll('[data-mood]').forEach(p => p.classList.toggle('selected', p === b)); }));
  form.addEventListener('submit', e => { e.preventDefault(); const label = selectedMood ?? form.elements.label.value.trim(); if (!label) return; update(s => { s.mood = { label, level: Number(form.elements.level.value) }; }); modal.close(); toast(t("Your mood is set. Find your matches in Mood & strings.", "心情已保存。去“心情与弦频”寻找合适的生活事项吧。")); });
}

function levelsDialog() {
  const state = getState();
  openDialog(`${dialogHeading(t("YOUR SCALE, YOUR MEANING", "你的刻度，由你定义"), t("Tune your strings.", "调整你的弦频。"))}<form id="levels-form"><label class="field">${t("Number of frequency levels", "频率等级数量")}<input name="count" type="number" min="1" max="12" step="1" required value="${state.settings.levelCount}"></label><p class="field-hint">${t("Use 1–12 levels. Higher numbers appear higher on the score. If you reduce the count, items above it move to the new highest level.", "可设置 1–12 个等级。数字越大，在乐谱中越靠上。减少等级数量时，超出范围的事项会移动到新的最高等级。")}</p><div id="level-descriptions"></div><div class="dialog-actions"><button type="button" class="button secondary" data-close>${t("Cancel", "取消")}</button><button type="submit" class="button primary">${t("Save my scale", "保存刻度")}</button></div></form>`);
  const form = modal.querySelector('form');
  const descriptions = [...state.settings.levelDescriptions];
  const refresh = () => {
    modal.querySelectorAll('[data-description]').forEach(input => { descriptions[Number(input.dataset.description)] = input.value; });
    const count = Number(form.elements.count.value);
    if (!Number.isInteger(count) || count < 1 || count > 12) return;
    modal.querySelector('#level-descriptions').innerHTML = Array.from({ length: count }, (_, i) => `<label class="field level-description-field"><span>${levelName(i + 1)}</span><input name="description-${i}" data-description="${i}" maxlength="60" placeholder="${t("What this level means to you", "这个等级对你意味着什么")}" value="${escape(descriptions[i] || '')}"></label>`).join('');
  };
  refresh(); form.elements.count.addEventListener('input', refresh);
  form.addEventListener('submit', e => { e.preventDefault(); modal.querySelectorAll('[data-description]').forEach(input => { descriptions[Number(input.dataset.description)] = input.value.trim(); }); update(s => { s.settings.levelCount = Number(form.elements.count.value); s.settings.levelDescriptions = descriptions; }); modal.close(); toast(t("Your scale is ready.", "你的频率刻度已保存。")); });
}

function download(name, text, type) { const url = URL.createObjectURL(new Blob([text], { type })); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
function settingsDialog() {
  openDialog(`${dialogHeading(t("MAKE YOURSELF AT HOME", "让这里更适合你"), t("Your workspace.", "你的工作空间。"))}<div class="settings-section"><h3>${t("Your frequency scale", "你的频率刻度")}</h3><p>${t("Define your own levels and what each one means.", "自定义等级数量及每个等级的含义。")}</p><button class="button secondary" id="open-levels">${icon('strings')} ${t("Edit frequency levels", "编辑频率等级")}</button></div><div class="settings-section"><h3>${t("Keep your work close", "好好保存你的内容")}</h3><p>${t("Data is saved in this browser on this device. Export a backup to move it elsewhere or keep a copy. Hosted and local versions have separate storage.", "数据保存在此设备的浏览器中。导出备份可以迁移数据或保留副本。在线版本和本地版本使用独立的存储空间。")}</p><div class="settings-buttons"><button class="button secondary" id="export-data">${icon('download')} ${t("Export backup", "导出备份")}</button><button class="button secondary" id="import-data">${icon('upload')} ${t("Import backup", "导入备份")}</button></div><input type="file" id="backup-file" accept=".json,application/json" hidden></div><div class="settings-section"><h3>${t("A fresh page", "开启新的一页")}</h3><p>${t("The first visit includes example items to explore. Start an empty workspace when you’re ready.", "首次访问时提供示例事项供你探索。准备好后，可以开始使用空白工作空间。")}</p><button class="button secondary" id="clear-data">${t("Start with a blank workspace", "开始使用空白工作空间")}</button></div><div class="settings-bottom"><span>Cadence · v1.8.0</span><button class="text-button" data-close>${t("Done", "完成")} ${icon('check')}</button></div>`);
  modal.querySelector('#open-levels').addEventListener('click', levelsDialog);
  modal.querySelector('#export-data').addEventListener('click', () => { download(`cadence-backup-${new Date().toISOString().slice(0, 10)}.json`, exportData(), 'application/json'); toast(t("Backup exported.", "备份已导出。")); });
  modal.querySelector('#import-data').addEventListener('click', () => modal.querySelector('#backup-file').click());
  modal.querySelector('#backup-file').addEventListener('change', async e => { const file = e.target.files[0]; if (!file) return; if (file.size > 5 * 1024 * 1024) { toast(t("Please choose a backup smaller than 5 MB.", "请选择小于 5 MB 的备份文件。")); return; } try { const text = await file.text(); JSON.parse(text); confirmDialog(t("Replace your workspace?", "替换当前工作空间？"), t("This backup will replace your current items, checklist, life progress settings and memories, preferences, projects, plans, timer, and sessions. Export a backup first if you want to keep them.", "此备份将替换当前的事项、行动清单、人生进度设置和年度回忆、偏好设置、项目、工作计划、计时器和专注记录。如需保留当前内容，请先导出备份。"), t("Import backup", "导入备份"), () => { importData(text); toast(t("Backup imported.", "备份已导入。")); }); } catch { toast(t("That file is not a readable JSON backup.", "此文件不是可读取的 JSON 备份。")); } });
  modal.querySelector('#clear-data').addEventListener('click', () => confirmDialog(t("Start with a blank workspace?", "开始使用空白工作空间？"), t("All items, checklist activities, life memories, projects, plans, and recorded sessions will be removed, life progress settings will be reset, and any running timer will stop. Export a backup first to keep them.", "所有事项、清单活动、年度回忆、项目、工作计划和专注记录将被删除，人生进度设置将重置，正在运行的计时器也会停止。如需保留，请先导出备份。"), t("Start fresh", "重新开始"), () => { resetData({ demo: false }); toast(t("A fresh page, just for you.", "全新的工作空间，属于你。")); }));
}

function guideDialog() {
  openDialog(`${dialogHeading(t("A SMALL GUIDE", "使用小指南"), t("Find a place for each thought.", "为每个想法找到位置。"))}<div class="guide-steps"><p><b>${t("1. Collect.", "1. 收集。")}</b> ${t("Add Business items for work and responsibilities, or Matters for personal activities. Matters also appear in Mood & strings.", "工作和责任归入“事务”，个人活动归入“生活”。生活事项也会出现在“心情与弦频”中。")}</p><p><b>${t("2. Place.", "2. 放置。")}</b> ${t("Drag a card onto the map. The guides show urgency to the right and importance upward as you drag. Release to place, or press Escape to cancel. The original stays in your collection and becomes dim.", "将卡片拖入地图。拖动时，辅助线会实时显示坐标：越往上越重要，越往右越紧急。松开放置，按 Esc 取消。原事项保留在收藏中，并变暗显示。")}</p><p><b>${t("3. Adjust.", "3. 调整。")}</b> ${t("Drag again to move it. Undo restores the previous position. Use the × on a map card, or drag it back to the collection, to remove only its placement. Undo restores it. Open a card to edit or complete it; Delete everywhere removes the entire item. Keyboard users can open a card to set exact coordinates or use arrow keys to move a focused board card.", "再次拖动可调整位置，点击“撤销”可恢复原位。点击地图卡片上的 ×，或将卡片拖回收藏，只会移除地图位置；“撤销”可恢复位置。打开卡片可编辑或标为完成；“从所有位置删除”会删除整个事项。键盘用户可以打开卡片设置精确坐标，或使用方向键移动当前聚焦的面板卡片。")}</p><p><b>${t("4. Keep a snapshot.", "4. 保存快照。")}</b> ${t("Use Snapshot above either board to download a PNG or SVG image. The current filters apply; the composition includes every level, including rows below the scroll area.", "点击任一面板上方的“快照”，下载 PNG 或 SVG 图片。快照使用当前筛选条件；乐谱快照包含所有等级，包括滚动区域外的行。")}</p><p><b>${t("5. Find your rhythm.", "5. 找到节奏。")}</b> ${t("Set your mood and frequency, then explore matching Matters on the score. Every frequency level has the meaning you give it.", "设置心情和频率，再到乐谱中探索相合的生活事项。每个频率等级的含义都由你赋予。")}</p></div><div class="dialog-actions"><span class="field-hint">${t("Includes example items to help you explore.", "内含示例事项，方便你探索。")}</span><button class="button primary" data-close>${t("Got it", "知道了")} ${icon('check')}</button></div>`);
}

app.addEventListener('click', e => {
  if (Date.now() < ignoreClickUntil) return;
  const languageButton = e.target.closest('[data-language]');
  if (languageButton) {
    const language = languageButton.dataset.language;
    if (language === getLanguage()) return;
    const saved = setLanguage(language);
    render();
    app.querySelector(`[data-language="${language}"]`)?.focus({ preventScroll: true });
    if (!saved) toast(t('Language changed for this visit. Your browser could not save the preference.', '本次访问的语言已切换，但浏览器无法保存此偏好。'));
    return;
  }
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
window.addEventListener('hashchange', () => {
  const next = readView();
  if (views.includes(next)) {
    const navFocused = document.activeElement?.matches('[data-view]');
    view = next; search = ''; render();
    if (navFocused) app.querySelector(`[data-view="${next}"]`)?.focus({ preventScroll: true });
  }
});
modal.addEventListener('click', e => { if (e.target === modal) { const r = modal.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) modal.close(); } });

// Pointer events support mouse, pen, and touch without a separate mobile drag path.

let drag = null;
function dragTarget(current, x, y) {
  const hit = document.elementFromPoint(x, y);
  // Packing a preview can move the entire destination away from a stationary
  // pointer. Keep that level while moving horizontally, until a vertical
  // gesture or actual scrolling selects a different row.
  const anchor = current.scoreAnchor;
  if (anchor && Math.abs(y - anchor.y) <= 4 && hit?.closest('.score-scroll') === anchor.panel
      && anchor.panel.scrollTop === anchor.scrollTop && window.scrollY === anchor.pageY) {
    const rect = current.target.getBoundingClientRect();
    if (x >= rect.left && x < rect.right) return current.target;
  }
  current.scoreAnchor = null;
  const selector = view === 'priority'
    ? (current.location === 'map' ? '.matrix, [data-drop-collection]' : '.matrix') : '.score-lane';
  return hit?.closest(selector) ?? null;
}

function showDestination(current, x, y) {
  const target = dragTarget(current, x, y);
  if (target !== current.target) {
    current.target?.classList.remove('drop-active');
    current.preview?.clear(); current.preview = null;
    current.target = target;
    target?.classList.add('drop-active');
    if (target?.matches('.matrix')) current.preview = createMapPreview(target, current.item, mapCard);
    if (target?.matches('.score-lane')) {
      const state = getState();
      current.order ??= new Map(state.items.map((item, index) => [item.id, index]));
      current.preview = createScorePreview(target, current.item, state, scoreNote, current.order);
    }
  }
  if (current.preview) current.preview.move(x, y);
  if (target?.matches('.score-lane') && !current.scoreAnchor && document.elementFromPoint(x, y)?.closest('.score-lane') !== target) {
    const panel = target.closest('.score-scroll');
    current.scoreAnchor = {y, panel, scrollTop:panel.scrollTop, pageY:window.scrollY};
  }
  current.ghost.hidden = !!current.preview;
  if (!current.preview) {
    current.ghost.style.left = (x + 12) + 'px';
    current.ghost.style.top = (y + 12) + 'px';
  }
}

// A stationary pointer keeps its destination updated as the page or score scrolls.
function scheduleEdgeScroll(current) {
  if (current.frame || !dragScrollIntent(view, current)) return;
  current.frame = requestAnimationFrame(() => {
    current.frame = null;
    if (drag !== current || !scrollDragStep(dragScrollIntent(view, current))) return;
    showDestination(current, current.clientX, current.clientY);
    scheduleEdgeScroll(current);
  });
}

app.addEventListener('pointerdown', e => {
  const card = e.target.closest('[data-drag-id]');
  if (drag || !card || e.button !== 0 || !e.isPrimary) return;
  const item = getState().items.find(i => i.id === card.dataset.dragId);
  if (!item) return;
  drag = { id:item.id, item, location:card.dataset.location, card, x:e.clientX, y:e.clientY,
    pointerId:e.pointerId, pointerType:e.pointerType, target:null, ghost:null, preview:null, frame:null };
});
window.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.pointerId) return;
  if (!drag.ghost && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 7) return;
  if (!drag.ghost) {
    drag.ghost = document.createElement('div');
    drag.ghost.className = 'drag-ghost';
    drag.ghost.textContent = drag.item.title;
    drag.ghost.setAttribute('aria-hidden','true');
    document.body.append(drag.ghost);
    document.body.classList.add('dragging');
    document.body.classList.toggle('dragging-from-map', view === 'priority' && drag.location === 'map');
    drag.card.classList.add('drag-origin');
    if (app.hasPointerCapture(e.pointerId) || e.buttons) app.setPointerCapture(e.pointerId);
  }
  e.preventDefault();
  drag.clientX = e.clientX; drag.clientY = e.clientY;
  showDestination(drag, e.clientX, e.clientY);
  scheduleEdgeScroll(drag);
}, { passive:false });

function endDrag(e) {
  if (!drag || (e.pointerId !== undefined && e.pointerId !== drag.pointerId)) return;
  const current = drag; drag = null;
  if (!current.ghost) return;
  // Read the release point before removing the preview: a very tall card may
  // have temporarily expanded the map, just as it will after saving.
  const target = e.type === 'pointerup' ? dragTarget(current, e.clientX, e.clientY) : null;
  const point = target?.matches('.matrix') ? mapPoint(target, e.clientX, e.clientY) : null;
  const score = target?.matches('.score-lane')
    ? {level:Number(target.dataset.level), scoreX:scorePosition(target, e.clientX)} : null;
  const scoreScrollTop = target?.closest('.score-scroll')?.scrollTop;
  current.preview?.clear();
  current.target?.classList.remove('drop-active');
  current.ghost.remove(); current.card.classList.remove('drag-origin');
  document.body.classList.remove('dragging','dragging-from-map');
  if (current.frame) cancelAnimationFrame(current.frame);
  if (app.hasPointerCapture(current.pointerId)) app.releasePointerCapture(current.pointerId);
  ignoreClickUntil = Date.now() + 250;
  if (!target) return;
  if (target.hasAttribute('data-drop-collection')) { removeFromMap(current.id); return; }
  if (point) { placeOnMap(current.id, point); return; }
  if (score) {
    placeOnScore(current.id, score);
    app.querySelector('.score-scroll').scrollTop = scoreScrollTop;
  }
}
window.addEventListener('pointerup', endDrag);
window.addEventListener('pointercancel', endDrag);
app.addEventListener('lostpointercapture', e => { if (e.target === app) endDrag(e); });
window.addEventListener('blur', () => endDrag({type:'blur'}));
document.addEventListener('visibilitychange', () => { if (document.hidden) endDrag({type:'cancel'}); });
window.addEventListener('keydown', e => {
  if (e.key === 'Escape' && drag) { e.preventDefault(); endDrag({type:'cancel'}); }
}, true);
window.addEventListener('scroll', () => { if (drag?.ghost) showDestination(drag, drag.clientX, drag.clientY); }, {passive:true,capture:true});

app.addEventListener('keydown', e => {
  const card = e.target.closest('[data-location]');
  if (card?.dataset.location === 'map' && ['Delete', 'Backspace'].includes(e.key)) { e.preventDefault(); removeFromMap(card.dataset.itemId); return; }
  if (!card || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  e.preventDefault(); const id = card.dataset.itemId, location = card.dataset.location, step = e.shiftKey ? 10 : 2;
  if (location === 'map') {
    const p = getState().items.find(i => i.id === id)?.priority;
    if (!p) return;
    const dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0;
    const dy = e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0;
    placeOnMap(id, { x: Math.max(0,Math.min(100,p.x+dx)), y: Math.max(0,Math.min(100,p.y+dy)) });
  } else if (location === 'score') {
    const state = getState(), item = state.items.find(i => i.id === id);
    if (!item) return;
    const dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0;
    const dy = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
    placeOnScore(id, {
      level:Math.max(1, Math.min(state.settings.levelCount, item.level + dy)),
      scoreX:Math.max(0, Math.min(100, item.scoreX + dx)),
    });
  }
  app.querySelector(`[data-location="${location}"][data-item-id="${CSS.escape(id)}"]`)?.focus();
});
subscribe(render);
startReminders(toast);
render();

// A first online visit prepares the installable workspace for offline use.
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('./sw.js').catch(() => {});
