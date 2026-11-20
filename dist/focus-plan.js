import { localDate, sessionsOnDay } from './dates.js';
import { t, getLocale } from './i18n.js';

const HOUR = 3_600_000, DAY = 86_400_000;
const statuses = ['planned', 'doing', 'done'];
const statusName = s => ({planned:t('Planned','待开始'), doing:t('In progress','进行中'), done:t('Done','已完成')})[s];
const count = n => new Intl.NumberFormat(getLocale(), {maximumFractionDigits: 2}).format(n);
const hours = n => t('{n} h','{n} 小时',{n:count(n)});
const money = (n, code) => new Intl.NumberFormat(getLocale(), {style:'currency', currency:code}).format(n);
const dayNum = key => Date.parse(key + 'T00:00:00Z') / DAY;
const keyAt = n => new Date(n * DAY).toISOString().slice(0,10);
const shift = (key, n) => keyAt(dayNum(key) + n);
function weekStart(day) { return shift(day, -((new Date(dayNum(day) * DAY).getUTCDay() + 6) % 7)); }
const dateLabel = (key, options = {month:'short',day:'numeric'}) => new Intl.DateTimeFormat(getLocale(), {...options,timeZone:'UTC'}).format(dayNum(key) * DAY);
let boardView = 'board', selectedWeek = null, showArchived = false;

// Calendar day arithmetic (including DST changes) is separate from actual elapsed time.
export function plannedHoursInRange(plan, from, to) {
  const start = dayNum(plan.startDate), end = dayNum(plan.endDate);
  const overlap = Math.max(0, Math.min(end,dayNum(to)) - Math.max(start,dayNum(from)) + 1);
  return plan.hours * overlap / (end - start + 1);
}
export function effectiveCapacity(focus, from, to) {
  const unavailable = (focus.timeOff || []).reduce((sum, d) => sum + (d.date >= from && d.date <= to ? d.hours : 0), 0);
  return { unavailable, available: Math.max(0, focus.weeklyCapacity - unavailable) };
}
function monthStartKey(original, n) {
  const date = new Date(dayNum(original)*DAY), year = date.getUTCFullYear(), month = date.getUTCMonth() + n;
  const last = new Date(Date.UTC(year,month+1,0)).getUTCDate();
  return keyAt(Date.UTC(year,month,Math.min(date.getUTCDate(),last))/DAY);
}
export function occurrences(plan, frequency, copies) {
  if(!['weekly','monthly'].includes(frequency) || !Number.isInteger(copies) || copies<1 || copies>104)
    throw Error(t('Choose 1–104 repeats.','请选择 1 至 104 次重复。'));
  const span = dayNum(plan.endDate)-dayNum(plan.startDate);
  const rows = Array.from({length:copies},(_,i)=>{
    const startDate=frequency==='weekly' ? shift(plan.startDate,7*(i+1)) : monthStartKey(plan.startDate,i+1);
    const endDate=shift(startDate,span);
    if(endDate>'2099-12-31') throw Error(t('The final repeat must finish before 2100.','最后一次任务须在 2100 年前结束。'));
    // A repeat is an independent date-only plan. Never copy a meeting's old clock window or time entries.
    return {title:plan.title, projectId:plan.projectId, hours:plan.hours, status:'planned',startDate,endDate};
  });
  return rows;
}
const sameWorkKey = p => JSON.stringify([p.projectId,p.title,p.startDate,p.endDate]);
const scheduledWindow = p => {
  if(!Number.isFinite(p.scheduledStart) || !Number.isFinite(p.scheduledEnd))return '';
  const full=new Intl.DateTimeFormat(getLocale(),{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}),clock=new Intl.DateTimeFormat(getLocale(),{hour:'numeric',minute:'2-digit'});
  return full.format(p.scheduledStart)+' – '+(localDate(new Date(p.scheduledStart))===localDate(new Date(p.scheduledEnd))?clock:full).format(p.scheduledEnd);
};
export function reschedule(plan,startDate,endDate) {
  if(plan.startDate!==startDate || plan.endDate!==endDate) {
    delete plan.scheduledStart;delete plan.scheduledEnd;
  }
  Object.assign(plan,{startDate,endDate});
}
export function projectActuals(sessions) {
  const projects = new Map(), plans = new Map();
  for (const s of sessions) {
    const time = s.durationMs / HOUR;
    if (s.planId) plans.set(s.planId, (plans.get(s.planId) || 0) + time);
    if (!s.projectId) continue;
    const group = projects.get(s.projectId) || {hours:0, fees:0, costs:0};
    group.hours += time;
    group.fees += time * (s.billable ? s.rate || 0 : 0);
    group.costs += time * (s.costRate || 0);
    projects.set(s.projectId, group);
  }
  return {projects,plans};
}
export function currencyLocked(state) {
  return state.focus.projects.some(p => p.rate || p.costRate || p.budget) ||
    state.sessions.some(s => s.rate || s.costRate) || !!(state.timer?.rate || state.timer?.costRate);
}
function labels(ctx) {
  const {state,escape} = ctx;
  const totals = projectActuals(state.sessions);
  const projectIndex = new Map(state.focus.projects.map(p => [p.id,p]));
  return {...ctx, totals, projectIndex, cur:state.focus.currency, week:selectedWeek || weekStart(localDate()),
    projectName: id => escape(projectIndex.get(id)?.name || t('No project','无项目'))};
}
const button = (action, label, value='', css='secondary', disabled=false) => `<button type="button" class="button ${css}" data-fp-action="${action}" data-fp-id="${value}" ${disabled?'disabled':''}>${label}</button>`;
const note = (en,zh) => `<p class="fp-muted">${t(en,zh)}</p>`;
const heading = (kicker,title) => `<div><p class="fp-overline">${kicker}</p><h3>${title}</h3></div>`;
const actions = extra => `<div class="dialog-actions">${extra || ''}<button type="button" class="button secondary" data-close>${t('Cancel','取消')}</button><button type="submit" class="button primary">${t('Save','保存')}</button></div>`;
const stat = (name,value,detail) => `<div class="fp-stat"><span>${name}</span><strong>${value}</strong><small>${detail}</small></div>`;

function capacityPanel(ctx) {
  const {state,week} = ctx, {focus} = state;
  const end = shift(week,6), today = localDate();
  const planned = focus.plans.reduce((n,p) => n + plannedHoursInRange(p,week,end),0);
  const todayTracked = sessionsOnDay(state.sessions,today).reduce((n,s) => n+s.durationMs/HOUR,0);
  const {unavailable,available} = effectiveCapacity(focus,week,end);
  const free = available - planned;
  const title = focus.weeklyCapacity && free < 0 ? t('Over capacity','超出工时') : t('Unscheduled','尚可安排');
  return `<section class="fp-card fp-capacity"><div class="fp-head">${heading(t('PERSONAL WORKLOAD','个人工作量'),t('Time available','可用工时'))}<div class="fp-project-buttons">${button('time-off',t('Time off & holidays','休假与假日'))}${button('settings',t('Planning settings','计划设置'))}</div></div>
    <div class="fp-week-row"><div class="fp-week-controls">${button('prev',t('Previous week','上周'))}${button('this-week',t('This week','本周'))}${button('next',t('Next week','下周'))}</div>
    <label class="fp-week-date">${t('Week of','选择周')} <input aria-label="${t('Jump to week','跳转至某周')}" data-fp-week type="date" min="1970-01-01" max="2099-12-31" value="${week}"></label></div>
    <div class="fp-stats">${stat(t('Planned this week','本周已计划'),hours(planned),dateLabel(week) + ' – ' + dateLabel(end))}
      ${stat(title,focus.weeklyCapacity?hours(Math.abs(free)):'—',focus.weeklyCapacity?t('{n} available after {off} time off','扣除 {off} 休假，可用 {n}',{n:hours(available),off:hours(unavailable)}):t('Set your weekly capacity','请设置每周可用工时'))}
      ${stat(t('Tracked today','今日已记录'),hours(todayTracked),focus.dailyGoalHours?t('Daily goal: {n}','每日目标：{n}',{n:hours(focus.dailyGoalHours)}):t('No daily goal set','尚未设置每日目标'))}</div>
    ${note('Task estimates are spread evenly across their calendar dates, including weekends.','任务预计工时均匀分摊至起止日期间的每一天，包含周末。')}</section>`;
}
function taskCard(p,ctx) {
  const {escape,totals,state,projectName,projectIndex} = ctx, id = escape(p.id);
  const archived = !!projectIndex.get(p.projectId)?.archived;
  return `<article class="fp-task" draggable="true" data-fp-drag="${id}">
    <button class="fp-task-title" type="button" data-fp-action="edit-task" data-fp-id="${id}">${escape(p.title)}</button>
    <p>${projectName(p.projectId)} · ${scheduledWindow(p)||dateLabel(p.startDate)}${!scheduledWindow(p) && p.endDate!==p.startDate?' – '+dateLabel(p.endDate):''}</p>
    <p>${t('{actual} tracked / {planned} planned','已记录 {actual} / 计划 {planned}',{actual:hours(totals.plans.get(p.id)||0),planned:hours(p.hours)})}</p>
    <div class="fp-task-controls"><label>${t('Status','状态')}<select data-fp-status="${id}" aria-label="${escape(t('Status: {name}','状态：{name}',{name:p.title}))}">${statuses.map(s=>`<option value="${s}" ${s===p.status?'selected':''}>${statusName(s)}</option>`).join('')}</select></label>
    ${p.status !== 'done' && !archived ? button('start',t('Start timer','开始计时'),id,'secondary',!!state.timer) : ''}</div>
  </article>`;
}
function board(ctx) {
  const {state} = ctx;
  return `<div class="fp-board">${statuses.map(s => {
    const tasks=state.focus.plans.filter(p=>p.status===s);
    return `<section class="fp-lane" data-fp-drop-status="${s}"><h4><span class="fp-status-mark ${s}"></span>${statusName(s)} <span class="fp-tally">${count(tasks.length)}</span></h4>
    ${tasks.length ? tasks.map(p=>taskCard(p,ctx)).join('') : `<p class="fp-empty">${t('No tasks here.','暂无任务。')}</p>`}</section>`;
  }).join('')}</div>`;
}
function timeline(ctx) {
  const {state,week,escape,projectName} = ctx, end = shift(week,6);
  const days = Array.from({length:7},(_,i)=>shift(week,i));
  const tasks = state.focus.plans.filter(p=>p.startDate<=end && p.endDate>=week).sort((a,b)=>a.startDate.localeCompare(b.startDate));
  return `<p class="fp-muted">${t('Choose a date to add a task. Drag a bar onto a date to reschedule, or edit its dates directly.','选择日期可新建任务。将任务条拖到日期上，或直接编辑起止日期，即可调整排期。')}</p>
    <div class="fp-timeline"><div class="fp-days">${days.map(k=>`<button type="button" data-fp-action="add-day" data-fp-id="${k}" data-fp-drop-day="${k}" aria-label="${t('Add task on {date}','在{date}添加任务',{date:dateLabel(k)})}"><small>${dateLabel(k,{weekday:'short'})}</small><strong>${Number(k.slice(-2))}</strong></button>`).join('')}</div>
    ${tasks.length ? tasks.map(p=>{
      const left=Math.max(0,dayNum(p.startDate)-dayNum(week)),right=Math.min(6,dayNum(p.endDate)-dayNum(week));
      return `<div class="fp-timeline-row"><button type="button" class="fp-bar ${p.status}" draggable="true" data-fp-drag="${escape(p.id)}" data-fp-action="edit-task" data-fp-id="${escape(p.id)}" style="grid-column:${left+1} / ${right+2}" title="${escape(p.title)}"><strong>${escape(p.title)}</strong><span>${projectName(p.projectId)} · ${scheduledWindow(p) || dateLabel(p.startDate)+'–'+dateLabel(p.endDate)} · ${hours(p.hours)}</span></button></div>`;
    }).join('') : `<p class="fp-empty">${t('No tasks scheduled this week.','本周尚无已安排的任务。')}</p>`}</div>`;
}
function projects(ctx) {
  const {state,escape,totals,cur}=ctx;
  const list=state.focus.projects.filter(p=>showArchived || !p.archived);
  return `<section class="fp-card"><div class="fp-head">${heading(t('CLIENT WORK','客户工作'),t('Projects','项目'))}${button('new-project',t('New project','新建项目'),'','primary')}</div>
    <label class="fp-archive-toggle"><input type="checkbox" data-fp-archived ${showArchived?'checked':''}> ${t('Show archived projects','显示已归档项目')}</label>
    ${list.length ? `<div class="fp-projects">${list.map(p=>{
      const a=totals.projects.get(p.id)||{hours:0,fees:0},curText = m=>money(m,cur);
      return `<article class="fp-project"><div class="fp-project-heading"><div><span class="fp-overline">${escape(p.client || t('Personal project','个人项目'))}</span><h4>${escape(p.name)}</h4></div>${p.archived?`<small>${t('Archived','已归档')}</small>`:''}</div>
      <dl><div><dt>${t('Tracked / estimate','已记录 / 预计')}</dt><dd>${hours(a.hours)} / ${p.estimateHours ? hours(p.estimateHours) : '—'}</dd></div>
      <div><dt>${t('Billable value / fee budget','可计费金额 / 预算')}</dt><dd>${curText(a.fees)} / ${p.budget ? curText(p.budget) : '—'}</dd></div></dl>
      <div class="fp-project-buttons">${button('edit-project',t('Edit project','编辑项目'),escape(p.id))}${button('quote',t('Estimate / quote','估算 / 报价'),escape(p.id))}</div></article>`;
    }).join('')}</div>` : note('Create a project to group client work and compare logged time and billable value with your estimate.','创建项目后，可按客户整理工作，并将已记录时长和可计费金额同预计值比较。')}</section>`;
}
export function renderPlan(raw) {
  const ctx = labels(raw);
  return `<div class="focus-plan">${capacityPanel(ctx)}
    <section class="fp-card"><div class="fp-head">${heading(t('PERSONAL SCHEDULE','个人排程'),t('Planned tasks','计划任务'))}${button('new-task',t('New task','新建任务'),'','primary')}</div>
    <div class="fp-view" role="group" aria-label="${t('Task view','任务视图')}">${['board','timeline'].map(v=>`<button type="button" data-fp-action="${v}" aria-pressed="${boardView===v}">${v==='board'?t('Status board','状态看板'):t('Weekly timeline','每周时间线')}</button>`).join('')}</div>
    ${boardView==='board'?board(ctx):timeline(ctx)}</section>${projects(ctx)}</div>`;
}

const numField = (label,name,value,max,step='0.01') => `<label class="field">${label}<input name="${name}" type="number" inputmode="decimal" value="${value}" min="0" max="${max}" step="${step}" required></label>`;
const inputField = (label,name,value,max,attributes='') => `<label class="field">${label}<input name="${name}" value="${value}" maxlength="${max}" ${attributes}></label>`;
const dateField = (label,name,value) => `<label class="field">${label}<input name="${name}" type="date" min="1970-01-01" max="2099-12-31" value="${value}" required></label>`;
function formDialog(ctx,title,html,save,extras='') {
  const {openDialog,modal,dialogHeading,toast}=ctx;
  openDialog(`${dialogHeading(t('PLANNING','计划管理'),title)}<form class="fp-form">${html}${actions()}</form>${extras}`);
  const form=modal.querySelector('form');
  form.addEventListener('input',e=>e.target.setCustomValidity?.(''));
  form.addEventListener('submit',e=>{
    e.preventDefault();
    try {
      if(save(form)===false) return;
      modal.close(); toast(t('Changes saved.','修改已保存。'));
    } catch(error) {
      toast(t(error.message,'无法保存。请检查名称、日期、工时和金额。'));
    }
  });
  return form;
}
function noteInvalid(input,en,zh) {
  input.setCustomValidity(t(en,zh)); input.reportValidity(); return false;
}
function projectDialog(ctx,p) {
  const {state,escape,update,modal,confirmDialog,toast} = ctx;
  if(!p && state.focus.projects.length>=1000) { toast(t('The project limit is 1,000.','项目数量上限为 1,000。')); return; }
  const currency = state.focus.currency;
  const clients = [...new Set(state.focus.projects.map(x=>x.client).filter(Boolean))].sort();
  const inUse = p && (state.sessions.some(s=>s.projectId===p.id) || state.timer?.projectId===p.id || state.focus.plans.some(q=>q.projectId===p.id));
  const lockedClient = p && (state.sessions.some(s=>s.projectId===p.id) || state.timer?.projectId===p.id);
  const archiveLabel=p?.archived?t('Restore project','恢复项目'):t('Archive project','归档项目');
  formDialog(ctx,p?t('Edit project','编辑项目'):t('New project','新建项目'),`
    ${inputField(t('Project name','项目名称'),'name',escape(p?.name || ''),120,'autofocus required')}
    ${inputField(t('Client (optional)','客户（选填）'),'client',escape(p?.client || ''),120,'list="fp-clients"' + (lockedClient?' readonly aria-describedby="fp-client-note"':''))}
    ${lockedClient?`<p class="fp-muted" id="fp-client-note">${t('This project already has time recorded. Create a new project for another client to keep old bills accurate.','此项目已有计时数据。若要为其他客户计时，请新建项目，以保留原账单的客户信息。')}</p>`:''}
    <datalist id="fp-clients">${clients.map(c=>`<option value="${escape(c)}"></option>`).join('')}</datalist>
    <div class="form-grid">${numField(t('Time estimate (hours)','预计工时（小时）'),'estimateHours',p?.estimateHours||0,1e9)}
    ${numField(t('Fee budget','费用预算')+' ('+ currency +')','budget',p?.budget||0,1e9)}
    ${numField(t('Hourly billable rate','每小时计费单价')+' ('+currency+')','rate',p?.rate||0,1e6)}
    ${numField(t('Hourly cost','每小时成本')+' ('+currency+')','costRate',p?.costRate||0,1e6)}</div>
    ${note('A zero estimate or budget means none is set. New rates apply to future entries; existing entries keep their rates.','预计工时或预算为零表示未设置。新费率仅用于新记录，已有记录保留原费率。')}`,
    f=>{
      const name=f.elements.name.value;
      if(!name.trim()) return noteInvalid(f.elements.name,'Enter a project name.','请输入项目名称。');
      const changes={name,client:f.elements.client.value, estimateHours:f.elements.estimateHours.valueAsNumber,budget:f.elements.budget.valueAsNumber,
        rate:f.elements.rate.valueAsNumber,costRate:f.elements.costRate.valueAsNumber};
      update(next=>{
        if(p) {
          const project=next.focus.projects.find(x=>x.id===p.id);
          if(changes.client !== project.client && (next.sessions.some(s=>s.projectId===p.id) || next.timer?.projectId===p.id)) throw Error(t('A project with tracked time must keep its original client.','已计时的项目须保留原客户。'));
          Object.assign(project,changes);
        }
        else next.focus.projects.push({id:crypto.randomUUID(),...changes,archived:false});
      });
    },p?`<div class="fp-dialog-tools">${button('archive-project',archiveLabel)}${!inUse?button('delete-project',t('Delete project','删除项目'),'','danger subtle'):''}</div>${inUse?note('Archive a project with linked tasks or time entries to keep its history.','含有任务或时间记录的项目可以归档，历史数据将保留。'):''}`:'');
  if(!p) return;
  modal.querySelector('[data-fp-action="archive-project"]').onclick=()=>{
    update(n=>{n.focus.projects.find(a=>p.id===a.id).archived=!p.archived;});modal.close();toast(p.archived?t('Project restored.','项目已恢复。'):t('Project archived. Its history is still available.','项目已归档，历史数据仍保留。'));
  };
  modal.querySelector('[data-fp-action="delete-project"]')?.addEventListener('click',()=>confirmDialog(t('Delete project?','删除项目？'),
    t('“{name}” has no linked tasks or entries.','「{name}」没有关联任务或记录。',{name:p.name}),t('Delete project','删除项目'),()=>update(n=>{
      if(n.sessions.some(s=>s.projectId===p.id) || n.timer?.projectId===p.id || n.focus.plans.some(q=>q.projectId===p.id)) throw Error(t('Archive this linked project instead.','请改为归档此项目。'));
      n.focus.projects=n.focus.projects.filter(x=>x.id!==p.id);
    })));
}
function settingsDialog(ctx) {
  const {state,update,escape} = ctx, f=state.focus;
  const locked=currencyLocked(state);
  const choices=typeof Intl.supportedValuesOf==='function'?Intl.supportedValuesOf('currency'):['USD','CNY','EUR','GBP','JPY','CAD','AUD','INR','CHF','HKD','SGD'];
  formDialog(ctx,t('Planning settings','计划设置'),`<div class="form-grid">
    ${numField(t('Weekly capacity (hours)','每周可用工时（小时）'),'weeklyCapacity',f.weeklyCapacity,168)}
    ${numField(t('Daily goal (hours)','每日记录目标（小时）'),'dailyGoalHours',f.dailyGoalHours,24)}</div>
    <label class="field">${t('Workspace currency','工作区货币')}<select name="currency" ${locked?'disabled':''}>${Array.from(new Set([f.currency,...choices])).map(c=>`<option value="${escape(c)}" ${f.currency===c?'selected':''}>${escape(c)}</option>`).join('')}</select></label>
    ${locked?note('Currency is locked while projects or time entries contain monetary values. Rates are not converted.','项目或时间记录含有金额时不可切换货币。现有金额不会进行汇率换算。'):note('Set capacity or goal to zero to turn it off.','可将每周工时或每日目标设为零以停用。')}`,form=>{
      const currency=form.elements.currency.value;
      update(n=>{
        if(n.focus.currency!==currency && currencyLocked(n)) throw Error(t('Existing rates and budgets must keep their currency.','已有费率和预算不能变更币种。'));
        Object.assign(n.focus,{currency,weeklyCapacity:form.elements.weeklyCapacity.valueAsNumber,dailyGoalHours:form.elements.dailyGoalHours.valueAsNumber});
      });
    });
}
function averageCompleted(focus,sessions,projectId) {
  const actuals=projectActuals(sessions).plans;
  const history=focus.plans.filter(p=>p.projectId===projectId && p.status==='done' && actuals.get(p.id)>0);
  return history.length?{value:history.reduce((n,p)=>n+actuals.get(p.id),0)/history.length,count:history.length}:null;
}
function taskDialog(ctx,p=null,{date=null,duplicate=false}={}) {
  const {state,escape,update,toast,modal,confirmDialog,week}=ctx;
  if((!p || duplicate) && state.focus.plans.length>=10000) {toast(t('The task limit is 10,000.','任务数量上限为 10,000。'));return;}
  const edit=p && !duplicate;
  const defaultDate=date || (selectedWeek && selectedWeek!==weekStart(localDate()) ? week : localDate());
  const start=duplicate?shift(p.startDate,7):p?.startDate || defaultDate, end=duplicate?shift(p.endDate,7):p?.endDate || defaultDate;
  if(start<'1970-01-01' || end>'2099-12-31') {toast(t('Choose a date between 1970 and 2099.','请选择 1970 至 2099 年内的日期。')); return;}
  const extras=edit?`<div class="fp-dialog-tools">${button('copy-task',t('Copy to next week','复制到下一周'))}${button('repeat-task',t('Repeat task','重复任务'))}${button('delete-task',t('Delete task','删除任务'),'','danger subtle')}</div>`:'';
  const form=formDialog(ctx,edit?t('Edit planned task','编辑计划任务'):duplicate?t('Copy task to next week','复制任务到下一周'):t('New planned task','新建计划任务'),`
    ${inputField(t('Task name','任务名称'),'title',escape(p?.title || ''),180,'autofocus required')}
    <div class="form-grid"><label class="field">${t('Project','项目')}<select name="projectId"><option value="">${t('No project','无项目')}</option>
      ${state.focus.projects.filter(x=>!x.archived || x.id===p?.projectId).map(x=>`<option value="${escape(x.id)}" ${x.id===p?.projectId?'selected':''}>${escape(x.name)}${x.client?' · '+escape(x.client):''}${x.archived?' · '+t('Archived','已归档'):''}</option>`).join('')}</select></label>
    <label class="field">${t('Status','状态')}<select name="status">${statuses.map(s=>`<option value="${s}" ${s===(edit?p.status:'planned')?'selected':''}>${statusName(s)}</option>`).join('')}</select></label></div>
    <div class="form-grid">${dateField(t('Start date','开始日期'),'startDate',start)}${dateField(t('End date','结束日期'),'endDate',end)}</div>
    ${scheduledWindow(p||{}) ? `<p class="fp-muted">${t('Original calendar time: {range}. Moving or copying this task creates a date-only plan.','原日历时间：{range}。改期或复制后，任务仅保留日期。',{range:scheduledWindow(p)})}</p>` : ''}
    ${numField(t('Estimated hours (total)','预计总工时'),'hours',p?.hours ?? 1,1e6)}
    <div class="fp-history" hidden><p></p><button type="button" class="button secondary">${t('Use this estimate','采用该估算')}</button></div>`,
  f=>{
    const title=f.elements.title.value, startDate=f.elements.startDate.value, endDate=f.elements.endDate.value;
    if (!title.trim()) return noteInvalid(f.elements.title,'Enter a task name.','请输入任务名称。');
    if(endDate<startDate) return noteInvalid(f.elements.endDate,'End date must be on or after the start date.','结束日期不能早于开始日期。');
    const changes={title,startDate,endDate,hours:f.elements.hours.valueAsNumber,status:f.elements.status.value,projectId:f.elements.projectId.value||null};
    update(n=>{
      if(edit) {
        const entry=n.focus.plans.find(x=>x.id===p.id);
        reschedule(entry,startDate,endDate);Object.assign(entry,changes);
      }
      else n.focus.plans.push({id:crypto.randomUUID(),...changes});
    });
  },extras);
  form.elements.startDate.addEventListener('change',()=>{
    if(form.elements.endDate.value===form.elements.endDate.defaultValue && form.elements.endDate.value<form.elements.startDate.value) form.elements.endDate.value=form.elements.startDate.value;
    form.elements.endDate.min=form.elements.startDate.value || '1970-01-01';
  });
  const history=form.querySelector('.fp-history');
  function refreshEstimate() {
    const result=averageCompleted(state.focus,state.sessions,form.elements.projectId.value || null);
    history.hidden=!result;
    if(result) {
      history.querySelector('p').textContent=t('Average tracked time for {n} completed tasks in this project: {time}.','此项目 {n} 项已完成任务的平均记录时长为 {time}。',{n:result.count,time:hours(result.value)});
      history.querySelector('button').onclick=()=>{form.elements.hours.value=Math.min(1e6,Math.round(result.value*100)/100);};
    }
  }
  form.elements.projectId.addEventListener('change',refreshEstimate); refreshEstimate();
  if(!edit) return;
  modal.querySelector('[data-fp-action="repeat-task"]').onclick=()=>repeatDialog(ctx,p);
  modal.querySelector('[data-fp-action="copy-task"]').onclick=()=>taskDialog(ctx,p,{duplicate:true});
  modal.querySelector('[data-fp-action="delete-task"]').onclick=()=>confirmDialog(t('Delete planned task?','删除计划任务？'),
    t('Remove “{name}” from the plan? Its tracked time will be kept.','从计划中删除「{name}」？已记录的工时将保留。',{name:p.title}),t('Delete task','删除任务'),()=>update(n=>{
      n.focus.plans=n.focus.plans.filter(x=>x.id!==p.id);
      if(n.timer?.planId===p.id)n.timer.planId=null;
      for(const s of n.sessions)if(s.planId===p.id)s.planId=null;
    }));
}

// A portable client document, with no private cost rates, tracked tasks or active code.
export function quoteDocument(p,cur,escape,day=localDate()) {
  const words=t('Project estimate','项目报价估算'), fee=p.estimateHours*p.rate;
  return `<!doctype html><html lang="${getLocale()}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${words} · ${escape(p.name)}</title><style>
  body{font:16px/1.6 system-ui,sans-serif;color:#24382d;max-width:720px;margin:8vh auto;padding:24px}h1{font-family:Georgia,serif;font-size:2.6rem;line-height:1.2}header,p,td,th,h1{overflow-wrap:anywhere}small{color:#516659}table{border-collapse:collapse;width:100%;margin:2rem 0}td,th{text-align:left;border-bottom:1px solid #bacabf;padding:10px 2px}strong{font-size:1.25rem}@media print{body{margin:0}}</style>
  <header><small>Cadence · ${words} · ${day}</small><h1>${escape(p.name)}</h1>${p.client?`<p>${t('Prepared for','客户')}：${escape(p.client)}</p>`:''}</header><table>
  <tr><th scope="row">${t('Estimated time','预计工时')}</th><td>${hours(p.estimateHours)}</td></tr>
  <tr><th scope="row">${t('Hourly rate','每小时计费单价')}</th><td>${money(p.rate,cur)}</td></tr>
  </table><p><strong>${t('Estimated fee','预计费用')}：${money(fee,cur)} ${escape(cur)}</strong></p><p>${t('Estimate based on hours × hourly rate. This is not an invoice.','预计费用为工时乘以小时单价。此报价单不是发票。')}</p></html>`;
}
function quoteDialog(ctx,p) {
  const {escape,state,openDialog,dialogHeading,modal} = ctx;
  if(!p.estimateHours || !p.rate) {
    openDialog(`${dialogHeading(t('PROJECT ESTIMATE','项目估算'),t('Prepare a quote','准备报价'))}${note('Set estimated hours and a billable rate for this project before creating a quote.','请先设置项目的预计工时和计费单价，再生成报价。')}<div class="dialog-actions"><button class="button secondary" data-close>${t('Close','关闭')}</button>${button('estimate-settings',t('Edit project','编辑项目'),'','primary')}</div>`);
    modal.querySelector('[data-fp-action="estimate-settings"]').onclick=()=>projectDialog(ctx,p); return;
  }
  const currency=state.focus.currency;
  openDialog(`${dialogHeading(t('PROJECT ESTIMATE','项目估算'),escape(p.name))}<p>${escape(p.client || t('Personal project','个人项目'))}</p>
    <div class="fp-quote"><strong>${money(p.estimateHours*p.rate,currency)} ${currency}</strong><p>${hours(p.estimateHours)} × ${money(p.rate,currency)} / ${t('hour','小时')}</p></div>
    ${note('Download a printable quote. Open it in your browser to print it or save a PDF. Your internal costs are not included.','下载可打印的报价单，在浏览器中打开即可打印或另存为 PDF。文件不会包含内部成本。')}
    <div class="dialog-actions"><button class="button secondary" data-close>${t('Close','关闭')}</button>${button('save-quote',t('Download quote','下载报价单'),'','primary')}</div>`);
  modal.querySelector('[data-fp-action="save-quote"]').onclick=()=>{
    const blob=new Blob([quoteDocument(p,currency,escape)],{type:'text/html;charset=utf-8'}), url=URL.createObjectURL(blob);
    const a=document.createElement('a'); a.href=url; a.download='cadence-estimate-'+localDate()+'.html';
    document.body.append(a); a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
}
export function taskTimer(task,project,now) {
  return {itemId:null,title:task.title,startedAt:now,projectId:task.projectId,tags:[],billable:!!project?.rate,rate:project?.rate||0,costRate:project?.costRate||0,planId:task.id};
}
export function bindPlan(raw) {
  const ctx=labels(raw), {root,state,update,toast}=ctx, scope=root.querySelector('.focus-plan');
  if(!scope) return ()=>{};
  const listeners = new AbortController(), options={signal:listeners.signal};
  const redraw=()=>{if(ctx.render) ctx.render();};
  const focusAfter=(attribute,value)=> root.querySelector(`[${attribute}="${CSS.escape(value)}"]`)?.focus({preventScroll:true});
  function navigateWeek(date) {
    if(!date || date<'1969-12-29' || date>'2099-12-31') return;
    selectedWeek=weekStart(date);redraw();
  }
  scope.addEventListener('change',event=>{
    const el=event.target;
    if(el.matches('[data-fp-archived]')) {showArchived=el.checked;redraw();root.querySelector('[data-fp-archived]')?.focus({preventScroll:true});}
    if(el.matches('[data-fp-week]') && el.validity.valid) {navigateWeek(el.value);root.querySelector('[data-fp-week]')?.focus({preventScroll:true});}
    if(el.matches('[data-fp-status]')) {
      const id=el.dataset.fpStatus;
      update(n=>{n.focus.plans.find(p=>p.id===id).status=el.value;});
      focusAfter('data-fp-status',id);
    }
  },options);
  scope.addEventListener('click',event=>{
    const el=event.target.closest('[data-fp-action]');if(!el) return;
    const action=el.dataset.fpAction,id=el.dataset.fpId;
    const project=ctx.projectIndex.get(id), plan=state.focus.plans.find(p=>p.id===id);
    switch(action) {
      case 'settings': settingsDialog(ctx);break;
      case 'time-off': timeOffDialog(ctx);break;
      case 'prev': case 'next': navigateWeek(shift(ctx.week,action==='prev'?-7:7));focusAfter('data-fp-action',action);break;
      case 'this-week': navigateWeek(localDate());focusAfter('data-fp-action',action);break;
      case 'timeline': case 'board': boardView=action;redraw();focusAfter('data-fp-action',action);break;
      case 'new-project': projectDialog(ctx);break;
      case 'edit-project': if(project)projectDialog(ctx,project);break;
      case 'quote': if(project)quoteDialog(ctx,project);break;
      case 'new-task': taskDialog(ctx);break;
      case 'add-day': taskDialog(ctx,null,{date:id});break;
      case 'edit-task': if(plan)taskDialog(ctx,plan);break;
      case 'start':
        if(!plan || state.timer || ctx.projectIndex.get(plan.projectId)?.archived) return;
        ctx.selectFocusView?.('track');
        update(n=>{
          if(n.timer) return;
          const task=n.focus.plans.find(a=>a.id===id), p=n.focus.projects.find(a=>a.id===task.projectId);
          if(p?.archived) return;
          n.timer=taskTimer(task,p,Date.now());task.status='doing';
        });
        toast(t('Timer started for this task.','已开始为此任务计时。'));break;
    }
  },options);
  let dragged=null;
  scope.addEventListener('dragstart',e=>{
    const card=e.target.closest('[data-fp-drag]');if(!card) return;
    dragged=card.dataset.fpDrag;e.dataTransfer.setData('text/plain',dragged);e.dataTransfer.effectAllowed='move';
  },options);
  scope.addEventListener('dragend',()=>{dragged=null;},options);
  scope.addEventListener('dragover',e=>{if(dragged && e.target.closest('[data-fp-drop-status],[data-fp-drop-day]')) e.preventDefault();},options);
  scope.addEventListener('drop',e=>{
    const dest=e.target.closest('[data-fp-drop-status],[data-fp-drop-day]'),id=dragged;dragged=null;
    if(!dest || !id)return;e.preventDefault();
    const original=state.focus.plans.find(p=>p.id===id); if(!original)return;
    const day=dest.dataset.fpDropDay, end=day?shift(day,dayNum(original.endDate)-dayNum(original.startDate)):null;
    if(day && (day<'1970-01-01' || end>'2099-12-31'))return;
    update(n=>{
      const p=n.focus.plans.find(p=>p.id===id);
      if(day) reschedule(p,day,end); else p.status=dest.dataset.fpDropStatus;
    });
    toast(t('Task moved.','任务已移动。'));
  },options);
  return ()=>listeners.abort();
}

function timeOffDialog(ctx) {
  const {state,modal,update,week}=ctx, entries=state.focus.timeOff || [];
  const byDate=new Map(entries.map(d=>[d.date,d.hours]));
  const initial=selectedWeek && selectedWeek!==weekStart(localDate()) ? week : localDate();
  const inWeek=entries.filter(d=>d.date>=week && d.date<=shift(week,6)).sort((a,b)=>a.date.localeCompare(b.date));
  const form=formDialog(ctx,t('Time off & holidays','休假与假日'),`
    ${note('Enter unavailable hours for a day off, public holiday or appointment. They reduce that week’s capacity. Enter zero to remove a date.','输入休假、节假日或预约占用的小时数，系统将从当周可用工时中扣除。输入零即可移除该日期。')}
    <div class="form-grid">${dateField(t('Date','日期'),'date',initial)}${numField(t('Unavailable hours','不可用工时'),'hours',byDate.get(initial)??8,24)}</div>
    ${inWeek.length?`<section class="fp-history"><h4>${t('Time off this week','本周休假')}</h4><div class="fp-project-buttons">${inWeek.map(d=>`<button type="button" class="button secondary" data-edit-off="${d.date}">${dateLabel(d.date)} · ${hours(d.hours)}</button>`).join('')}</div></section>`:''}`,
  f=>{
    const date=f.elements.date.value,value=f.elements.hours.valueAsNumber;
    update(n=>{
      const list=n.focus.timeOff||[], prev=list.find(d=>d.date===date);
      if(value===0)n.focus.timeOff=list.filter(d=>d.date!==date);
      else if(prev)prev.hours=value;
      else {
        if(list.length>=3660)throw Error(t('The limit is 3,660 time-off dates. Remove a date first.','最多可记录 3,660 个休假日期，请先移除一项。'));
        n.focus.timeOff=[...list,{date,hours:value}];
      }
    });
  });
  function load(date){form.elements.date.value=date;form.elements.hours.value=byDate.get(date)??8;}
  form.elements.date.addEventListener('change',()=>load(form.elements.date.value));
  for(const b of modal.querySelectorAll('[data-edit-off]')) b.onclick=()=>{load(b.dataset.editOff);form.elements.hours.focus();};
}
function repeatDialog(ctx,p) {
  const {state,update,escape}=ctx;
  function newRows(existing,cadence,n) {
    const keys=new Set(existing.map(sameWorkKey));
    return occurrences(p,cadence,n).filter(d=>!keys.has(sameWorkKey(d)));
  }
  const form=formDialog(ctx,t('Repeat task','重复任务'),`<p>${escape(p.title)}</p>
    <div class="form-grid"><label class="field">${t('Repeat every','重复周期')}<select name="frequency">
      <option value="weekly">${t('Week','每周')}</option><option value="monthly">${t('Month','每月')}</option></select></label>
      ${numField(t('Additional occurrences','新增次数'),'copies',4,104,1)}</div>
    <p data-repeat-preview class="fp-history" role="status"></p>
    ${note('Copies keep the project and estimated hours, and can be edited separately. They contain no logged time or meeting hours. Matching copies are skipped.','各副本保留项目和预计工时，可单独编辑。副本不包含已记录的工时或具体会议时间。相同副本会自动跳过。')}`,
  f=>{
    const freq=f.elements.frequency.value,n=f.elements.copies.valueAsNumber;
    const upcoming=newRows(state.focus.plans,freq,n);
    if(!upcoming.length)return noteInvalid(f.elements.copies,'Those occurrences already exist.','这些日期的任务已存在。');
    update(draft=>{
      const list=draft.focus.plans, created=newRows(list,freq,n);
      if(list.length+created.length>10000)throw Error(t('Not enough room for all repeats (10,000 task limit).','任务上限为 10,000，无法添加全部副本。'));
      list.push(...created.map(q=>({id:crypto.randomUUID(),...q})));
    });
  });
  form.elements.copies.min='1';
  const preview=()=>{
    const el=form.querySelector('[data-repeat-preview]');
    try {
      const rows=newRows(state.focus.plans,form.elements.frequency.value,form.elements.copies.valueAsNumber);
      el.textContent=rows.length?t('{n} new tasks: {first} to {last}.','将新增 {n} 项任务：{first} 至 {last}。',{n:rows.length,first:rows[0].startDate,last:rows.at(-1).endDate}):t('All matching occurrences already exist.','所有匹配的任务均已存在。');
    }catch(e){el.textContent=e.message;}
  };
  form.addEventListener('input',()=>{form.elements.copies.setCustomValidity('');preview();});preview();
}
