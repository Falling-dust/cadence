import { getLocale, t } from './i18n.js';
import { localDate } from './dates.js';

const HOUR = 3_600_000;
const PAGE_SIZE = 25;
const defaults = () => ({ period: 'month', from: '', to: '', project: '', client: '', tag: '', billing: '', group: 'project', page: 1 });
let filters = defaults();

function midnight(date) { return new Date(date.getFullYear(), date.getMonth(), date.getDate()); }
function plusDays(date, n) { return new Date(date.getFullYear(), date.getMonth(), date.getDate() + n); }
function monday(date) { return plusDays(date, -((date.getDay() + 6) % 7)); }
function parseDay(key) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const [y, m, d] = key.split('-').map(Number), value = new Date(y, m - 1, d);
  return localDate(value) === key ? value : null;
}
export function reportWindow(f, now = new Date()) {
  const day = midnight(now);
  if (f.period === 'all') return { from: -Infinity, until: Infinity };
  if (f.period === 'today') return { from: +day, until: +plusDays(day, 1) };
  if (f.period === 'week') { const start = monday(day); return { from: +start, until: +plusDays(start, 7) }; }
  if (f.period === 'custom') {
    const start = parseDay(f.from), end = parseDay(f.to);
    return start && end && start <= end ? { from: +start, until: +plusDays(end, 1) } : null;
  }
  const year = day.getFullYear(), month = day.getMonth();
  return { from: +new Date(year, month, 1), until: +new Date(year, month + 1, 1) };
}
const precisions = new Map();
function factor(currency) {
  if (!precisions.has(currency)) {
    const { maximumFractionDigits } = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions();
    precisions.set(currency, 10 ** maximumFractionDigits);
  }
  return precisions.get(currency);
}
const moneyFormats = new Map();
function money(minor, currency) {
  const key = getLocale() + currency;
  if (!moneyFormats.has(key)) moneyFormats.set(key, new Intl.NumberFormat(getLocale(), {style:'currency',currency}));
  return moneyFormats.get(key).format(minor / factor(currency));
}
function duration(ms) {
  const n = Math.floor(ms / 1000), hrs = Math.floor(n / 3600), mins = Math.floor(n / 60) % 60, secs = n % 60;
  if (hrs) return t('{h}h {m}m', '{h}时{m}分', {h: hrs, m: mins});
  if (mins) return t('{m}m {s}s', '{m}分{s}秒', {m: mins, s: secs});
  return t('{s}s','{s}秒',{s:secs});
}
const noProject = () => t('No project', '未分配项目');
const noClient = () => t('No client', '未指定客户');
const emptyTotals = () => ({ duration: 0, billable: 0, revenue: 0, cost: 0, count: 0 });
function add(totals, row) {
  totals.duration += row.duration; totals.billable += row.billable; totals.revenue += row.revenue; totals.cost += row.cost; totals.count++;
  return totals;
}

// Slice the *recorded* duration and its historical rates, not just wall time.
// Cumulative rounding makes adjacent date ranges add back up to the whole entry.
function slice(session, from, until, scale) {
  const a = session.startedAt, b = session.endedAt, start = Math.max(from, a), end = Math.min(until, b);
  if (b === a ? a < from || a >= until : start >= end) return null;
  const at = bound => b === a ? 0 : Math.round(session.durationMs * ((bound - a) / (b - a)));
  const before = at(start), after = at(end), duration = after - before;
  const fee = rate => Math.round((after / HOUR) * rate * scale) - Math.round((before / HOUR) * rate * scale);
  return { start, end, duration, billable: session.billable ? duration : 0, revenue: session.billable ? fee(session.rate ?? 0) : 0, cost: fee(session.costRate ?? 0) };
}
export function buildReport(state, f, now = new Date()) {
  const window = reportWindow(f, now), currency = state.focus.currency, scale = factor(currency);
  const projects = new Map(state.focus.projects.map(p => [p.id, p])), actuals = new Map(), rows = [], totals = emptyTotals();
  const groups = new Map();
  const groupAdd = (id, label, row) => {
    let bucket = groups.get(id);
    if (!bucket) { bucket = { id, label, ...emptyTotals() }; groups.set(id, bucket); }
    add(bucket, row);
  };
  for (const session of state.sessions) {
    const project = projects.get(session.projectId), client = project?.client ?? '';
    if (project) actuals.set(project.id, (actuals.get(project.id) ?? 0) + session.durationMs);
    if (!window || (f.project && f.project !== session.projectId) || (f.client && f.client !== client) ||
        (f.tag && !session.tags?.includes(f.tag)) || (f.billing && !!session.billable !== (f.billing === 'yes'))) continue;
    const span = slice(session, window.from, window.until, scale);
    if (!span) continue;
    const row = { ...span, session, project, client };
    rows.push(row); add(totals, row);
    if (f.group === 'day' || f.group === 'week') {
      let cursor = span.start;
      do {
        const date = new Date(cursor), base = f.group === 'day' ? midnight(date) : monday(date);
        const next = Math.min(+plusDays(base, f.group === 'day' ? 1 : 7), span.end);
        const piece = span.start === span.end ? span : slice(session, cursor, next, scale);
        groupAdd(localDate(base), localDate(base), piece);
        cursor = next;
      } while (cursor < span.end);
    } else if (f.group === 'client') { groupAdd(client || null, client || noClient(), row); }
    else { groupAdd(project?.id ?? null, project ? project.name : noProject(), row); }
  }
  rows.sort((a,b) => b.start - a.start || a.session.id.localeCompare(b.session.id));
  const dateGrouping = f.group === 'day' || f.group === 'week';
  const grouped = [...groups.values()].sort((a,b) => dateGrouping ? b.id.localeCompare(a.id) : b.duration - a.duration || a.label.localeCompare(b.label, getLocale()));
  return { rows, totals, groups: grouped, currency, window, actuals };
}

function csvCell(value) {
  const raw = String(value ?? '');
  const safe = typeof value === 'string' && (/^[\s\uFEFF]*[=+@-]/.test(raw) || /^[\t\r\n]/.test(raw)) ? "'" + raw : raw;
  return '"' + safe.replaceAll('"','""') + '"';
}
export function reportCSV(report) {
  const c = report.currency, scale = factor(c), decimal = Math.log10(scale);
  const headers = [t('Title','标题'),t('Project','项目'),t('Client','客户'),t('Tags','标签'),t('Start (ISO)','开始（ISO）'),t('End (ISO)','结束（ISO）'),
    t('Recorded seconds','记录秒数'),t('Billable','计费'),t('Hourly rate','每小时费率'),t('Hourly cost','每小时成本'),t('Revenue','收入'),t('Cost','成本'),t('Currency','币种')];
  const lines = report.rows.map(r => [r.session.title, r.project?.name ?? '', r.client, (r.session.tags ?? []).join(', '),
    new Date(r.start).toISOString(), new Date(r.end).toISOString(), r.duration / 1000, r.session.billable ? t('Yes','是') : t('No','否'),
    r.session.rate ?? 0, r.session.costRate ?? 0, (r.revenue / scale).toFixed(decimal), (r.cost / scale).toFixed(decimal), c]);
  return '\uFEFF' + [headers, ...lines].map(fields => fields.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
function periodLabel(window) {
  if (!window) return t('Incomplete date range','日期范围不完整');
  if (!Number.isFinite(window.from)) return t('All dates','所有日期');
  const start = localDate(new Date(window.from)), end = localDate(new Date(window.until - 1));
  return start === end ? start : start + ' – ' + end;
}
export function invoiceRows(report, client) {
  return client ? report.rows.filter(row => row.session.billable === true && row.client === client).sort((a,b) => a.start - b.start) : [];
}
function ordered(list) { return [...new Set(list.filter(Boolean))].sort((a,b) => a.localeCompare(b,getLocale())); }
function option(value, label, selected, e) { return `<option value="${e(value)}"${selected === value ? ' selected' : ''}>${e(label)}</option>`; }
const fieldSelect = (name,label,options) => `<label class="fr-field"><span>${label}</span><select data-fr-field="${name}" name="${name}">${options}</select></label>`;
function filterBar(state, f, e) {
  const projects = state.focus.projects, tags = ordered(state.sessions.flatMap(s => s.tags ?? []));
  const select = (name,label,choices) => fieldSelect(name,label,choices.map(([val,l]) => option(val,l,f[name],e)).join(''));
  return `<section class="fr-filterbar" aria-label="${t('Report filters','报表筛选')}">
    ${select('period', t('Date range','日期范围'), [['today',t('Today','今天')],['week',t('This week','本周')],['month',t('This month','本月')],['all',t('All time','全部时间')],['custom',t('Custom dates','自定义日期')]])}
    ${f.period === 'custom' ? ['from','to'].map((key,i) => `<label class="fr-field"><span>${i ? t('Through','截止日期') : t('From','开始日期')}</span><input type="date" data-fr-field="${key}" value="${e(f[key])}"></label>`).join('') : ''}
    ${select('project', t('Project','项目'), [['',t('All projects','所有项目')],...projects.map(p=>[p.id,p.client ? p.name + ' · ' + p.client : p.name])])}
    ${select('client', t('Client','客户'), [['',t('All clients','所有客户')], ...ordered(projects.map(p=>p.client)).map(v=>[v,v])])}
    ${select('tag', t('Tag','标签'), [['',t('All tags','所有标签')],...tags.map(v=>[v,v])])}
    ${select('billing',t('Billing','计费状态'),[['',t('All entries','全部记录')],['yes',t('Billable','可计费')],['no',t('Non-billable','不可计费')]])}
    <button type="button" class="fr-reset" data-fr-action="reset">${t('Reset filters','重置筛选')}</button></section>`;
}
const displayDate = n => new Date(n).toLocaleDateString(getLocale(),{year:'numeric',month:'short',day:'numeric'});
const displayTime = n => new Date(n).toLocaleTimeString(getLocale(),{hour:'2-digit',minute:'2-digit'});
function entryTime(row) {
  const cross = localDate(new Date(row.start)) !== localDate(new Date(row.end));
  return displayDate(row.start) + ' · ' + displayTime(row.start) + ' – ' + (cross ? displayDate(row.end) + ' ' : '') + displayTime(row.end);
}
const spread = (rows, e) => rows.map(r => `<tr><th scope="row">${e(r.session.title)}<small>${e(entryTime(r))}</small></th><td>${e(r.project?.name ?? noProject())}<small>${e([r.client,...(r.session.tags ?? [])].filter(Boolean).join(' · '))}</small></td><td>${duration(r.duration)}<small>${r.session.billable ? t('Billable','可计费') : t('Non-billable','不可计费')}</small></td></tr>`).join('');
const groupingChoices = () => [['project',t('Project','项目')],['client',t('Client','客户')],['day',t('Day','日')],['week',t('Week (Monday)','周（周一开始）')]];
function insight(report) {
  if (!report.rows.length) return '';
  const portion = Math.round(100 * report.totals.billable / (report.totals.duration || 1));
  let copy = t('{p}% of the recorded time in this selection was billable.', '所选记录中，{p}% 的时间可计费。',{p:portion});
  const candidates = [...new Set(report.rows.map(r=>r.project).filter(p=>p?.estimateHours > 0))].map(p=>({p,ratio:report.actuals.get(p.id) / (p.estimateHours * HOUR)})).sort((a,b)=>b.ratio-a.ratio);
  if (candidates.length) {
    const {p,ratio} = candidates[0];
    copy += ' ' + t('Across all dates, “{name}” has used {pct}% of its {hours}-hour estimate.', '按全部日期统计，「{name}」已用去预计 {hours} 小时的 {pct}%。',{name:p.name,pct:Math.round(ratio*100),hours:p.estimateHours});
  }
  return copy;
}
function summaryCards(report, e) {
  const s = report.totals, c = report.currency;
  const pct = s.revenue ? ' · ' + new Intl.NumberFormat(getLocale(),{style:'percent',maximumFractionDigits:1}).format((s.revenue-s.cost)/s.revenue) : '';
  return `<div class="fr-cards">${[[t('Tracked time','已记录时间'),duration(s.duration),t('{n} entries','{n} 条记录',{n:s.count})],
    [t('Billable time','可计费时间'),duration(s.billable),t('{d} non-billable','不可计费：{d}',{d:duration(s.duration-s.billable)})],
    [t('Billable value','可计费金额'),money(s.revenue,c),t('Recorded cost: {amount}','记录成本：{amount}',{amount:money(s.cost,c)})],
    [t('Estimated profit','预计利润'),money(s.revenue-s.cost,c),t('Value less cost','计费金额减成本')+pct]].map(([label,value,note])=>`<div class="fr-stat"><span>${label}</span><strong>${e(value)}</strong><small>${e(note)}</small></div>`).join('')}</div>`;
}
function body(state, f, e) {
  const report = buildReport(state, f), has = !!report.rows.length;
  const invoiceClients = ordered(report.rows.filter(r=>r.session.billable).map(r=>r.client));
  const groupSelect = fieldSelect('group',t('Group by','分组依据'),groupingChoices().map(([k,l])=>option(k,l,f.group,e)).join(''));
  const maxPages = Math.max(1,Math.ceil(report.rows.length/PAGE_SIZE)), page = Math.min(f.page,maxPages);
  return `<div class="fr-heading"><div><h2>${t('Time reports','时间报表')}</h2><p>${t('Explore your recorded time, its cost, and what you can bill.', '查看已记录的工作时间、成本和可向客户收取的金额。')}</p></div>
    <div class="fr-actions"><button type="button" class="button secondary" data-fr-action="csv" ${has?'':'disabled'}>${t('Export CSV','导出 CSV')}</button>
    <button type="button" class="button secondary" data-fr-action="print" ${has?'':'disabled'}>${t('Print report','打印报表')}</button>
    <button type="button" class="button primary" data-fr-action="invoice" ${invoiceClients.length?'':'disabled'}>${t('Create invoice','生成账单')}</button></div></div>
    ${filterBar(state,f,e)}
    ${!report.window ? `<p class="fr-warning" role="status">${t('Enter a start date and an end date on or after it.', '请输入开始日期，结束日期不能早于开始日期。')}</p>` : ''}
    ${summaryCards(report,e)}
    ${!has ? `<p class="fr-empty">${t('No finished entries match these filters. Record time in Track or try a different date range.', '没有符合条件的已完成记录。可在计时页记录时间，或更改日期范围。')}</p>` :
    `<section class="fr-panel"><div class="fr-panel-heading"><div><h3>${t('Time breakdown','时间分布')}</h3><p>${e(periodLabel(report.window))}</p></div>${groupSelect}</div>
    <div class="fr-table-scroll" role="region" tabindex="0" aria-label="${t('Time breakdown','时间分布')}"><table class="fr-table"><thead><tr><th>${groupingChoices().find(([key])=>key===f.group)[1]}</th><th>${t('Tracked','时长')}</th><th>${t('Billable value','计费金额')}</th><th>${t('Cost','成本')}</th><th>${t('Profit','利润')}</th></tr></thead><tbody>${report.groups.map(row=>`<tr><th scope="row">${e(row.label)}</th><td>${duration(row.duration)}</td><td>${money(row.revenue,report.currency)}</td><td>${money(row.cost,report.currency)}</td><td>${money(row.revenue-row.cost,report.currency)}</td></tr>`).join('')}</tbody></table></div>
    <p class="fr-insight">${e(insight(report))}</p></section>
    <section class="fr-panel"><div class="fr-panel-heading"><div><h3>${t('Detailed entries','记录明细')}</h3><p>${t('Only the portion inside the selected dates is counted.', '仅统计所选日期范围内的工作时段。')}</p></div></div>
    <div class="fr-table-scroll"><table class="fr-table fr-detail"><thead><tr><th>${t('Time entry','时间记录')}</th><th>${t('Project & tags','项目与标签')}</th><th>${t('Duration','时长')}</th></tr></thead><tbody>${spread(report.rows.slice((page-1)*PAGE_SIZE,page*PAGE_SIZE),e)}</tbody></table></div>
    ${maxPages>1 ? `<div class="fr-pager"><button type="button" data-fr-action="prev" class="button secondary" ${page===1?'disabled':''}>${t('Previous','上一页')}</button><span>${page} / ${maxPages}</span><button type="button" data-fr-action="next" class="button secondary" ${page===maxPages?'disabled':''}>${t('Next','下一页')}</button></div>` : ''}
    </section>`}
    ${has && !invoiceClients.length ? `<p class="fr-foot">${t('To create an invoice, include billable entries assigned to a project with a client name.','要生成账单，请选择归属于有客户名称的项目的可计费记录。')}</p>` : ''}`;
}
export function renderReports({ state, escape }) {
  // An imported backup or a renamed client can invalidate a previously selected
  // option. Never display “All” in a dropdown while a stale hidden filter applies.
  if (filters.project && !state.focus.projects.some(p => p.id === filters.project)) filters.project = '';
  if (filters.client && !state.focus.projects.some(p => p.client === filters.client)) filters.client = '';
  if (filters.tag && !state.sessions.some(s => s.tags?.includes(filters.tag))) filters.tag = '';
  return `<section class="focus-reports">${body(state,filters,escape)}</section>`;
}

const paperCSS = `
  .fr-paper { color:#243d32; background:#fff; font: 14px/1.5 system-ui, sans-serif; max-width:900px; margin:auto; padding:24px; overflow-wrap:anywhere; }
  .fr-paper * { box-sizing:border-box; }
  .fr-paper h1 { font:500 32px/1.25 Georgia,serif; color:#234a36; margin:.3em 0; letter-spacing:normal; }
  .fr-paper h2 { font:600 18px/1.4 system-ui,sans-serif; margin:1.4em 0 .5em; }
  .fr-paper p { margin:.4em 0; }
  .fr-paper .paper-mark { font-size:13px; font-weight:700; letter-spacing:.12em; text-transform:uppercase; }
  .fr-paper .paper-meta { display:flex; flex-wrap:wrap; gap:16px 36px; border-block:1px solid #b9c9bc; margin:20px 0; padding:15px 0; }
  .fr-paper .paper-meta p { flex:1 1 130px; }
  .fr-paper .paper-meta strong,.fr-paper .paper-meta span,.fr-paper td small { display:block; white-space:pre-line; }
  .fr-paper table { width:100%; border-collapse:collapse; margin:12px 0; font:inherit; }
  .fr-paper th,.fr-paper td { border-bottom:1px solid #d2d9d3; padding:8px 6px; text-align:start; vertical-align:top; font-size:13px; }
  .fr-paper th { font-weight:600; } .fr-paper td small { color:#52655b; font-size:12px; }
  .fr-paper .paper-total { text-align:end; font-size:18px; margin:18px 0; }
  .fr-paper .paper-foot { white-space:pre-line; }
  @media print { @page { margin:16mm; } .fr-paper { max-width:none; padding:0; } .fr-paper tr { break-inside:avoid; } .fr-paper thead { display:table-header-group; } }
`;
function paperPage({ title, content }, e) {
  return `<!doctype html><html lang="${getLocale()}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(title)}</title><style>${paperCSS}</style></head><body><article class="fr-paper">${content}</article></body></html>`;
}
// Financial documents show all recorded seconds even on hour-long entries.
function lineDuration(ms) {
  const seconds = Math.floor(ms / 1000);
  return [Math.floor(seconds / 3600),Math.floor(seconds / 60) % 60,seconds % 60].map(n => String(n).padStart(2,'0')).join(':');
}
function printPaper(paper) {
  document.getElementById('fr-print-sheet')?.remove();
  const node = document.createElement('article');
  node.id = 'fr-print-sheet'; node.className = 'fr-paper'; node.innerHTML = `<style>${paperCSS}</style>${paper.content}`;
  const beforeTitle = document.title;
  const clean = () => { node.remove(); document.body.classList.remove('fr-printing'); document.title = beforeTitle; };
  document.body.append(node); document.body.classList.add('fr-printing'); document.title = paper.title;
  window.addEventListener('afterprint', clean, { once:true });
  try { window.print(); } catch (error) { window.removeEventListener('afterprint',clean); clean(); throw error; }
}
function reportPaper(report, f, e) {
  const s = report.totals, c = report.currency, title = t('Time report','时间报表');
  const project = report.rows.find(r=>r.project?.id === f.project)?.project?.name;
  const selected = [project, f.client, f.tag, f.billing === 'yes' ? t('Billable only','仅可计费') : f.billing==='no' ? t('Non-billable only','仅不可计费') : ''].filter(Boolean).map(e).join(' · ');
  const head = values => '<tr>' + values.map(label=>`<th scope="col">${e(label)}</th>`).join('') + '</tr>';
  return { title, content:`<p class="paper-mark">Cadence</p><h1>${title}</h1><p>${e(periodLabel(report.window))}</p>${selected?`<p>${selected}</p>`:''}
    <div class="paper-meta">${[[t('Tracked','时长'),duration(s.duration)],[t('Billable time','可计费时间'),duration(s.billable)],[t('Billable value','计费金额'),money(s.revenue,c)],[t('Cost','成本'),money(s.cost,c)],[t('Estimated profit','预计利润'),money(s.revenue-s.cost,c)]].map(([k,v])=>`<p><strong>${k}</strong><span>${e(v)}</span></p>`).join('')}</div>
    <h2>${t('Time breakdown','时间分布')}</h2><table><thead>${head([groupingChoices().find(([k])=>k===f.group)[1],t('Recorded time','记录时长'),t('Billable value','计费金额'),t('Cost','成本')])}</thead><tbody>
    ${report.groups.map(row=>`<tr><td>${e(row.label)}</td><td>${duration(row.duration)}</td><td>${money(row.revenue,c)}</td><td>${money(row.cost,c)}</td></tr>`).join('')}</tbody></table>
    <h2>${t('Detailed entries','记录明细')}</h2><table><thead>${head([t('Entry & date','记录与日期'),t('Project / Client','项目／客户'),t('Time','时长'),t('Billable value','计费金额')])}</thead><tbody>
    ${report.rows.map(r=>`<tr><td>${e(r.session.title)}<small>${e(entryTime(r))}</small></td><td>${e(r.project?.name ?? noProject())}<small>${e(r.client)}</small></td><td>${duration(r.duration)}</td><td>${money(r.revenue,c)}</td></tr>`).join('')}</tbody></table>` };
}
export function invoicePaper(report, fields, e) {
  const rows = invoiceRows(report, fields.client);
  if (!rows.length) throw new Error('No billable entries for this client.');
  const range = Number.isFinite(report.window.from) ? report.window : {
    from: rows[0].start, until: rows.reduce((max,r) => Math.max(max,r.end,r.start+1),rows[0].start+1)
  };
  const c = report.currency, scale = factor(c), title = t('Invoice {reference}','账单 {reference}',{reference:fields.number});
  return { title, content:`<p class="paper-mark">Cadence</p><h1>${t('Invoice','账单')}</h1><p>${e(fields.number)}</p>
    <div class="paper-meta">
    <p><strong>${t('From','开单方')}</strong><span>${e(fields.sender)}</span></p>
    <p><strong>${t('Bill to','账单接收方')}</strong><span>${e(fields.client)}</span><span>${e(fields.recipient)}</span></p></div>
    <div class="paper-meta"><p><strong>${t('Issue date','开单日期')}</strong>${e(fields.issued)}</p>
    ${fields.due?`<p><strong>${t('Due date','到期日')}</strong>${e(fields.due)}</p>`:''}
    <p><strong>${t('Service period','服务期间')}</strong>${e(periodLabel(range))}</p></div>
    <table><thead><tr><th scope="col">${t('Description','服务说明')}</th><th scope="col">${t('Time','时长')}</th><th scope="col">${t('Hourly rate','每小时费率')}</th><th scope="col">${t('Amount','金额')}</th></tr></thead><tbody>
    ${rows.map(row=>`<tr><td>${e(row.session.title)}<small>${e(row.project.name)} · ${e(entryTime(row))}</small></td><td>${lineDuration(row.duration)}</td><td>${money((row.session.rate || 0)*scale,c)}</td><td>${money(row.revenue,c)}</td></tr>`).join('')}</tbody></table>
    <p class="paper-total"><strong>${t('Total due','应付合计')} (${e(c)}) · ${money(rows.reduce((n,r)=>n+r.revenue,0),c)}</strong></p>
    ${fields.note?`<p class="paper-foot">${e(fields.note)}</p>`:''}` };
}
function download(name, content, type) {
  const link = document.createElement('a'), url = URL.createObjectURL(new Blob([content],{type}));
  link.href=url; link.download=name; document.body.append(link); link.click(); link.remove(); setTimeout(()=>URL.revokeObjectURL(url),5000);
}
function invoiceEditor(ctx, report, previous) {
  const {escape:e, modal, openDialog, dialogHeading} = ctx;
  const clients = ordered(report.rows.filter(r=>r.session.billable).map(r=>r.client));
  if (!clients.length) return;
  const today=localDate();
  const fields = previous ?? {client: clients.includes(filters.client) ? filters.client : clients.length === 1 ? clients[0] : '', number:'INV-'+today.replaceAll('-','')+'-'+crypto.randomUUID().slice(0,6).toUpperCase(), sender:'', recipient:'', issued:today, due:'', note:''};
  openDialog(`${dialogHeading(t('BILLING','结算'),t('Create an invoice','生成客户账单'))}<form id="fr-invoice-form">
    <p class="fr-invoice-hint">${t('Use the billable entries in your filtered report for one client. Review the document before printing or saving a PDF.','从已筛选的报表中选择一位客户的可计费记录。检查账单后可打印或保存为 PDF。')}</p>
    <label class="field">${t('Client','客户')}<select name="client" required>${option('',t('Choose a client','选择客户'),fields.client,e)}${clients.map(n=>option(n,n,fields.client,e)).join('')}</select></label>
    <p id="fr-invoice-summary" role="status" class="fr-invoice-stat"></p>
    <label class="field">${t('Invoice number','账单编号')}<input name="number" maxlength="80" required value="${e(fields.number)}"></label>
    <div class="fr-form-pair"><label class="field">${t('Issue date','开单日期')}<input type="date" name="issued" required value="${e(fields.issued)}"></label><label class="field">${t('Due date (optional)','到期日（选填）')}<input type="date" name="due" value="${e(fields.due)}" min="${e(fields.issued)}"></label></div>
    <label class="field">${t('From: name and contact details','开单方名称和联系方式')}<textarea name="sender" required maxlength="1000" rows="2">${e(fields.sender)}</textarea></label>
    <label class="field">${t('Client address or contact (optional)','客户地址或联系方式（选填）')}<textarea name="recipient" maxlength="1000" rows="2">${e(fields.recipient)}</textarea></label>
    <label class="field">${t('Payment details or note (optional)','付款说明或备注（选填）')}<textarea name="note" maxlength="1600" rows="2">${e(fields.note)}</textarea></label>
    <div class="dialog-actions"><button type="button" class="button secondary" data-close>${t('Cancel','取消')}</button><button type="submit" class="button primary">${t('Preview invoice','预览账单')}</button></div></form>`);
  const form = modal.querySelector('#fr-invoice-form');
  const update = () => {
    const rows = invoiceRows(report,form.elements.client.value); form.elements.due.min = form.elements.issued.value;
    form.querySelector('#fr-invoice-summary').textContent = rows.length ? t('{n} billable entries · {amount}', '{n} 条可计费记录 · {amount}',{n:rows.length,amount:money(rows.reduce((n,r)=>n+r.revenue,0),report.currency)}) : t('Choose one client to see the total.','选择一位客户即可查看合计。');
  };
  update(); form.addEventListener('change',update);
  form.addEventListener('input',ev=>ev.target.setCustomValidity?.(''));
  form.addEventListener('submit',ev=>{
    ev.preventDefault(); const fields = Object.fromEntries(new FormData(form));
    for (const key of ['number','sender']) if (!fields[key].trim()) { form.elements[key].setCustomValidity(t('Please fill in this field.','请填写此字段。')); form.elements[key].reportValidity(); return; }
    const paper=invoicePaper(report,fields,e);
    openDialog(`${dialogHeading(t('BILLING','结算'),t('Invoice preview','账单预览'))}<div class="fr-invoice-preview"><style>${paperCSS}</style><article class="fr-paper">${paper.content}</article></div>
      <div class="dialog-actions fr-doc-actions"><button type="button" class="button secondary" data-fr-doc="edit">${t('Edit details','修改信息')}</button><button type="button" class="button secondary" data-fr-doc="save">${t('Save HTML','保存 HTML')}</button>
      <button type="button" class="button primary" data-fr-doc="print">${t('Print / Save PDF','打印／保存 PDF')}</button></div>`);
    modal.querySelector('[data-fr-doc="edit"]').onclick=()=>invoiceEditor(ctx,report,fields);
    modal.querySelector('[data-fr-doc="save"]').onclick=()=>download('cadence-invoice-'+fields.number.replace(/[^a-z0-9_-]/gi,'_')+'.html',paperPage(paper,e),'text/html;charset=utf-8');
    modal.querySelector('[data-fr-doc="print"]').onclick=()=>printPaper(paper);
  });
}

export function bindReports(ctx) {
  const panel = ctx.root.querySelector('.focus-reports');
  if (!panel) return () => {};
  const control = new AbortController(), opts = {signal:control.signal};
  function refresh(field) {
    panel.innerHTML = body(ctx.state,filters,ctx.escape);
    if (field) panel.querySelector(field)?.focus({preventScroll:true});
  }
  panel.addEventListener('change',ev=>{
    const key=ev.target.dataset.frField;
    if (!key) return;
    if (key==='period' && ev.target.value==='custom' && !filters.from && !filters.to) {
      const prev=reportWindow(filters), today=new Date();
      filters.from=Number.isFinite(prev?.from)?localDate(new Date(prev.from)):localDate(monday(today));
      filters.to=Number.isFinite(prev?.until)?localDate(new Date(prev.until-1)):localDate(today);
    }
    filters[key]=ev.target.value; filters.page=1;
    refresh(`[data-fr-field="${key}"]`);
  },opts);
  panel.addEventListener('click',ev=>{
    const action=ev.target.closest('[data-fr-action]')?.dataset.frAction;
    if (!action) return;
    if (action==='reset') { filters=defaults(); refresh('[data-fr-field="period"]'); return; }
    if (action==='prev'||action==='next') {
      filters.page+=action==='prev'?-1:1; refresh(`[data-fr-action="${action}"]:not(:disabled),.fr-pager button:not(:disabled)`); return;
    }
    const report=buildReport(ctx.state,filters);
    if (!report.rows.length) return;
    if (action==='csv') download('cadence-time-report-'+localDate()+'.csv',reportCSV(report),'text/csv;charset=utf-8');
    if (action==='print') printPaper(reportPaper(report,filters,ctx.escape));
    if (action==='invoice') invoiceEditor(ctx,report);
  },opts);
  return ()=>control.abort();
}
