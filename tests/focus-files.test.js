import assert from 'node:assert/strict';
import test from 'node:test';
import {parseMoment,readCalendar,readDetailedCSV,mergeRows} from '../dist/focus-files.js';
import {emptyFocus} from '../dist/focus-model.js';
import {packFocus,readFocusFile} from '../dist/focus-sync.js';
import {createInitialState,validateState} from '../dist/store.js';
const stamp=Date.parse;
test('ICS handles named time zones, folded non-English text, nested alarms, unsupported series and DST gaps',()=>{
  const evt=(props)=>['BEGIN:VEVENT',...props,'END:VEVENT'].join('\r\n');
  const text=['BEGIN:VCALENDAR',evt(['DTSTART;TZID="Asia/Shanghai":20261118T090000','DURATION:PT45M','SUMMARY:阅读\\, and','  notes','BEGIN:VALARM','SUMMARY:alarm','END:VALARM']),evt(['DTSTART:20261118T010000Z','DTEND:20261118T020000Z','RRULE:FREQ=WEEKLY','SUMMARY:no series']),evt(['DTSTART;VALUE=DATE:20261118','DTEND;VALUE=DATE:20261119','SUMMARY:all day']),'END:VCALENDAR'].join('\r\n');
  const {rows,skipped}=readCalendar(text);assert.equal(skipped,2);assert.equal(rows.length,1);assert.equal(rows[0].title,'阅读, and notes');assert.equal(rows[0].start,stamp('2026-11-18T01:00:00Z'));assert.equal(rows[0].end-rows[0].start,2700000);
  assert.equal(parseMoment('20260308T023000','America/New_York'),NaN);
  assert.equal(parseMoment('2026-02-31T10:00:00Z'),NaN);
  assert.equal(parseMoment('2026-11-18T12:00:00','not/a-zone'),NaN);
});
test('Detailed CSV preserves quoted personal text, actual duration and rates through both localized reports',()=>{
  const h='标题,项目,客户,标签,开始（ISO）,结束（ISO）,记录秒数,计费,每小时费率,每小时成本,收入,成本,币种';
  const row='"Schedule, ""draft""",Pages,Anne,"Work, 学习",2026-11-18T01:00:00.123Z,2026-11-18T02:00:00.123Z,2700,是,125.25,40,93.94,30,USD';
  const parsed=readDetailedCSV(h+'\r\n'+row);assert.equal(parsed.skipped,0);
  const state=createInitialState(),now=stamp('2026-11-20T00:00:00Z');const before=JSON.stringify(state.items);
  for(let n=0;n<2;n++){const stats=mergeRows(state,parsed.rows,'log',now);assert.equal(stats.added,1-n);assert.equal(stats.duplicates,n);}
  assert.equal(state.sessions[0].durationMs,2700000);assert.equal(state.sessions[0].billable,true);assert.equal(state.sessions[0].title,'Schedule, "draft"');assert.equal(state.sessions[0].rate,125.25);
  assert.deepEqual(state.sessions[0].tags,['Work','学习']);assert.equal(state.focus.projects.length,1);assert.equal(JSON.stringify(state.items),before);
  assert.deepEqual(validateState(state),state);assert.deepEqual(readFocusFile(JSON.stringify(packFocus(state)),createInitialState()),packFocus(state));
  assert.throws(()=>mergeRows(state,[{...parsed.rows[0],currency:'CNY'}],'log',now),/currency/);
});
test('Import skips future logs and does not double-count matching plans',()=>{
  const csv='Description,Client,Project,Start date,Start time,Stop date,Stop time,Billable?,Tags\nMeeting,C,P,2026-11-20,12:30:00,2026-11-20,13:00:00,Yes,Call\nInvalid,C,P,2026-02-30,12:00,2026-02-30,13:00,Yes,Call';
  const {rows,skipped}=readDetailedCSV(csv);assert.equal(skipped,1);const state=createInitialState();
  assert.equal(mergeRows(state,rows,'log',0).future,1);assert.deepEqual(state.focus,emptyFocus());
  assert.equal(mergeRows(state,rows,'plan').added,1);assert.equal(mergeRows(state,rows,'plan').duplicates,1);assert.equal(state.focus.plans[0].hours,.5);assert.equal(state.sessions.length,0);
});
test('Pre-upgrade workspaces keep original session/running timer fields and reject invalid Focus imports',()=>{
 const old=createInitialState();delete old.focus;old.timer={title:'Existing',itemId:null,startedAt:1000};
 const fresh=validateState(old);assert.deepEqual(fresh.timer,old.timer);assert.deepEqual(fresh.focus,emptyFocus());
 for(const extra of [{rate:-1},{billable:'true'},{tags:['A','a']},{projectId:'missing'}]){
  assert.throws(()=>validateState({...old,timer:{...old.timer,...extra}}));}
 assert.throws(()=>readFocusFile(JSON.stringify({format:'cadence-focus-1',focus:emptyFocus(),sessions:[]}),old));
});

import { sessionsOnDay } from '../dist/dates.js';
import { sessionsToICS } from '../dist/focus.js';
test('overnight entries split without losing recorded time; reimporting a Cadence event does not duplicate its rounded timestamps',()=>{
  const base=createInitialState(), start=+new Date(2026,4,1,23,30,0,321),end=start+3600000;
  const s={id:'special,id',title:'Overnight',itemId:null,startedAt:start,endedAt:end,durationMs:2700000};
  base.sessions.push(s);
  const day1=sessionsOnDay([s],'2026-05-01'),day2=sessionsOnDay([s],'2026-05-02');
  assert.ok(day1[0].durationMs>0 && day2[0].durationMs>0);
  assert.equal(day1[0].durationMs+day2[0].durationMs,s.durationMs);
  const rows=readCalendar(sessionsToICS([s])).rows;assert.equal(rows[0].cadenceId,s.id);
  assert.equal(mergeRows(base,rows,'log',end+10000).duplicates,1);
  const meetings=[{...rows[0],start:start+1000,end:end+1000},{...rows[0],start:start+2000,end:end+2000}];
  assert.equal(mergeRows(base,meetings,'plan').added,2);assert.equal(mergeRows(base,meetings,'plan').duplicates,2);
});
