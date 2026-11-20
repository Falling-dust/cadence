import test from 'node:test';
import assert from 'node:assert/strict';
import { plannedHoursInRange, projectActuals, currencyLocked, quoteDocument, taskTimer, renderPlan, effectiveCapacity, occurrences, reschedule } from '../dist/focus-plan.js';

const task={id:'t',title:'Write',projectId:'p',startDate:'2024-03-09',endDate:'2024-03-12',hours:12,status:'planned'};
const project={id:'p',name:'Issue <A>',client:'Studio "X"',budget:360,estimateHours:3,rate:120,costRate:58,archived:false};
const escape=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const state=()=>({sessions:[],timer:null,focus:{currency:'USD',dailyGoalHours:6,weeklyCapacity:35,projects:[{...project}],plans:[{...task}]}});
test('capacity splits multiweek task estimates across inclusive calendar dates even at DST changes',()=>{
  assert.equal(plannedHoursInRange(task,'2024-03-04','2024-03-10'),6);
  assert.equal(plannedHoursInRange(task,'2024-03-11','2024-03-17'),6);
  assert.equal(plannedHoursInRange(task,'2024-03-18','2024-03-24'),0);
  assert.equal(plannedHoursInRange({...task,startDate:'2024-02-29',endDate:'2024-02-29'},'2024-02-29','2024-03-01'),12);
});
test('estimated vs actual figures use stored duration, billable flags and historical session rates',()=>{
  const sessions=[{durationMs:3600000,billable:true,rate:100,costRate:30,projectId:'p',planId:'t'},
    {durationMs:1800000,billable:false,rate:200,costRate:40,projectId:'p',planId:'t'},
    {durationMs:7200000,billable:true,rate:500,costRate:0,projectId:null,planId:null}];
  const actual=projectActuals(sessions);
  assert.equal(actual.plans.get('t'),1.5); assert.deepEqual(actual.projects.get('p'),{hours:1.5,fees:100,costs:50});
  assert.equal(actual.projects.size,1);
});
test('a plan timer snapshots project terms and provenance without mutating the plan',()=>{
  assert.deepEqual(taskTimer(task,project,42),{itemId:null,title:'Write',startedAt:42,projectId:'p',tags:[],billable:true,rate:120,costRate:58,planId:'t'});
  assert.deepEqual(taskTimer({...task,projectId:null},undefined,42),{itemId:null,title:'Write',startedAt:42,projectId:null,tags:[],billable:false,rate:0,costRate:0,planId:'t'});
  assert.equal(task.status,'planned');
});
test('currency stays locked for archived projects, historical money, or a running priced timer',()=>{
  const s=state();s.focus.projects[0].archived=true;assert.equal(currencyLocked(s),true);
  s.focus.projects=[]; assert.equal(currencyLocked(s),false);
  s.sessions=[{rate:0,costRate:2}];assert.equal(currencyLocked(s),true);
  s.sessions=[];s.timer={rate:1};assert.equal(currencyLocked(s),true);
});
test('customer quote uses only the estimate and agreed rate; personal notes and cost remain private',()=>{
  const html=quoteDocument(project,'USD',escape,'2024-03-09');
  assert.ok(html.includes('$360.00'));assert.ok(html.includes('$120.00'));assert.ok(html.includes('Issue &lt;A&gt;'));
  assert.ok(html.includes('Studio &quot;X&quot;'));assert.ok(!html.includes('$58.00'));assert.ok(!html.includes('<script'));
});
test('board escapes personal text and shows progress without adding demonstration tasks',()=>{
  const s=state();s.focus.plans[0].title='<img src=x>';
  const html=renderPlan({state:s,escape});
  assert.ok(html.includes('&lt;img src=x&gt;'));assert.ok(!html.includes('<img src=x>'));
  assert.equal((html.match(/class="fp-task"/g)||[]).length,1);assert.equal((html.match(/data-fp-drop-status="/g)||[]).length,3);
  s.focus.plans=[];assert.equal((renderPlan({state:s,escape}).match(/class="fp-task"/g)||[]).length,0);
});

test('time off reduces only the matching calendar week and cannot make capacity negative',()=>{
  const f={weeklyCapacity:12,timeOff:[{date:'2026-12-25',hours:8},{date:'2026-12-28',hours:7}]};
  assert.deepEqual(effectiveCapacity(f,'2026-12-21','2026-12-27'),{available:4,unavailable:8});
  assert.deepEqual(effectiveCapacity({...f,weeklyCapacity:3},'2026-12-21','2026-12-27'),{available:0,unavailable:8});
  assert.deepEqual(effectiveCapacity({weeklyCapacity:20},'2026-12-21','2026-12-27'),{available:20,unavailable:0});
});
test('retainer copies anchor each month to the original day and preserve duration even at leap day or year end',()=>{
  const original={...task,startDate:'2024-01-31',endDate:'2024-02-01',status:'done',scheduledStart:1706706000000,scheduledEnd:1706814000000};
  const monthly=occurrences(original,'monthly',3);
  assert.deepEqual(monthly.map(x=>[x.startDate,x.endDate]),[['2024-02-29','2024-03-01'],['2024-03-31','2024-04-01'],['2024-04-30','2024-05-01']]);
  assert.ok(monthly.every(x=>x.status==='planned' && x.projectId===original.projectId && !('scheduledStart' in x) && !('id' in x)));
  assert.equal(occurrences({...task,startDate:'2026-12-29',endDate:'2026-12-30'},'weekly',1)[0].endDate,'2027-01-06');
  assert.throws(()=>occurrences({...task,startDate:'2099-12-30',endDate:'2099-12-31'},'weekly',1));
  assert.throws(()=>occurrences(original,'monthly',105));
});
test('an imported exact time window survives other edits but not an explicit date move',()=>{
  const original={...task,scheduledStart:1709982000000,scheduledEnd:1709989200000};
  reschedule(original,original.startDate,original.endDate);assert.equal(original.scheduledStart,1709982000000);
  reschedule(original,'2024-03-10','2024-03-13');
  assert.equal(original.startDate,'2024-03-10');assert.equal(original.scheduledStart,undefined);assert.equal(original.scheduledEnd,undefined);
});
