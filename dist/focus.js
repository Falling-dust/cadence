import { t, getLocale } from './i18n.js';

let selectedDate = localDate(new Date());
let calendarWeek = monday(new Date());
let draftTitle = '';
let draftItemId = '';

const svg = (body) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const icons = {
  play: svg('<path d="m9 5 11 7-11 7Z" fill="currentColor" stroke="none"/>'),
  stop: svg('<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>'),
  clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  calendar: svg('<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M16 3v4M8 3v4M3 11h18"/>'),
  left: svg('<path d="m14 6-6 6 6 6"/>'),
  right: svg('<path d="m10 6 6 6-6 6"/>'),
  download: svg('<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>'),
  trash: svg('<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>'),
};

function localDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function monday(date) {
  const value = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  value.setDate(value.getDate() - (value.getDay() + 6) % 7);
  return value;
}

function addDays(date, count) {
  const next = new Date(date);
  next.setDate(next.getDate() + count);
  return next;
}

function dateFromKey(key) {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function formatDuration(ms) {
  const seconds = Math.floor(Math.max(0, ms) / 1000);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((value) => String(value).padStart(2, '0')).join(':');
}

function shortDuration(ms) {
  const seconds = Math.floor(Math.max(0, ms) / 1000);
  if (seconds < 60) return seconds ? t('{seconds}s', '{seconds}秒', { seconds }) : '—';
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? t('{minutes}m', '{minutes}分', { minutes }) : t('{hours}h {minutes}m', '{hours}时{minutes}分', { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
}

function daySessions(state, date) {
  return state.sessions.filter((session) => localDate(new Date(session.startedAt)) === date)
    .sort((a, b) => b.startedAt - a.startedAt);
}

function totalDuration(sessions) {
  return sessions.reduce((total, session) => total + session.durationMs, 0);
}

function calendarMarkup(state, escape) {
  const weekEnd = addDays(calendarWeek, 6);
  const days = Array.from({ length: 7 }, (_, index) => addDays(calendarWeek, index));
  const sessions = daySessions(state, selectedDate);
  const selected = dateFromKey(selectedDate);
  const today = localDate(new Date());
  const weekTitle = `${calendarWeek.toLocaleDateString(getLocale(), { month: 'short', day: 'numeric' })} – ${weekEnd.toLocaleDateString(getLocale(), { month: 'short', day: 'numeric', year: 'numeric' })}`;
  return `
    <div class="focus-calendar-heading">
      <div><p class="focus-eyebrow">${t('MAKE ROOM FOR YOUR TIME', '为时间留一席之地')}</p><h2>${t('Session calendar', '专注日历')}</h2></div>
      <div class="focus-week-controls">
        <button class="button secondary focus-today" type="button" data-focus-action="today">${t('Today', '今天')}</button>
        <button class="icon-button" type="button" aria-label="${t('Previous week', '上一周')}" data-focus-action="previous-week">${icons.left}</button>
        <span class="focus-week-title">${escape(weekTitle)}</span>
        <button class="icon-button" type="button" aria-label="${t('Next week', '下一周')}" data-focus-action="next-week">${icons.right}</button>
      </div>
    </div>
    <div class="focus-week" role="group" aria-label="${t('Choose a day', '选择日期')}">
      ${days.map((date) => {
        const key = localDate(date);
        const daily = daySessions(state, key);
        return `<button class="focus-day ${key === selectedDate ? 'is-selected' : ''} ${key === today ? 'is-today' : ''}" type="button" data-focus-day="${key}" aria-pressed="${key === selectedDate}" aria-label="${escape(date.toLocaleDateString(getLocale(), { weekday: 'long', month: 'long', day: 'numeric' }))}, ${t(daily.length === 1 ? '{count} session' : '{count} sessions', '{count}次专注', { count: daily.length })}">
          <span class="focus-day-name">${escape(date.toLocaleDateString(getLocale(), { weekday: 'short' }))}</span>
          <span class="focus-day-number">${date.getDate()}<i aria-hidden="true"></i></span>
          <span class="focus-day-total">${shortDuration(totalDuration(daily))}</span>
        </button>`;
      }).join('')}
    </div>
    <div class="focus-session-heading">
      <h3>${selectedDate === today ? t('Today', '今天') : escape(selected.toLocaleDateString(getLocale(), { weekday: 'long', month: 'short', day: 'numeric' }))}</h3>
      <span>${t(sessions.length === 1 ? '{count} session' : '{count} sessions', '{count}次专注', { count: sessions.length })} <span aria-hidden="true">·</span> ${sessions.length ? formatDuration(totalDuration(sessions)) : t('No time logged yet', '暂无时间记录')}</span>
    </div>
    <div class="focus-session-list">
      ${sessions.length ? sessions.map((session) => {
        const item = state.items.find((entry) => entry.id === session.itemId);
        const timeOptions = { hour: 'numeric', minute: '2-digit' };
        return `<article class="focus-session">
          <span class="focus-session-icon">${icons.clock}</span>
          <div class="focus-session-copy"><h4>${escape(session.title)}</h4><p>${escape(new Date(session.startedAt).toLocaleTimeString(getLocale(), timeOptions))} – ${escape(new Date(session.endedAt).toLocaleTimeString(getLocale(), timeOptions))}${item ? ` <span aria-hidden="true">·</span> ${item.kind === 'matter' ? t('Matter', '生活') : t('Business', '事务')}` : ''}</p></div>
          <strong class="focus-session-duration">${formatDuration(session.durationMs)}</strong>
          <button class="icon-button focus-delete" type="button" data-focus-delete="${escape(session.id)}" aria-label="${escape(t('Delete session: {title}', '删除专注记录：{title}', { title: session.title }))}">${icons.trash}</button>
        </article>`;
      }).join('') : `<div class="focus-no-sessions"><span>${icons.calendar}</span><h3>${t('A little space to begin.', '留一点空间，开始专注。')}</h3><p>${t('Start a timer above. Your finished sessions will find their place here.', '在上方启动计时，完成后的专注记录会显示在这里。')}</p></div>`}
    </div>
    <p class="focus-calendar-note">${t('Times use your device’s timezone. Sessions appear on the day they started.', '时间采用设备所在时区，专注记录归入开始当天。')}</p>
  `;
}

export function renderFocus({ state, escape }) {
  const active = state.timer;
  const todayTotal = totalDuration(daySessions(state, localDate(new Date())));
  return `<section class="focus-workspace" aria-label="${t('Focus timer and calendar', '专注计时与日历')}">
    <div class="focus-intro"><div><span class="focus-chip">${t('A SPACE FOR DEEP WORK', '为深度专注留一片空间')}</span><h2>${t('One thing at a time.', '一次，专注一件事。')}</h2><p>${t('Give an intention your attention. Let the clock take care of the rest.', '把心思放在眼前的事上，让时钟记下你的投入。')}</p></div><button class="button secondary focus-export" data-focus-action="export" type="button" ${state.sessions.length ? '' : 'disabled'}>${icons.download} ${t('Export calendar', '导出日历')}</button></div>
    <div class="focus-timer-card ${active ? 'is-running' : ''}">
      <div class="focus-timer-main">
        <div class="focus-timer-status"><span class="focus-status-dot"></span>${active ? t('YOUR FOCUS IS IN MOTION', '正在专注') : t('READY WHEN YOU ARE', '准备好了，就开始吧')}</div>
        <div class="focus-clock" role="timer" aria-label="${t('Elapsed focus time', '已专注时长')}">${formatDuration(active ? Date.now() - active.startedAt : 0)}</div>
        ${active ? `<h3 class="focus-running-title">${escape(active.title)}</h3><p class="focus-running-since">${escape(t('Started at {time}', '开始于 {time}', { time: new Date(active.startedAt).toLocaleTimeString(getLocale(), { hour: 'numeric', minute: '2-digit' }) }))}</p><button class="button primary focus-start" type="button" data-focus-action="stop">${icons.stop} ${t('Finish session', '结束专注')}</button>` : `
          <form class="focus-form">
            <label class="focus-label" for="focus-item">${t('Choose an item', '选择事项')} <span>${t('optional', '可选')}</span></label>
            <select class="field focus-input" id="focus-item" name="itemId"><option value="">${t('Just a moment of focus', '只想专注片刻')}</option>${state.items.filter((item) => !item.completed).map((item) => `<option value="${escape(item.id)}" ${draftItemId === item.id ? 'selected' : ''}>${escape(item.title)} · ${item.kind === 'matter' ? t('Matter', '生活') : t('Business', '事务')}</option>`).join('')}</select>
            <label class="focus-label" for="focus-title">${t('What are you working on?', '你想专注于什么？')}</label>
            <input class="field focus-input" id="focus-title" name="title" placeholder="${t('Name your intention…', '写下这次专注的目标…')}" value="${escape(draftTitle)}" maxlength="180" autocomplete="off" required>
            <button class="button primary focus-start" type="submit">${icons.play} ${t('Start focusing', '开始专注')}</button>
          </form>`}
      </div>
      <aside class="focus-side-note"><div class="focus-orbit" aria-hidden="true"><i></i><i></i><i></i><span>✳</span></div><p class="focus-eyebrow">${t('TIME, WELL SPENT', '让时间有所收获')}</p><strong>${formatDuration(todayTotal)}</strong><span>${t('completed today', '今日已完成的专注')}</span><p>${t('Small moments of attention', '一点一滴的专注')}<br>${t('make meaningful progress.', '都在积累有意义的进步。')}</p></aside>
    </div>
    <div class="focus-calendar">${calendarMarkup(state, escape)}</div>
    <div class="focus-footnote">${icons.calendar}<p><strong>${t('Your local session calendar.', '保存在本机的专注日历。')}</strong> ${t('Export finished sessions as an .ics file for your calendar app. A live external calendar connection is planned.', '将已完成的专注记录导出为 .ics 文件，即可导入日历应用。外部日历实时同步功能仍在规划中。')}</p></div>
  </section>`;
}

function icsEscape(value) {
  return String(value).replaceAll('\\', '\\\\').replaceAll('\r\n', '\n').replaceAll('\r', '\n').replaceAll('\n', '\\n').replaceAll(';', '\\;').replaceAll(',', '\\,');
}

function utcDate(value) {
  return new Date(value).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function foldLine(line) {
  const encoder = new TextEncoder();
  let result = '';
  let length = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (length + bytes > 75) { result += '\r\n '; length = 1; }
    result += char;
    length += bytes;
  }
  return result;
}

export function sessionsToICS(sessions, now = Date.now()) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Cadence//Focus Sessions//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${icsEscape(t('Cadence focus sessions', 'Cadence 专注记录'))}`];
  for (const session of sessions) {
    const exportEnd = Math.max(Math.ceil(session.endedAt / 1000) * 1000, Math.floor(session.startedAt / 1000) * 1000 + 1000);
    lines.push('BEGIN:VEVENT', `UID:${encodeURIComponent(String(session.id).toWellFormed())}@cadence.local`, `DTSTAMP:${utcDate(now)}`, `DTSTART:${utcDate(session.startedAt)}`, `DTEND:${utcDate(exportEnd)}`, `SUMMARY:${icsEscape(session.title)}`, `DESCRIPTION:${icsEscape(t('Focus session recorded in Cadence.', '在 Cadence 中记录的专注时段。'))}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

export function bindFocus({ root, state, update, escape, toast }) {
  const scope = root.querySelector('.focus-workspace');
  if (!scope) return () => {};
  const notify = (message) => { if (toast) toast(message); };
  const refreshCalendar = () => {
    scope.querySelector('.focus-calendar').innerHTML = calendarMarkup(state, escape);
  };
  const onInput = (event) => {
    if (event.target.id === 'focus-title') draftTitle = event.target.value;
  };
  const onChange = (event) => {
    if (event.target.id !== 'focus-item') return;
    draftItemId = event.target.value;
    const item = state.items.find((entry) => entry.id === draftItemId);
    if (item) {
      draftTitle = item.title;
      scope.querySelector('#focus-title').value = draftTitle;
    }
  };
  const onSubmit = (event) => {
    if (!event.target.matches('.focus-form')) return;
    event.preventDefault();
    const titleInput = scope.querySelector('#focus-title');
    const title = titleInput.value.trim();
    if (!title) { titleInput.setCustomValidity(t('Give this session a name.', '请为这次专注填写名称。')); titleInput.reportValidity(); titleInput.setCustomValidity(''); return; }
    const itemId = scope.querySelector('#focus-item').value || null;
    update((next) => {
      if (!next.timer) next.timer = { title, itemId, startedAt: Date.now() };
    });
    notify(t('Your focus session has started.', '专注计时已开始。'));
  };
  const onClick = (event) => {
    const dayButton = event.target.closest('[data-focus-day]');
    if (dayButton && scope.contains(dayButton)) { selectedDate = dayButton.dataset.focusDay; refreshCalendar(); return; }
    const deleteButton = event.target.closest('[data-focus-delete]');
    if (deleteButton && scope.contains(deleteButton)) {
      const session = state.sessions.find((entry) => entry.id === deleteButton.dataset.focusDelete);
      if (session && window.confirm(t('Delete the session “{title}”? This removes its recorded time.', '删除专注记录“{title}”？这也会移除对应的时间记录。', { title: session.title }))) {
        update((next) => { next.sessions = next.sessions.filter((entry) => entry.id !== session.id); });
        notify(t('Session deleted.', '专注记录已删除。'));
      }
      return;
    }
    const button = event.target.closest('[data-focus-action]');
    if (!button || !scope.contains(button)) return;
    switch (button.dataset.focusAction) {
      case 'previous-week':
      case 'next-week': {
        const direction = button.dataset.focusAction === 'previous-week' ? -7 : 7;
        calendarWeek = addDays(calendarWeek, direction);
        selectedDate = localDate(addDays(dateFromKey(selectedDate), direction));
        refreshCalendar();
        break;
      }
      case 'today':
        selectedDate = localDate(new Date());
        calendarWeek = monday(new Date());
        refreshCalendar();
        break;
      case 'stop':
        update((next) => {
          if (!next.timer) return;
          const timer = next.timer;
          const endedAt = Math.max(Date.now(), timer.startedAt + 1);
          next.sessions.push({ id: crypto.randomUUID(), itemId: timer.itemId, title: timer.title, startedAt: timer.startedAt, endedAt, durationMs: endedAt - timer.startedAt });
          next.timer = null;
          selectedDate = localDate(new Date(timer.startedAt));
          calendarWeek = monday(new Date(timer.startedAt));
        });
        notify(t('Session saved to your calendar.', '专注记录已保存到日历。'));
        break;
      case 'export': {
        if (!state.sessions.length) return;
        const blob = new Blob([sessionsToICS(state.sessions)], { type: 'text/calendar;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `cadence-sessions-${localDate(new Date())}.ics`;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        notify(t('Calendar file exported.', '日历文件已导出。'));
        break;
      }
    }
  };
  scope.addEventListener('input', onInput);
  scope.addEventListener('change', onChange);
  scope.addEventListener('submit', onSubmit);
  scope.addEventListener('click', onClick);
  const tick = state.timer ? setInterval(() => {
    const clock = scope.querySelector('.focus-clock');
    if (clock) clock.textContent = formatDuration(Date.now() - state.timer.startedAt);
  }, 500) : null;
  return () => {
    if (tick !== null) clearInterval(tick);
    scope.removeEventListener('input', onInput);
    scope.removeEventListener('change', onChange);
    scope.removeEventListener('submit', onSubmit);
    scope.removeEventListener('click', onClick);
  };
}
