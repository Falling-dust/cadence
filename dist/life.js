import { localDate } from './dates.js';
import { getLocale, t } from './i18n.js';
import { isLifeDate, lifeProgress, yearProgress, MIN_LIFESPAN, MAX_LIFESPAN, MAX_MEMORY_LENGTH } from './life-model.js';

let selectedView = 'lifetime';
let draft;
let referenceOpen = false;
const referenceUrl = 'https://www.ssa.gov/oact/tr/2026/lr5a4.html';

function cell(index, completed, currentIndex, title, firstColumn = 0) {
  const status = index < completed ? 'elapsed' : index === currentIndex ? 'current' : 'future';
  return `<span class="life-cell" data-status="${status}" title="${title}"${firstColumn ? ` style="grid-column-start:${firstColumn}"` : ''}></span>`;
}

function yearLabel(year) {
  return t('Year {year} · ages {start}–{year}', '第 {year} 年 · {start} 至 {year} 周岁', {year, start: year - 1});
}

function lifetimeGrid(progress, memories = {}) {
  const { total, completed, currentIndex } = progress;
  let cells = '';
  for (let i = 0; i < total; i++) {
    const year = i + 1, label = yearLabel(year);
    if (i >= completed) {
      cells += cell(i, completed, currentIndex, label);
      continue;
    }
    const action = memories[year] ? t('Edit memory', '编辑回忆') : t('Add a memory', '添加回忆');
    cells += `<button type="button" class="life-cell" data-status="elapsed" data-life-year="${year}" ${memories[year] ? 'data-has-memory' : ''} tabindex="${i === 0 ? 0 : -1}" title="${label} · ${action}" aria-label="${label} · ${action}" aria-haspopup="dialog"></button>`;
  }
  const columns = Math.max(1, Math.round(Math.sqrt(total * 0.8)));
  const rows = Math.ceil(total / columns);
  return `<div class="life-grid-space"><div class="life-grid life-years-grid" role="group" aria-label="${t('Years of life', '人生年份')}" data-columns="${columns}" style="--life-columns:${columns};--life-rows:${rows}">${cells}</div></div>`;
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
  const guide = lifetime ? t('One square per year', '一格一年') : t('One square per day · Weeks start Monday', '一格一天 · 每周从星期一开始');
  const memoryHint = lifetime && completed > 0
    ? `<span class="life-memory-hint"> · ${t('Select a filled year to write a memory', '点选已填色的年份，写下回忆')}</span>` : '';
  const count = lifetime ? t('{completed} of {total} years lived', '已度过 {completed} 年，共 {total} 年', progress)
    : t('{completed} of {total} days elapsed', '已过去 {completed} 天，全年 {total} 天', progress);
  const awaitingAge = lifetime && progress.age === null;
  const summary = awaitingAge ? t('Enter your age or birthday to fill in your years.', '填写年龄或出生日期，即可点亮已度过的年份。')
    : lifetime && progress.age > total ? t('Age {age} · All {total} planned years filled', '现年 {age} 岁 · 设定的 {total} 年已全部填满', progress) : count;
  const legend = [
    ['elapsed', lifetime ? t('Lived', '已度过') : t('Elapsed', '已过去')],
    ['current', lifetime ? t('Current year', '当前这一年') : t('Today', '今天')],
    ['future', t('Ahead', '未来')],
  ];
  if (lifetime && Object.keys(profile.memories ?? {}).some(year => Number(year) <= completed)) {
    legend.push(['memory', t('Memory', '有回忆')]);
  }
  return `<article class="life-paper" tabindex="-1" aria-labelledby="life-sheet-title" aria-describedby="life-sheet-guide life-summary">
    <div class="life-paper-content"><header class="life-paper-head"><h2 id="life-sheet-title">${title}</h2><p id="life-sheet-guide">${guide}${memoryHint}</p></header>
    ${lifetime ? lifetimeGrid(progress, profile.memories) : calendarGrid(progress)}
    <footer class="life-paper-foot"><p id="life-summary"><span>${summary}</span>${awaitingAge ? '' : `<strong>${percent}</strong>`}</p>
    <div class="life-legend">${legend.map(([status, label]) => `<span><i class="life-cell" data-legend="${status}" aria-hidden="true"></i>${label}</span>`).join('')}</div></footer>
    </div></article>`;
}

const viewTitle = view => view === 'lifetime' ? t('Lifetime', '一生') : t('This year', '今年');

function profileKey(profile) {
  return JSON.stringify([profile.birthday, profile.lifespan, profile.ageAnchor?.age, profile.ageAnchor?.asOf]);
}

function timelineFields(profile, today, escape) {
  const mode = draft?.mode ?? (profile.birthday && !profile.ageAnchor ? 'birthday' : 'age');
  const date = (profile.birthday ?? '').split('-');
  const parts = [
    ['birthYear', t('Year', '年'), 'YYYY', 4, 'bday-year'],
    ['birthMonth', t('Month', '月'), 'MM', 2, 'bday-month'],
    ['birthDay', t('Day', '日'), 'DD', 2, 'bday-day'],
  ];
  const age = draft?.age ?? lifeProgress(profile, today).age ?? '';
  return `<fieldset class="life-mode"><legend>${t('Set up using', '设置方式')}</legend><div>
      ${[['age', t('Current age', '当前年龄')], ['birthday', t('Birthday', '出生日期')]].map(([value, label]) =>
        `<label><input type="radio" name="lifeMode" value="${value}" ${mode === value ? 'checked' : ''}><span>${label}</span></label>`).join('')}
    </div></fieldset>
    <fieldset class="life-inputs" data-life-inputs="age" ${mode !== 'age' ? 'hidden disabled' : ''}>
      <label class="field">${t('Age in whole years', '年龄（周岁）')}<input type="text" inputmode="numeric" name="age" pattern="[0-9]{1,3}" maxlength="3" required aria-describedby="life-anchor-hint" value="${escape(age)}"></label>
      <p class="field-hint" id="life-anchor-hint">${t('Your age advances each year on the date you enter or change it.', '年龄会在每年录入或更改年龄的那一天增加一岁。')}</p>
    </fieldset>
    <fieldset class="life-inputs" data-life-inputs="birthday" ${mode !== 'birthday' ? 'hidden disabled' : ''}>
      <legend>${t('Date of birth', '出生日期')}</legend><div class="life-date-parts">
      ${parts.map(([name, label, placeholder, length, autocomplete], i) => `<label class="field">${label}<input type="text" inputmode="numeric" name="${name}" autocomplete="${autocomplete}" maxlength="${length}" pattern="${length === 4 ? '[0-9]{4}' : '[0-9]{1,2}'}" placeholder="${placeholder}" value="${escape(draft?.[name] ?? date[i] ?? '')}"></label>`).join('')}
      </div>
    </fieldset>`;
}

function yearPicker(profile, today) {
  if (selectedView !== 'lifetime') return '';
  const {completed} = lifeProgress(profile, today);
  if (!completed) return '';
  const choices = Array.from({length: completed}, (_, index) => {
    const year = index + 1;
    const marked = profile.memories?.[year] ? t(' · Memory', ' · 有回忆') : '';
    return `<option value="${year}">${yearLabel(year)}${marked}</option>`;
  });
  return `<form class="life-year-picker"><label class="field">${t('Year to revisit', '回顾哪一年')}<select name="year">${choices.join('')}</select></label>
    <button type="submit" class="button secondary">${t('Open year', '查看这一年')}</button></form>`;
}

export function renderLife(state, { escape, icon }) {
  const today = localDate(), profile = state.life;
  // Discard stale edits after a backup restore or a change in another tab.
  if (draft && draft.original !== profileKey(profile)) draft = null;
  return `<div class="life-workspace" data-life-day="${today}">
    <aside class="life-settings" aria-labelledby="life-settings-heading"><h2 id="life-settings-heading">${t('Your timeline', '你的时间线')}</h2>
      <form id="life-form">
        ${timelineFields(profile, today, escape)}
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
    <div id="life-sheet-panel" role="tabpanel" aria-labelledby="life-tab-${selectedView}"><div class="life-stage">${paper(profile, today)}</div>${yearPicker(profile, today)}</div></section>
  </div>`;
}

function bindProfileForm(form, {root, getState, update, render, toast}) {
  const original = profileKey(getState().life);
  const {age, birthYear, birthMonth, birthDay, lifespan, lifeMode} = form.elements;
  function rememberDraft() {
    for (const input of [age, birthYear, birthMonth, birthDay]) input.setCustomValidity('');
    draft = {original, mode:lifeMode.value, age:age.value, birthYear:birthYear.value,
      birthMonth:birthMonth.value, birthDay:birthDay.value, lifespan:lifespan.value};
  }
  form.addEventListener('input', rememberDraft);
  form.addEventListener('change', e => {
    if (e.target.name !== 'lifeMode') return;
    for (const group of form.querySelectorAll('[data-life-inputs]')) {
      group.disabled = group.hidden = group.dataset.lifeInputs !== lifeMode.value;
    }
    rememberDraft();
  });
  form.addEventListener('submit', e => {
    e.preventDefault();
    const today = localDate(), profile = getState().life, years = Number(age.value);
    const parts = [birthYear.value, birthMonth.value, birthDay.value];
    const date = parts.some(Boolean) ? parts[0] + '-' + parts[1].padStart(2, '0') + '-' + parts[2].padStart(2, '0') : null;
    if (lifeMode.value === 'birthday') {
      if (!date && profile.ageAnchor) {
        birthYear.setCustomValidity(t('Enter your birthday to switch from your saved age.', '请输入出生日期，即可从已保存的年龄切换至生日模式。'));
      } else if (date && !isLifeDate(date)) {
        const invalidPart = !parts[0] ? birthYear : !parts[1] || Number(parts[1]) > 12 || Number(parts[1]) < 1 ? birthMonth : birthDay;
        invalidPart.setCustomValidity(t('Enter a complete, valid date of birth.', '请输入完整、有效的出生日期。'));
      } else if (date > today && date !== profile.birthday) {
        birthYear.setCustomValidity(t('Enter today or an earlier date.', '出生日期不能晚于今天。'));
      }
    }
    if (lifeMode.value === 'age' && years > MAX_LIFESPAN && !(profile.ageAnchor && years === lifeProgress(profile, today).age)) {
      age.setCustomValidity(t('Enter a whole age from 0 to {max}.', '请输入 0 至 {max} 的整岁年龄。', {max:MAX_LIFESPAN}));
    }
    if (!form.reportValidity()) return;
    try {
      update(state => {
        if (profileKey(state.life) !== original) throw new Error('timeline-conflict');
        state.life.lifespan = lifespan.valueAsNumber;
        if (lifeMode.value === 'birthday') {
          state.life.birthday = date;
          delete state.life.ageAnchor;
        } else if (!state.life.ageAnchor || years !== lifeProgress(profile, today).age) {
          state.life.ageAnchor = {age:years, asOf:today};
        }
      });
    } catch (error) {
      if (error.message === 'timeline-conflict') {
        draft = null;
        render();
        toast(t('Your timeline changed in another tab. Check the updated values and try again.', '时间线已在另一个标签页中更改。请核对更新后的内容并重试。'));
      } else toast(t('Couldn’t save these settings. Check the values and try again.', '保存失败，请检查输入并重试。'));
      return;
    }
    draft = null;
    root.querySelector('.life-paper')?.focus();
    toast(t('Timeline saved.', '时间线已保存。'));
  });
}

function memoryDialog(year, {root, getState, update, modal, openDialog, dialogHeading, toast}) {
  const profile = getState().life;
  if (year > lifeProgress(profile).completed) return;
  const original = profile.memories?.[year] ?? '';
  openDialog(`${dialogHeading(t('Year memory', '年度回忆'), yearLabel(year))}<form id="life-memory-form">
    <label class="field">${t('What would you like to remember?', '这一年，你想记住什么？')}<textarea name="memory" rows="7" maxlength="${MAX_MEMORY_LENGTH}" autofocus></textarea></label>
    <p class="life-memory-feedback" role="status"></p><div class="dialog-actions">${original ? `<button type="button" class="button danger subtle" data-life-remove>${t('Clear memory', '清空回忆')}</button>` : ''}
    <button type="button" class="button secondary" data-close>${t('Cancel', '取消')}</button><button type="submit" class="button primary">${t('Save memory', '保存回忆')}</button></div></form>`);
  const editor = modal.querySelector('#life-memory-form'), input = editor.elements.memory;
  const feedback = editor.querySelector('[role=status]');
  input.value = original;
  editor.querySelector('[data-life-remove]')?.addEventListener('click', () => {
    input.value = '';
    feedback.textContent = t('Save to remove this memory.', '点击保存即可移除这段回忆。');
    input.focus();
  });
  editor.addEventListener('submit', e => {
    e.preventDefault();
    const content = input.value.trim() ? input.value : '';
    try {
      update(state => {
        const current = state.life.memories?.[year] ?? '';
        if (year > lifeProgress(state.life).completed) throw new Error('hidden-year');
        if (current !== original && current !== content) throw new Error('memory-conflict');
        if (content) (state.life.memories ??= {})[year] = content;
        else if (state.life.memories) delete state.life.memories[year];
      });
    } catch (error) {
      if (error.message === 'hidden-year') feedback.textContent = t('Your timeline changed and this year is outside the completed years.', '时间线已更改，该年份已不在已度过的范围内。');
      else if (error.message === 'memory-conflict') feedback.textContent = t('This memory changed in another tab. Copy your draft and reopen this year to see the saved text.', '回忆已在另一个标签页中更改。请复制草稿，再重新打开这一年查看已保存的内容。');
      else feedback.textContent = t('Couldn’t save this memory. Your draft is still here.', '回忆保存失败，草稿仍保留在此处。');
      return;
    }
    modal.close();
    root.querySelector(`[data-life-year="${year}"]`)?.focus({preventScroll:true});
    toast(content ? t('Memory saved.', '回忆已保存。') : t('Memory cleared.', '回忆已清空。'));
  });
}

function bindYearMemories(view, ui) {
  const grid = view.querySelector('.life-years-grid');
  if (!grid) return;
  const buttons = Array.from(grid.querySelectorAll('[data-life-year]'));
  grid.addEventListener('click', e => {
    const button = e.target.closest('[data-life-year]');
    if (button) memoryDialog(Number(button.dataset.lifeYear), ui);
  });
  grid.addEventListener('focusin', e => {
    if (!e.target.matches('[data-life-year]')) return;
    grid.querySelector('[tabindex="0"]')?.setAttribute('tabindex', '-1');
    e.target.tabIndex = 0;
  });
  grid.addEventListener('keydown', e => {
    if (!e.target.matches('[data-life-year]')) return;
    const index = Number(e.target.dataset.lifeYear) - 1, cols = Number(grid.dataset.columns);
    const targets = {ArrowLeft:index-1, ArrowRight:index+1, ArrowUp:index-cols, ArrowDown:index+cols, Home:0, End:buttons.length-1};
    if (!Object.hasOwn(targets, e.key)) return;
    e.preventDefault();
    buttons[Math.min(buttons.length - 1, Math.max(0, targets[e.key]))]?.focus();
  });
  view.querySelector('.life-year-picker')?.addEventListener('submit', e => {
    e.preventDefault();
    memoryDialog(Number(e.currentTarget.elements.year.value), ui);
  });
}

export function bindLife(ui) {
  const {root, render} = ui;
  const view = root.querySelector('.life-workspace');
  bindProfileForm(view.querySelector('#life-form'), ui);
  bindYearMemories(view, ui);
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
