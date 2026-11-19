import { getState, update } from './store.js';
import { localDate } from './dates.js';
import { t } from './i18n.js';

const kinds = ['daily', 'once'];
const groupTitle = kind => kind === 'daily' ? t('Daily', '每日活动') : t('One-time', '一次性活动');
const groupHint = kind => kind === 'daily'
  ? t('Starts fresh at local midnight.', '每天当地时间零点重置。')
  : t('Stays checked until you reopen it.', '完成后会保持勾选，直到你主动取消。');
const countText = (done, total) => total
  ? t('{done} of {total} done', '已完成 {done}/{total} 项', { done, total }) : t('No activities yet', '暂无活动');

export function activityDone(activity, day) {
  return activity.kind === 'daily' ? activity.completedOn === day : activity.completedOn !== null;
}

function activityRow(activity, day, { icon, escape }) {
  const id = escape(activity.id), title = escape(activity.title);
  const editLabel = escape(t('Edit {title}', '编辑「{title}」', { title: activity.title }));
  return `<li class="activity-row">
    <label class="activity-toggle"><input type="checkbox" data-activity-check="${id}" ${activityDone(activity, day) ? 'checked' : ''}>
      <span class="activity-box" aria-hidden="true">${icon('check')}</span><span class="activity-title">${title}</span></label>
    <button type="button" class="icon-button activity-edit" data-activity-edit="${id}" aria-label="${editLabel}" title="${editLabel}">${icon('pencil')}</button>
  </li>`;
}

function groupPanel(kind, list, day, ui) {
  const activities = list.activities.filter(activity => activity.kind === kind);
  const done = activities.filter(activity => activityDone(activity, day)).length;
  const folded = list.collapsed[kind];
  const addLabel = kind === 'daily' ? t('Add daily activity', '添加每日活动') : t('Add one-time activity', '添加一次性活动');
  return `<section class="checklist-group ${kind}" data-checklist-group="${kind}" aria-labelledby="group-title-${kind}">
    <h2><button type="button" class="group-toggle" data-fold-group="${kind}" aria-expanded="${!folded}" aria-controls="activities-${kind}">
      <span class="group-glyph" aria-hidden="true">${ui.icon(kind === 'daily' ? 'sun' : 'flag')}</span>
      <span class="group-heading-copy"><span class="group-title" id="group-title-${kind}">${groupTitle(kind)}</span><span class="group-count">${countText(done, activities.length)}</span></span>
      <span class="group-chevron">${ui.icon('chevron')}</span></button></h2>
    <div id="activities-${kind}" class="group-body" ${folded ? 'hidden' : ''}>
      <p class="group-hint">${groupHint(kind)}</p>
      <progress class="group-progress" max="${activities.length || 1}" value="${done}" aria-hidden="true"></progress>
      ${activities.length ? `<ul class="activity-list">${activities.map(a => activityRow(a, day, ui)).join('')}</ul>` : `<p class="checklist-empty">${kind === 'daily' ? t('Try a small routine, like reading a page.', '从一个小习惯开始，比如读一页书。') : t('Add something to do once, like booking a visit.', '记下一件只需做一次的事，比如预约看诊。')}</p>`}
      <button type="button" class="button group-add" data-activity-add="${kind}">${ui.icon('plus')} ${addLabel}</button>
    </div></section>`;
}

export function renderChecklist(list, ui) {
  const day = localDate();
  return `<div class="checklist-board" data-checklist-day="${day}">${kinds.map(kind => groupPanel(kind, list, day, ui)).join('')}</div>`;
}

const focusControl = (root, attribute, value) => root.querySelector(`[${attribute}="${CSS.escape(value)}"]`)?.focus({ preventScroll: true });

function activityDialog(activity, initialKind, ui) {
  const { root, modal, openDialog, dialogHeading, confirmDialog, icon, escape, toast } = ui;
  if (!activity && getState().checklist.activities.length >= 10_000) {
    toast(t('Your checklist is full. Remove an activity before adding another.', '清单已满，请先删除一项活动再添加。')); return;
  }
  const title = activity ? t('Edit activity', '编辑活动') : t('New activity', '新建活动');
  const kind = activity?.kind ?? initialKind;
  openDialog(`${dialogHeading(t('CHECKLIST', '行动清单'), title)}<form id="activity-form">
    <label class="field">${t('Activity name', '活动名称')}<input name="title" required maxlength="180" value="${escape(activity?.title ?? '')}" placeholder="${t('What would you like to do?', '你想做些什么？')}" autofocus></label>
    <fieldset class="activity-kinds"><legend>${t('Activity type', '活动类型')}</legend>${kinds.map(k => `<label><input type="radio" name="kind" value="${k}" ${k === kind ? 'checked' : ''}><span>${groupTitle(k)}</span></label>`).join('')}</fieldset>
    <p class="activity-kind-hint" id="activity-kind-hint">${groupHint(kind)}</p>
    <div class="dialog-actions"><button type="button" class="button secondary" data-close>${t('Cancel', '取消')}</button><button type="submit" class="button primary">${icon('check')} ${activity ? t('Save changes', '保存修改') : t('Add activity', '添加活动')}</button></div>
  </form>${activity ? `<div class="item-delete-zone"><button type="button" class="button danger subtle" data-delete-activity>${t('Delete activity', '删除活动')}</button></div>` : ''}`);
  const form = modal.querySelector('form');
  const nameInput = form.elements.title;
  nameInput.addEventListener('input', () => nameInput.setCustomValidity(''));
  form.addEventListener('change', e => {
    if (e.target.name === 'kind') form.querySelector('#activity-kind-hint').textContent = groupHint(e.target.value);
  });
  form.addEventListener('submit', e => {
    e.preventDefault();
    const title = nameInput.value, newKind = form.elements.kind.value;
    if (!title.trim()) { nameInput.setCustomValidity(t('Enter an activity name.', '请输入活动名称。')); nameInput.reportValidity(); return; }
    const id = activity?.id ?? crypto.randomUUID();
    const today = localDate();
    update(state => {
      const list = state.checklist;
      if (activity) {
        const entry = list.activities.find(a => a.id === id);
        if (entry.kind !== newKind) entry.completedOn = activityDone(entry, today) ? today : null;
        Object.assign(entry, { title, kind: newKind });
      } else {
        list.activities.push({ id, title, kind: newKind, completedOn: null });
      }
      list.collapsed[newKind] = false;
    });
    modal.close();
    focusControl(root, 'data-activity-check', id);
    toast(activity ? t('Activity updated.', '活动已更新。') : t('Activity added.', '已添加活动。'));
  });
  modal.querySelector('[data-delete-activity]')?.addEventListener('click', () => {
    confirmDialog(t('Delete this activity?', '删除这项活动？'),
      t('“{title}” will be removed from your checklist.', '「{title}」将从行动清单中移除。', { title: activity.title }),
      t('Delete activity', '删除活动'), () => {
        update(state => { state.checklist.activities = state.checklist.activities.filter(a => a.id !== activity.id); });
        queueMicrotask(() => focusControl(root, 'data-fold-group', activity.kind));
        toast(t('Activity deleted.', '活动已删除。'));
      });
  });
}

export function bindChecklist(ui) {
  const { root, formatDate, toast } = ui;
  const board = root.querySelector('.checklist-board');
  const controller = new AbortController(), options = { signal: controller.signal };
  const activities = new Map(getState().checklist.activities.map(a => [a.id, a]));
  root.addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!button) return;
    const { activityAdd, activityEdit, foldGroup } = button.dataset;
    if (activityAdd) activityDialog(null, activityAdd, ui);
    else if (activityEdit) activityDialog(activities.get(activityEdit), 'daily', ui);
    else if (foldGroup) {
      update(state => { const folds = state.checklist.collapsed; folds[foldGroup] = !folds[foldGroup]; });
      focusControl(root, 'data-fold-group', foldGroup);
    }
  }, options);
  board.addEventListener('change', e => {
    const id = e.target.dataset.activityCheck;
    if (!id) return;
    const checked = e.target.checked;
    update(state => { state.checklist.activities.find(a => a.id === id).completedOn = checked ? localDate() : null; });
    focusControl(root, 'data-activity-check', id);
    toast(checked ? t('Activity checked off.', '已勾选活动。') : t('Activity reopened.', '已取消勾选。'));
  }, options);

  // Midnight is a calendar boundary, not a fixed 24-hour delay. On wake, sync the
  // visible controls in place so a focused checkbox or an unfinished dialog survives.
  let timer;
  function syncDay() {
    clearTimeout(timer);
    const now = new Date(), day = localDate(now);
    if (board.dataset.checklistDay !== day) {
      board.dataset.checklistDay = day;
      root.querySelector('.today-label').textContent = formatDate(now);
      const daily = board.querySelector('[data-checklist-group="daily"]');
      const checks = daily.querySelectorAll('[data-activity-check]');
      let done = 0;
      for (const check of checks) {
        check.checked = activityDone(activities.get(check.dataset.activityCheck), day);
        if (check.checked) done++;
      }
      daily.querySelector('.group-count').textContent = countText(done, checks.length);
      daily.querySelector('progress').value = done;
    }
    const midnight = new Date(now); midnight.setHours(24, 0, 0, 0);
    timer = setTimeout(syncDay, midnight.getTime() - now.getTime());
  }
  window.addEventListener('focus', syncDay, options);
  window.addEventListener('pageshow', syncDay, options);
  document.addEventListener('visibilitychange', syncDay, options);
  syncDay();
  return () => { controller.abort(); clearTimeout(timer); };
}
