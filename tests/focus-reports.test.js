import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, reportWindow, reportCSV, invoiceRows, invoicePaper } from '../dist/focus-reports.js';

const hr = 3_600_000, ms = s => +new Date(s);
const filters = {period:'all',project:'',client:'',tag:'',billing:'',group:'project'};
const p1 = {id:'p1',name:'Research',client:'Acme',rate:300,costRate:50,estimateHours:5}, p2 = {id:'p2',name:'Artwork',client:'Bea'};
const session = (id,title,start,duration,other) => ({id,title,startedAt:ms(start),endedAt:ms(start)+duration,durationMs:duration,...other});
const work = {
  focus:{currency:'USD',projects:[p1,p2]},
  sessions:[session('s1','Market study','2026-11-18T23:30:00',2*hr,{projectId:'p1',tags:['client'],billable:true,rate:100,costRate:35}),
    session('s2','Private overhead','2026-11-19T14:00:00',hr,{projectId:'p1',tags:['admin'],billable:false,rate:100,costRate:35}),
    session('s3','Illustrate','2026-11-19T15:00:00',hr/2,{projectId:'p2',tags:['client'],billable:true,rate:58,costRate:20}),
    session('s4','Legacy entry','2026-11-20T17:00:00',hr/2,{})]
};
test('local range clips recorded duration and entry rates; client, tag, and billing filters intersect',()=>{
  const r=buildReport(work,{...filters,period:'custom',from:'2026-11-19',to:'2026-11-19',client:'Acme',tag:'client',billing:'yes',group:'week'});
  assert.deepEqual(r.totals,{count:1,duration:1.5*hr,billable:1.5*hr,revenue:15000,cost:5250});
  assert.equal(r.groups[0].id,'2026-11-16'); assert.equal(r.actuals.get('p1'),3*hr);
  assert.equal(r.rows[0].start,ms('2026-11-19T00:00:00'));
  assert.equal(reportWindow({period:'custom',from:'2026-02-30',to:'2026-03-01'}),null);
  assert.equal(reportWindow({period:'custom',from:'2026-11-20',to:'2026-11-19'}),null);
});
test('non-billable time incurs cost; legacy sessions have no revenue, and historical entry values win over project defaults',()=>{
  const r=buildReport(work,filters);
  assert.deepEqual(r.totals,{count:4,duration:4*hr,billable:2.5*hr,revenue:22900,cost:11500});
  assert.equal(r.groups.find(g=>g.id==='p1').cost,10500);
  const client=buildReport(work,{...filters,group:'client',project:'p1',billing:'no'});
  assert.equal(client.groups[0].label,'Acme'); assert.equal(client.totals.revenue,0); assert.equal(client.totals.cost,3500);
});
test('daily groups and adjacent date windows reconcile to the entry even across a one-cent rounding boundary and paused time',()=>{
  const item=session('round','Rounding','2026-11-18T23:30:00',hr,{projectId:'p1',billable:true,rate:0.05,costRate:0.07});
  item.durationMs=hr/2;
  const state={focus:work.focus,sessions:[item]};
  const all=buildReport(state,{...filters,group:'day'});
  assert.equal(all.groups.length,2);
  for(const key of ['duration','revenue','cost']) {
    assert.equal(all.groups.reduce((n,g)=>n+g[key],0),all.totals[key]);
    const dates=['2026-11-18','2026-11-19'].map(d=>buildReport(state,{...filters,period:'custom',from:d,to:d}).totals);
    assert.equal(dates[0][key]+dates[1][key],all.totals[key]);
  }
  const yen=buildReport({...work,focus:{...work.focus,currency:'JPY'}},filters);
  assert.equal(yen.totals.revenue,229);
});
test('CSV quotes multilingual fields, blocks spreadsheet formulas, and itemizes the saved rates',()=>{
  const r=buildReport({...work,sessions:[{...work.sessions[0],title:' =SUM(1,2) "私"'}]},filters);
  const csv=reportCSV(r);
  assert.ok(csv.startsWith('\uFEFF"Title","Project","Client","Tags"')); assert.ok(csv.includes('"\' =SUM(1,2) ""私"""'));
  assert.ok(csv.includes('"7200","Yes","100","35","200.00","70.00","USD"'));
});
test('invoice includes just one named client’s billable entries and excludes cost, margin, unrelated clients and internal tags',()=>{
  const r=buildReport(work,filters), e=value=>String(value).replaceAll('<','&lt;');
  assert.deepEqual(invoiceRows(r,'Acme').map(row=>row.session.id),['s1']);
  const invoice=invoicePaper(r,{client:'Acme',number:'2026/A',issued:'2026-11-20',due:'',sender:'Morgan',recipient:'<Office>',note:'Net 30'},e);
  assert.match(invoice.content,/Market study/); assert.match(invoice.content,/\$200\.00/);
  assert.match(invoice.content,/&lt;Office>/); assert.doesNotMatch(invoice.content,/Private overhead|Bea|Illustra|\$70\.00|\$35\.00|admin/);
  assert.throws(()=>invoicePaper(r,{client:''},e));
});
