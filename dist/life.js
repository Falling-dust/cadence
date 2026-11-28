import { localDate } from './dates.js';
import { getLocale, t } from './i18n.js';
import { lifeProgress, yearProgress, MIN_LIFESPAN, MAX_LIFESPAN } from './life-model.js';

let selectedView = 'lifetime';
let draft;
let referenceOpen = false;
const referenceUrl = 'https://www.ssa.gov/oact/tr/2026/lr5a4.html';

function cell(index, completed, currentIndex, title, firstColumn = 0) {
  const status = index < completed ? 'elapsed' : index === currentIndex ? 'current' : 'future';
  return `<span class="life-cell" data-status="${status}" title="${title}"${firstColumn ? ` style="grid-column-start:${firstColumn}"` : ''}></span>`;
}

function lifetimeGrid(progress) {
  const { total, completed, currentIndex } = progress;
  let cells = '';
  for (let i = 0; i < total; i++) {
    cells += cell(i, completed, currentIndex, t('Year {n} · ages {from}–{n}', '第 {n} 年 · {from} 至 {n} 周岁', {n:i+1, from:i}));
  }
  const columns = Math.max(1, Math.round(Math.sqrt(total * 0.8)));
  const rows = Math.ceil(total / columns);
  return `<div class="life-grid-space"><div class="life-grid life-years-grid" aria-hidden="true" style="--life-columns:${columns};--life-rows:${rows}">${cells}</div></div>`;
}

function calendarGrid(progress) {
  const { year, completed, currentIndex } = progress;
  const monthName = new Intl.DateTimeFormat(getLocale(), { month:'short' });
  const dayName = new Intl.DateTimeFormat(getLocale(), { dateStyle:'medium' });
  let index = 0, months = '';
  for (let month = 0; month < 12; month++) {
    const first = new Date(year, month, 1);
    const length = new Date(year, month + 1, 0).getDate();
    const column = ((first.getDay() + 6) % 7) + 1;
    let cells = '';
    for (let day = 1; day <= length; day++, index++) {
      cells += cell(index, completed, currentIndex, dayName.format(new Date(year, month, day)), day === 1 ? column : 0);
    }
    months += `<div class="life-month"><div class="life-month-name">${monthName.format(first)}</div>
      <div class="life-month-space"><div class="life-month-days">${cells}</div></div></div>`;
  }
  return `<div class="life-grid life-year-grid" aria-hidden="true">${months}</div>`;
}

function paper(profile, today) {
  const lifetime = selectedView === 'lifetime';
  const progress = lifetime ? lifeProgress(profile, today) : yearProgress(today);
  const {completed, total} = progress;
  const percent = new Intl.NumberFormat(getLocale(), {style:'percent', maximumFractionDigits:1}).format(completed / total);
  const title = lifetime ? t('Life in years', '以年计的人生') : t('{year} in days', '{year} 年的每一天', progress);
  const guide = lifetime ? t('One square per year · Read from left to right', '一格一年 · 从左向右阅读') : t('One square per day · Weeks start Monday', '一格一天 · 每周从星期一开始');
  const count = lifetime ? t('{completed} of {total} years lived', '已度过 {completed} 年，共 {total} 年', progress)
    : t('{completed} of {total} days elapsed', '已过去 {completed} 天，全年 {total} 天', progress);
  const awaitingBirthday = lifetime && progress.age === null;
  const summary = awaitingBirthday ? t('Enter your birthday to fill in the years you’ve lived.', '填写出生日期，即可点亮已度过的年份。')
    : lifetime && progress.age > total ? t('Age {age} · All {total} planned years filled', '现年 {age} 岁 · 设定的 {total} 年已全部填满', progress) : count;
  const legend = [
    ['elapsed', lifetime ? t('Lived', '已度过') : t('Elapsed', '已过去')],
    ['current', lifetime ? t('Current year', '当前这一年') : t('Today', '今天')],
    ['future', t('Ahead', '未来')],
  ];
  return `<article class="life-paper" tabindex="-1" aria-labelledby="life-sheet-title" aria-describedby="life-sheet-guide life-summary">
    <div class="life-paper-content"><header class="life-paper-head"><h2 id="life-sheet-title">${title}</h2><p id="life-sheet-guide">${guide}</p></header>
    ${lifetime ? lifetimeGrid(progress) : calendarGrid(progress)}
    <footer class="life-paper-foot"><p id="life-summary"><span>${summary}</span>${awaitingBirthday ? '' : `<strong>${percent}</strong>`}</p>
    <div class="life-legend">${legend.map(([status, label]) => `<span><i class="life-cell" data-legend="${status}" aria-hidden="true"></i>${label}</span>`).join('')}</div></footer>
    </div></article>`;
}

const viewTitle = view => view === 'lifetime' ? t('Lifetime', '一生') : t('This year', '今年');

export function renderLife(state, { escape, icon }) {
  const today = localDate(), profile = state.life;
  // Discard stale edits after a backup restore or a change in another tab.
  if (draft && (draft.originalBirthday !== profile.birthday || draft.originalLifespan !== profile.lifespan)) draft = null;
  return `<div class="life-workspace" data-life-day="${today}">
    <aside class="life-settings" aria-labelledby="life-settings-heading"><h2 id="life-settings-heading">${t('Your timeline', '你的时间线')}</h2>
      <form id="life-form">
        <label class="field">${t('Birthday', '出生日期')}<input type="date" name="birthday" min="0001-01-01" max="${today}" value="${escape(draft?.birthday ?? profile.birthday ?? '')}"></label>
        <label class="field life-age-field">${t('Expected lifespan', '预期寿命')}<span class="life-number"><input type="number" name="lifespan" min="${MIN_LIFESPAN}" max="${MAX_LIFESPAN}" step="1" required aria-describedby="life-age-help" value="${escape(draft?.lifespan ?? profile.lifespan)}"><span>${t('years', '岁')}</span></span></label>
        <p id="life-age-help">${t('Choose the total age you want your sheet to cover.', '设定你希望这张图记录到几岁。')}</p>
        <button type="submit" class="button primary">${icon('check')}${t('Save timeline', '保存时间线')}</button>
      </form>
      <details class="life-reference" ${referenceOpen ? 'open' : ''}><summary>${t('Life expectancy reference', '预期寿命参考')}</summary>
        <p>${t('For 2026, U.S. Social Security projects life expectancy at birth at 76.5 years for males and 81.5 years for females under its intermediate assumptions.', '在中间假设下，美国社会保障署预计 2026 年男性出生时的预期寿命为 76.5 岁，女性为 81.5 岁。')}</p>
        <p>${t('At age 65, the same table lists 18.4 additional years for males and 20.9 for females. Add 65 to express those figures as a total age.', '同一张表中，65 岁男性的预期剩余寿命为 18.4 年，女性为 20.9 年。将剩余年数加上 65，即可换算为总年龄。')}</p>
        <a href="${referenceUrl}" target="_blank" rel="noopener noreferrer">${t('SSA Trustees Report · Table V.A4', '美国社会保障署受托人报告 · 表 V.A4')}</a>
      </details></aside>
    <section class="life-board"><div class="life-tools"><div role="tablist" aria-label="${t('Time span', '时间范围')}" class="life-tabs">
      ${['lifetime','year'].map(view => `<button type="button" role="tab" id="life-tab-${view}" data-life-view="${view}" aria-selected="${view === selectedView}" aria-controls="life-sheet-panel" tabindex="${view === selectedView ? 0 : -1}">${viewTitle(view)}</button>`).join('')}
    </div><button type="button" class="button secondary life-print" data-life-print>${icon('print')}${t('Print sheet', '打印图表')}</button></div>
    <div class="life-stage" id="life-sheet-panel" role="tabpanel" aria-labelledby="life-tab-${selectedView}">${paper(profile, today)}</div></section>
  </div>`;
}

export function bindLife({root, update, render, toast}) {
  const view = root.querySelector('.life-workspace'), form = view.querySelector('#life-form');
  const birthday = form.elements.birthday, lifespan = form.elements.lifespan;
  const saved = draft ?? {originalBirthday:birthday.value || null, originalLifespan:lifespan.valueAsNumber};
  form.addEventListener('input', () => {
    draft = {...saved, birthday:birthday.value, lifespan:lifespan.value};
  });
  form.addEventListener('submit', e => {
    e.preventDefault();
    birthday.max = localDate();
    if (!form.reportValidity()) return;
    const next = {birthday:birthday.value || null, lifespan:lifespan.valueAsNumber};
    draft = null;
    update(state => { state.life = next; });
    root.querySelector('.life-paper')?.focus();
    toast(t('Timeline saved.', '时间线已保存。'));
  });
  const reference = view.querySelector('.life-reference');
  reference.addEventListener('toggle', () => { if (reference.isConnected) referenceOpen = reference.open; });
  const tabs = view.querySelector('.life-tabs');
  function choose(mode) {
    if (mode === selectedView) return;
    selectedView = mode;
    render();
    root.querySelector(`[data-life-view="${mode}"]`)?.focus({preventScroll:true});
  }
  tabs.addEventListener('click', e => {
    const tab = e.target.closest('[data-life-view]');
    if (tab) choose(tab.dataset.lifeView);
  });
  tabs.addEventListener('keydown', e => {
    let mode;
    if (e.key === 'Home') mode = 'lifetime';
    else if (e.key === 'End') mode = 'year';
    else if (['ArrowRight','ArrowLeft'].includes(e.key)) mode = selectedView === 'lifetime' ? 'year' : 'lifetime';
    else return;
    e.preventDefault();
    choose(mode);
  });
  view.querySelector('[data-life-print]').addEventListener('click', () => window.print());

  let timer;
  function syncDay() {
    clearTimeout(timer);
    const now = new Date();
    if (localDate(now) !== view.dataset.lifeDay) { render(); return; }
    const midnight = new Date(now);
    midnight.setHours(24, 0, 0, 0);
    timer = setTimeout(syncDay, midnight - now);
  }
  const controller = new AbortController(), options = {signal:controller.signal};
  document.addEventListener('visibilitychange', syncDay, options);
  window.addEventListener('focus', syncDay, options);
  window.addEventListener('pageshow', syncDay, options);
  syncDay();
  return () => { clearTimeout(timer); controller.abort(); };
}
