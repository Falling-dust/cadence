import test from 'node:test';
import assert from 'node:assert/strict';
import { installRecorder } from '../companions/browser/worker.js';
import { normalizeDomains, trackPageLink } from '../companions/browser/domains.js';
import { timeCSV } from '../companions/browser/csv.js';
import { readDetailedCSV } from '../dist/focus-files.js';

// Exercise the extension worker's public message/event interfaces without depending on the
// workstation's tab history, idle sensor, clock, or browser permission prompts.
function apiEvent() {
  const handlers = [];
  return { addListener: cb => handlers.push(cb), fire: (...args) => handlers.forEach(cb => cb(...args)) };
}
function browserHarness() {
  let now = Date.UTC(2026, 0, 1), store = {}, tabReads = 0, createdTabs = 0;
  const device = {granted:false, focus:true, windowPrivate:false, tabPrivate:false, idle:'active', url:'https://example.com/private/path?secret=true', closed:false};
  const event = apiEvent;
  const api = {
    runtime:{id:'cadence',onInstalled:event(),onStartup:event(),onMessage:event()},
    storage:{local:{get:async()=>structuredClone(store),set:async fields=>{store={...store,...structuredClone(fields)};}}},
    alarms:{onAlarm:event(),create:()=>{}},
    permissions:{contains:async()=>device.granted,onRemoved:event()},
    windows:{onFocusChanged:event(),getLastFocused:async()=>({id:7,incognito:device.windowPrivate,focused:device.focus})},
    idle:{onStateChanged:event(),queryState:async()=>device.idle},
    tabs:{onActivated:event(),onRemoved:event(),onUpdated:event(),create:()=>{createdTabs++;},query:async({windowId,active})=>{
      assert.equal(windowId,7); assert.equal(active,true); tabReads++;
      if(device.closed) throw new Error('Window already closed');
      return [{title:'Secret document title',url:device.url,incognito:device.tabPrivate}];
    }},
  };
  installRecorder(api,()=>now);
  const send = msg => new Promise((resolve,reject) => api.runtime.onMessage.fire(msg,{id:'cadence'},r=>r.error?reject(new Error('invalid')):resolve(r.log)));
  const read = () => send({op:'read'});
  const settings = (enabled,domains=['EXAMPLE.COM','example.com']) => send({op:'settings',enabled,domains});
  return {device,api,send,read,settings,advance:ms=>{now+=ms;},get now(){return now;},get tabReads(){return tabReads;},get createdTabs(){return createdTabs;}};
}

test('capture needs both explicit opt-in and optional tabs permission; only exact HTTP(S) foreground hosts qualify',async()=>{
  const h=browserHarness();
  assert.equal((await h.read()).enabled,false); assert.equal(h.tabReads,0);
  assert.equal((await h.settings(true)).enabled,false); assert.equal(h.tabReads,0);
  h.device.granted=true;
  const first=await h.settings(true);assert.deepEqual(first.domains,['example.com']);assert.deepEqual(first.current,{domain:'example.com',at:h.now});
  h.advance(5000); h.device.url='https://private.example.com'; h.api.tabs.onUpdated.fire(1,{url:h.device.url});
  let log=await h.read(); assert.equal(log.current,null); assert.equal(log.rows[0].end-log.rows[0].start,5000);
  for (const props of [{url:'file:///private'}, {url:'chrome://settings'}, {url:'https://example.net'}, {url:'https://example.com',tabPrivate:true},
    {tabPrivate:false,windowPrivate:true},{windowPrivate:false,focus:false},{focus:true,idle:'locked'},{idle:'idle'}, {idle:'active',closed:true}]) {
    Object.assign(h.device,props);h.advance(2000); log=await h.read();assert.equal(log.current,null);assert.equal(log.rows.length,1);
  }
  assert.ok(!JSON.stringify(log).includes('private/path')); assert.ok(!JSON.stringify(log).includes('Secret document'));
  assert.deepEqual(Object.keys(log.rows[0]).sort(),['domain','end','start']);
  assert.equal(h.createdTabs,0,'automatic checkpoints must not open Cadence');
});

test('checkpoints merge contiguous active time, stop at idle and suspend gaps, and clear without resurrecting erased time',async()=>{
  const h=browserHarness();h.device.granted=true;await h.settings(true);
  const began=h.now;h.advance(60000);h.api.alarms.onAlarm.fire();await h.read();
  h.advance(5000);h.device.idle='idle';h.api.idle.onStateChanged.fire('idle');let log=await h.read();
  assert.deepEqual(log.rows,[{domain:'example.com',start:began,end:began+65000}]);assert.equal(log.current,null);
  h.advance(180000);h.device.idle='active';h.api.idle.onStateChanged.fire('active');await h.read();
  h.advance(200000);log=await h.read();assert.equal(log.rows.length,1,'device sleep must not turn into logged time');
  h.advance(4500);log=await h.read();assert.equal(log.rows.length,2);
  const csv=timeCSV(log.rows), result=readDetailedCSV(csv);
  assert.equal(result.skipped,0);assert.deepEqual(result.rows.map(row=>row.durationMs),[65000,4500]);
  assert.deepEqual(result.rows[0].tags,['browser']); assert.doesNotMatch(csv,/Secret|private|https:/);
  h.advance(100);const atClear=h.now;log=await h.send({op:'clear'}); assert.deepEqual(log.rows,[]);
  h.advance(1000);log=await h.settings(false);assert.deepEqual(log.rows,[{domain:'example.com',start:atClear,end:atClear+1000}]);
  h.advance(100000);log=await h.read();assert.equal(log.current,null);assert.equal(log.rows.length,1);
  await h.send({op:'clear'});h.advance(5000);assert.deepEqual((await h.read()).rows,[]);
});

test('revoking optional access stops capture and invalid settings do not replace allowed domains',async()=>{
  const h=browserHarness();h.device.granted=true;await h.settings(true);
  for(const domain of ['https://example.com','example.com/path','*.example.com','bad..example', 'a'.repeat(64)+'.com']) {
    await assert.rejects(h.settings(true,[domain]));assert.deepEqual((await h.read()).domains,['example.com']);
  }
  h.advance(2000);h.device.granted=false;
  h.api.permissions.onRemoved.fire({permissions:['tabs']});
  const stopped=await h.read();assert.equal(stopped.enabled,false);assert.equal(stopped.current,null);
  const queries=h.tabReads;h.advance(60000);await h.read();assert.equal(h.tabReads,queries);
  assert.deepEqual(normalizeDomains([' ExAmple.com ','example.com','']),['example.com']);
});

test('explicit Track action prepares a title-only encoded draft and ignores private, internal or empty tabs',()=>{
  const title='翻译 & review? #1 / 🧪', tab={title,url:'https://workspace.test/sensitive/token?q=hidden',incognito:false};
  const link=new URL(trackPageLink(tab));assert.equal(link.origin,'https://cadence-priority-and-mood.avidpoppy3.chatgpt.site');
  assert.equal(link.pathname,'/');assert.equal(link.search,'');assert.match(link.hash,/^#focus\?title=/);
  assert.equal(new URLSearchParams(link.hash.split('?')[1]).get('title'),title);
  assert.doesNotMatch(link.href,/workspace|sensitive|hidden/);
  for(const t of [undefined,{...tab,incognito:true},{...tab,url:'chrome://history/'},{...tab,title:'  '},{...tab,url:undefined}])assert.equal(trackPageLink(t),null);
  const capped=decodeURIComponent(trackPageLink({...tab,title:'A'.repeat(179)+'🧪x'}).split('title=')[1]);assert.equal(capped.length,180);assert.ok(capped.isWellFormed());
});
