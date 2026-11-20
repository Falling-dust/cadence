// Focus records are optional in older backups. Keep their original time and duration intact.
export function emptyFocus() {
  return { projects: [], plans: [], timeOff: [], currency: 'USD', weeklyCapacity: 40, dailyGoalHours: 0 };
}
const fail = msg => { throw new Error(msg); };
const rec = (v, field) => v && typeof v === 'object' && !Array.isArray(v) ? v : fail('Invalid ' + field);
const str = (v, field, limit, blank = false) => typeof v === 'string' && v.length <= limit && (blank || v.trim()) ? v : fail('Invalid ' + field);
const num = (v, field, max, monetary = false) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max && (!monetary || Math.abs(v * 100 - Math.round(v * 100)) < 0.0001) ? v : fail('Invalid ' + field);
const flag = (v, field) => typeof v === 'boolean' ? v : fail('Invalid ' + field);
const id = v => str(v, 'Focus ID', 120);
const ref = v => v === null ? null : id(v);
export function calendarDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || v < '1970-01-01' || v > '2099-12-31') return false;
  const date = new Date(v + 'T12:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0,10) === v;
}
function list(v, name, max, normalize) {
  if (!Array.isArray(v) || v.length > max) fail('Invalid ' + name + ' list');
  const seen = new Set();
  return v.map(row => {
    rec(row, name); const key = id(row.id);
    if (seen.has(key)) fail('Duplicate ' + name + ' ID'); seen.add(key);
    return { id:key, ...normalize(row) };
  });
}
export function validateFocus(input) {
  if (input === undefined) return emptyFocus();
  const v = rec(input, 'Focus settings');
  if (!/^[A-Z]{3}$/.test(str(v.currency, 'currency', 3))) fail('Invalid currency');
  const projects = list(v.projects, 'project', 1000, p => ({
    name: str(p.name, 'project name', 120), client: str(p.client, 'client', 120, true),
    estimateHours: num(p.estimateHours, 'estimate', 1e9), budget: num(p.budget, 'budget', 1e9, true),
    rate: num(p.rate, 'bill rate', 1e6, true), costRate: num(p.costRate, 'cost rate', 1e6, true),
    archived: flag(p.archived, 'project archived'),
  }));
  const ids = new Set(projects.map(p => p.id));
  const plans = list(v.plans, 'planned task', 10000, p => {
    if (!calendarDate(p.startDate) || !calendarDate(p.endDate) || p.endDate < p.startDate) fail('Invalid planned task dates');
    const projectId = ref(p.projectId);
    if (projectId !== null && !ids.has(projectId)) fail('Unknown planned task project');
    if (!['planned','doing','done'].includes(p.status)) fail('Invalid planned task status');
    const schedule = {};
    if (p.scheduledStart !== undefined || p.scheduledEnd !== undefined) {
      const a = p.scheduledStart, b = p.scheduledEnd;
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b <= a || b > Date.UTC(2100,0,1)) fail('Invalid scheduled time window');
      Object.assign(schedule,{scheduledStart:a,scheduledEnd:b});
    }
    return { title: str(p.title, 'planned task title', 180), ...schedule, projectId, startDate: p.startDate, endDate: p.endDate, hours: num(p.hours,'planned hours',1e6), status: p.status };
  });
  const days = v.timeOff === undefined ? [] : v.timeOff, seen = new Set();
  if (!Array.isArray(days) || days.length>3660) fail('Invalid time off');
  const timeOff = days.map(day => {
    if (!calendarDate(day?.date) || seen.has(day.date)) fail('Invalid or repeated time-off date');
    seen.add(day.date);
    return { date:day.date, hours:num(day.hours,'unavailable hours',24) };
  });
  return { projects, plans, timeOff, currency:v.currency, weeklyCapacity:num(v.weeklyCapacity,'weekly capacity',168), dailyGoalHours:num(v.dailyGoalHours,'daily goal',24) };
}
export function entryFields(entry, projectIds) {
  const fields = {};
  for (const key of ['projectId','planId']) if (Object.hasOwn(entry,key)) fields[key] = ref(entry[key]);
  if (fields.projectId != null && !projectIds.has(fields.projectId)) fail('Unknown time entry project');
  if (Object.hasOwn(entry,'tags')) {
    if (!Array.isArray(entry.tags) || entry.tags.length > 16) fail('Invalid entry tags');
    const tags = entry.tags.map(tag => str(tag,'tag',40).trim());
    if (new Set(tags.map(t => t.toLowerCase())).size !== tags.length) fail('Duplicate entry tag');
    fields.tags = tags;
  }
  if (Object.hasOwn(entry,'billable')) fields.billable = flag(entry.billable,'billable setting');
  for (const key of ['rate','costRate']) if (Object.hasOwn(entry,key)) fields[key] = num(entry[key],key,1e6,true);
  return fields;
}

