import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createInitialState} from '../dist/store.js';
import {packFocus,readFocusFile} from '../dist/focus-sync.js';
import {readDetailedCSV} from '../dist/focus-files.js';
const script=fileURLToPath(new URL('../dist/companions/cadence-focus.mjs',import.meta.url));
const req=(id,method,params)=>({id,jsonrpc:'2.0',method,params});
const tool=(id,name,args)=>req(id,'tools/call',{name,arguments:args});
function run(file,args,requests=[]){const r=spawnSync(process.execPath,[script,file,...args],{input:requests.map(v=>JSON.stringify(v)).join('\n'),encoding:'utf8',timeout:8000});assert.equal(r.status,0,r.stderr);return r.stdout.trim()?r.stdout.trim().split('\n').map(JSON.parse):[];}
test('stdio MCP enforces read-only by default, opt-in writes feed Cadence, and a scheduled CSV is importable',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'cadence-companion-test-')),file=join(dir,'focus.json'),csv=join(dir,'report.csv');
 try{
   const base=createInitialState();base.focus.projects.push({id:'p',name:'Research',client:'Client',rate:90,costRate:30,budget:0,estimateHours:2,archived:false});await writeFile(file,JSON.stringify(packFocus(base)));
   const entry=tool(3,'focus_log',{title:'Review 阅读',start:'2025-06-01T10:00:00Z',end:'2025-06-01T10:30:00Z',projectId:'p',billable:true});
   const readonly=run(file,[],[req(1,'initialize',{protocolVersion:'2025-06-18'}),req(2,'tools/list'),entry]);assert.equal(readonly[0].result.protocolVersion,'2025-06-18');assert.ok(readonly[1].result.tools.every(t=>t.annotations.readOnlyHint));assert.equal(readonly[2].result.isError,true);
   const writable=run(file,['--write'],[entry,tool(4,'focus_summary',{projectId:'p'}),tool(5,'focus_log',{title:'invalid',start:'bad',end:'bad'})]);assert.equal(writable[0].result.isError,undefined);assert.deepEqual(JSON.parse(writable[1].result.content[0].text).projects[0],{projectId:'p',name:'Research',client:'Client',estimateHours:2,hours:.5,billableHours:.5,revenue:45,cost:15});assert.equal(writable[2].result.isError,true);
   const stored=readFocusFile(await readFile(file,'utf8'),base);assert.equal(stored.sessions.length,1);assert.equal(stored.sessions[0].title,'Review 阅读');
   run(file,['--csv',csv]);const result=readDetailedCSV(await readFile(csv,'utf8'));assert.equal(result.skipped,0);assert.equal(result.rows[0].durationMs,1800000);assert.equal(result.rows[0].billable,true);
 }finally{await rm(dir,{recursive:true,force:true});}
});

