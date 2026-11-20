import { t } from './i18n.js';
import { localDate } from './dates.js';

const pad = n => String(n).padStart(2, '0');
const hourLimit = 1_000_000;
export const latestTimestamp = new Date('2100-01-01T00:00:00Z').getTime();

export function localInputTime(stamp) {
  const d = new Date(stamp);
  return `${localDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** Browsers normalize non-existent DST times; match local fields before accepting one. */
export function readLocalTime(value, original) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?$/.test(value)) return NaN;
  const canonical = value.length === 16 ? value + ':00' : value;
  if (Number.isFinite(original) && canonical === localInputTime(original)) return original;
  const stamp = new Date(canonical).getTime();
  return stamp >= 0 && stamp <= latestTimestamp && localInputTime(stamp) === canonical ? stamp : NaN;
}

export function parseTags(text) {
  const tags = [], seen = new Set();
  for (const part of text.split(/[,，]/)) {
    const tag = part.trim(), key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    if (tag.length > 40 || tags.length >= 16) throw new Error(t('Use up to 16 tags, with at most 40 characters each.', '最多可添加 16 个标签，每个标签不超过 40 个字符。'));
    tags.push(tag); seen.add(key);
  }
  return tags;
}

export function projectOptions(state, chosen, escape, keepArchived = false) {
  const empty = `<option value="">${t('No project', '无项目')}</option>`;
  return empty + state.focus.projects.filter(p => !p.archived || (keepArchived && p.id === chosen))
    .map(p => `<option value="${escape(p.id)}" ${p.id === chosen ? 'selected' : ''}>${escape(p.name)}${p.client ? ' · ' + escape(p.client) : ''}${p.archived ? ' · ' + t('Archived', '已归档') : ''}</option>`).join('');
}

export function entryRates(project, fallback) {
  return { rate: project?.rate ?? fallback?.rate ?? 0, costRate: project?.costRate ?? fallback?.costRate ?? 0 };
}

function rateField(name, label, value, currency, escape) {
  return `<label class="field">${label} (${escape(currency)})<input type="number" required min="0" max="${hourLimit}" step="0.01" name="${name}" value="${Number(value) || 0}" inputmode="decimal"></label>`;
}

export function openEntryDialog(ctx, entry, selectedDay, onSave) {
  const { state, modal, openDialog, dialogHeading, escape, update, toast } = ctx;
  const editing = Boolean(entry), now = Date.now();
  const end = selectedDay >= localDate(new Date(now)) ? new Date(now) : new Date(selectedDay + 'T17:00:00');
  end.setSeconds(0, 0);
  const from = entry?.startedAt ?? end.getTime() - 1_800_000, to = entry?.endedAt ?? end.getTime();
  const startLabel = t('Start (local time)', '开始（本地时间）'), endLabel = t('End (local time)', '结束（本地时间）');
  const tagsText = entry?.tags?.join(', ') ?? '';
  const rates = entryRates(null, entry);
  const planOptions = (projectId, selected) => `<option value="">${t('No planned task', '不关联计划任务')}</option>` +
    state.focus.plans.filter(p => p.projectId === (projectId || null) && (p.status !== 'done' || p.id === selected))
      .map(p => `<option value="${escape(p.id)}" ${p.id === selected ? 'selected' : ''}>${escape(p.title)}</option>`).join('');
  openDialog(`${dialogHeading(t('TIME ENTRY', '时间记录'), editing ? t('Edit time entry', '编辑时间记录') : t('Add time manually', '手动添加时间'))}
    <form id="focus-entry-form">
      <label class="field">${t('Description', '描述')}<input name="title" autofocus maxlength="180" required value="${escape(entry?.title ?? '')}"></label>
      <div class="form-grid focus-entry-times">
        <label class="field">${startLabel}<input type="datetime-local" step="1" name="startedAt" required value="${localInputTime(from)}"></label>
        <label class="field">${endLabel}<input type="datetime-local" step="1" name="endedAt" required value="${localInputTime(to)}"></label>
      </div>
      <p class="field-hint" id="entry-length" aria-live="polite"></p>
      <div class="form-grid"><label class="field">${t('Project', '项目')}<select name="projectId">${projectOptions(state, entry?.projectId, escape, true)}</select></label>
        <label class="field">${t('Tags', '标签')}<input name="tags" value="${escape(tagsText)}" maxlength="703" placeholder="${t('Research, writing', '研究，写作')}"></label></div>
      ${state.focus.plans.length ? `<label class="field">${t('Planned task', '计划任务')}<select name="planId">${planOptions(entry?.projectId, entry?.planId)}</select></label>` : ''}
      <label class="check-field"><input type="checkbox" name="billable" ${entry?.billable ? 'checked' : ''}> ${t('Billable time', '可计费时间')}</label>
      <details class="focus-rates"><summary>${t('Hourly rates', '每小时费率')}</summary>
        <p class="field-hint">${t('Project rates are copied into each entry. You can adjust them here.', '系统会将项目费率复制到每条记录，也可在此单独调整。')}</p>
        <div class="form-grid">${rateField('rate', t('Billing rate', '计费费率'), rates.rate, state.focus.currency, escape)}${rateField('costRate', t('Cost rate', '成本费率'), rates.costRate, state.focus.currency, escape)}</div>
      </details>
      <div class="dialog-actions"><button class="button secondary" type="button" data-close>${t('Cancel', '取消')}</button>
        <button class="button primary" type="submit">${editing ? t('Save changes', '保存修改') : t('Save time entry', '保存时间记录')}</button></div>
    </form>`);
  const form = modal.querySelector('#focus-entry-form'), f = form.elements;
  const parse = () => [readLocalTime(f.startedAt.value, entry?.startedAt), readLocalTime(f.endedAt.value, entry?.endedAt)];
  const length = () => {
    const [a,b] = parse();
    form.querySelector('#entry-length').textContent = b > a ? t('Duration: {time}', '时长：{time}', { time: ctx.formatDuration(editing && a === entry.startedAt && b === entry.endedAt ? entry.durationMs : b - a) }) : '';
  };
  const invalid = (input, msg) => { input.setCustomValidity(msg); input.reportValidity(); };
  form.addEventListener('input', () => { for (const input of form.querySelectorAll('input')) input.setCustomValidity(''); length(); });
  f.projectId.addEventListener('change', () => {
    const project = state.focus.projects.find(p => p.id === f.projectId.value);
    if (f.planId) f.planId.innerHTML = planOptions(f.projectId.value, editing && f.projectId.value === (entry.projectId ?? '') ? entry.planId : null);
    const selectedRates = editing && f.projectId.value === (entry.projectId ?? '') ? rates : entryRates(project);
    f.rate.value = selectedRates.rate; f.costRate.value = selectedRates.costRate;
    f.billable.checked = editing && f.projectId.value === (entry.projectId ?? '') ? Boolean(entry.billable) : selectedRates.rate > 0;
  });
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (!f.title.value.trim()) return invalid(f.title, t('Enter a description.', '请输入描述。'));
    const [start, finish] = parse(), originalSpan = editing && start === entry.startedAt && finish === entry.endedAt;
    const badDate = t('Choose a valid local date and time between 1970 and 2100.', '请选择 1970 至 2100 年间有效的本地日期和时间。');
    if (!Number.isFinite(start)) return invalid(f.startedAt, badDate);
    if (!Number.isFinite(finish)) return invalid(f.endedAt, badDate);
    if (finish <= start && !originalSpan) return invalid(f.endedAt, t('The end must come after the start.', '结束时间必须晚于开始时间。'));
    if (finish > Date.now() && !originalSpan) return invalid(f.endedAt, t('Use Plan for future work. This entry must already be finished.', '请在“计划”中安排以后的工作。此处的记录必须已结束。'));
    let tags;
    try { tags = editing && f.tags.value === tagsText ? (entry.tags ?? []) : parseTags(f.tags.value); }
    catch (err) { return invalid(f.tags, err.message); }
    const projectId = f.projectId.value || null;
    const rate = Number(f.rate.value), costRate = Number(f.costRate.value);
    const changes = { title: f.title.value, startedAt: start, endedAt: finish, durationMs: originalSpan ? entry.durationMs : finish - start,
      projectId, tags, billable: f.billable.checked, rate, costRate };
    if (f.planId) changes.planId = f.planId.value || null;
    try {
      update(next => {
        if (editing) {
          const row = next.sessions.find(s => s.id === entry.id);
          if (!row) throw new Error('Missing session');
          if (projectId !== (row.projectId ?? null)) delete row.planId;
          Object.assign(row, changes);
        } else { next.sessions.push({ id: crypto.randomUUID(), itemId: null, ...changes }); }
        onSave(start);
      });
    } catch { toast(t('Could not save the entry. Check its values and try again.', '未能保存记录。请检查数值后重试。')); return; }
    modal.close(); toast(t('Time entry saved.', '时间记录已保存。'));
  });
  length();
}
