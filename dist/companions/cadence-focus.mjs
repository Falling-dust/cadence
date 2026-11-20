// Local stdio MCP companion. No packages, network listener, or credentials.
import {readFile,writeFile,rename,unlink,stat,realpath} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {resolve,dirname,join} from 'node:path';
import {createInterface} from 'node:readline';
const [filename,...flags]=process.argv.slice(2);
if(!filename){console.error('Usage: node cadence-focus.mjs /path/cadence-focus.json [--write | --csv /path/report.csv]');process.exit(2);}
const writable=flags.length===1&&flags[0]==='--write',path=await realpath(filename);
async function snapshot(){if((await stat(path)).size>5_000_000)throw Error('File exceeds 5 MB');const raw=await readFile(path,'utf8'),data=JSON.parse(raw);if(data.format!=='cadence-focus-1'||!Array.isArray(data.sessions)||!Array.isArray(data.focus?.projects)||!Array.isArray(data.focus?.plans))throw Error('Choose a Cadence Focus data file.'); return {raw,data};}
await snapshot();
const money=n=>Math.round(n*100)/100;
const table=d=>new Map(d.focus.projects.map(p=>[p.id,p]));
const safe=s=>{const v=String(s??'');return '"'+(/^[\s\uFEFF]*[=+@\-\t\r]/.test(v)?"'":"")+v.replaceAll('"','""')+'"';};
if(flags[0]==='--csv'){
  if(flags.length!==2||!flags[1].toLowerCase().endsWith('.csv'))throw Error('Provide a .csv output path');
  const out=resolve(flags[1]),a=await stat(path),b=await stat(out).catch(()=>null);if(b&&a.ino===b.ino&&a.dev===b.dev)throw Error('Input and output must differ');
  const {data:d}=await snapshot(),projects=table(d);
  const lines=[['Title','Project','Client','Tags','Start (ISO)','End (ISO)','Recorded seconds','Billable','Hourly rate','Hourly cost','Revenue','Cost','Currency'],...d.sessions.map(s=>{const p=projects.get(s.projectId),h=s.durationMs/3600000;return [s.title,p?.name,p?.client,(s.tags??[]).join(', '),new Date(s.startedAt).toISOString(),new Date(s.endedAt).toISOString(),s.durationMs/1000,s.billable?'Yes':'No',s.rate||0,s.costRate||0,money(s.billable?h*(s.rate||0):0),money(h*(s.costRate||0)),d.focus.currency];})];await writeFile(out,'\uFEFF'+lines.map(r=>r.map(safe).join(',')).join('\r\n')+'\r\n');process.exit(0);
}
if(flags.length&&!writable)throw Error('Unknown option');
const string={type:'string'},number={type:'number'},obj=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
const catalog=[
  ['focus_summary','Time, billable revenue, cost and project estimates. Optional UTC interval, ISO 8601 with offset.',obj({from:string,to:string,projectId:string})],
  ['focus_plans','List planned tasks and personal capacity.',obj({projectId:string})],
  ['focus_entries','List up to 200 most recent completed time entries, optionally for one project.',obj({projectId:string,limit:{type:'integer',minimum:1,maximum:200}})],
  ...(writable?[
    ['focus_log','Log a past time entry; project rates are captured at entry creation. Dates must include an offset.',obj({title:string,start:string,end:string,projectId:string,billable:{type:'boolean'}},['title','start','end'])],
    ['focus_create_project','Create a personal project with an optional client and rates in the existing workspace currency.',obj({name:string,client:string,rate:number,costRate:number,estimateHours:number},['name'])]
  ]:[])
].map(([name,description,inputSchema])=>({name,description,inputSchema,annotations:{readOnlyHint:!['focus_log','focus_create_project'].includes(name)}}));
const date=v=>{if(typeof v!=='string'||!/(?:Z|[+-]\d\d:\d\d)$/i.test(v)||!Number.isFinite(Date.parse(v)))throw Error('Use an ISO timestamp with time zone.');return Date.parse(v);};
const txt=(s,max)=>{if(typeof s!=='string'||!s.trim()||s.length>max)throw Error('Invalid text');return s;};
const amount=(n,max)=>{if(n===undefined)return 0;if(!Number.isFinite(n)||n<0||n>max||Math.abs(n*100-Math.round(n*100))>.00001)throw Error('Value out of range');return n;};
async function commit(raw,data){const content=JSON.stringify(data);if(Buffer.byteLength(content)>5_000_000)throw Error('File exceeds 5 MB');const tmp=join(dirname(path),'.cadence-'+randomUUID()+'.tmp');await writeFile(tmp,content,{flag:'wx',mode:0o600});try{if(await readFile(path,'utf8')!==raw)throw Error('File changed; try again');await rename(tmp,path);}finally{await unlink(tmp).catch(()=>{});}}
async function call(name,args){
  const tool=catalog.find(t=>t.name===name);if(!tool)throw Error('Unknown or disabled tool');
  if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).some(k=>!(Object.hasOwn(tool.inputSchema.properties,k))))throw Error('Unexpected tool arguments');
  const {data:d,raw}=await snapshot(),projects=table(d),id=args.projectId;
  if(id!==undefined&&!projects.has(id))throw Error('Unknown project ID');
  const rows=d.sessions.filter(s=>!id||s.projectId===id);
  if(name==='focus_entries'){const limit=args.limit??50;if(!Number.isInteger(limit)||limit<1||limit>200)throw Error('Invalid limit');return rows.sort((a,b)=>b.startedAt-a.startedAt).slice(0,limit);}
  if(name==='focus_plans')return {weeklyCapacity:d.focus.weeklyCapacity,dailyGoalHours:d.focus.dailyGoalHours,plans:d.focus.plans.filter(p=>!id||p.projectId===id).slice(0,500)};
  if(name==='focus_summary'){
    const lo=args.from?date(args.from):-Infinity,hi=args.to?date(args.to):Infinity;if(hi<=lo)throw Error('Invalid interval');
    const totals=new Map(),zero=()=>({hours:0,billableHours:0,revenue:0,cost:0});
    for(const s of rows){const len=s.endedAt-s.startedAt,over=Math.min(s.endedAt,hi)-Math.max(s.startedAt,lo);if(over<=0||len<=0)continue;const h=s.durationMs/3600000*over/len;
      const k=s.projectId??null, g=totals.get(k)??zero();g.hours+=h;g.billableHours+=s.billable?h:0;g.revenue+=s.billable?h*(s.rate||0):0;g.cost+=h*(s.costRate||0);totals.set(k,g);}
    return {currency:d.focus.currency,projects:[...new Set([...projects.keys(),...totals.keys()])].filter(k=>!id||id===k).map(k=>({projectId:k,name:projects.get(k)?.name??null,client:projects.get(k)?.client??null,estimateHours:projects.get(k)?.estimateHours??0,...Object.fromEntries(Object.entries(totals.get(k)??zero()).map(([a,b])=>[a,money(b)]))}))};
  }
  if(name==='focus_create_project'){if(projects.size>=1000)throw Error('Project limit');const p={id:randomUUID(),name:txt(args.name,120),client:args.client?txt(args.client,120):'',rate:amount(args.rate,1e6),costRate:amount(args.costRate,1e6),estimateHours:amount(args.estimateHours,1e9),budget:0,archived:false};d.focus.projects.push(p);await commit(raw,d);return {created:p.id};}
  if(name==='focus_log'){const start=date(args.start),end=date(args.end);if(d.sessions.length>=50000||start<0||end>Date.now()||end<=start||end>Date.UTC(2100,0,1))throw Error('Invalid entry range');if(args.billable!==undefined&&typeof args.billable!=='boolean')throw Error('billable must be true or false');const p=projects.get(id);if(p?.archived)throw Error('Project is archived');
    const s={id:randomUUID(),title:txt(args.title,180),itemId:null,projectId:id??null,tags:[],startedAt:start,endedAt:end,durationMs:end-start,billable:args.billable??false,rate:p?.rate||0,costRate:p?.costRate||0};d.sessions.push(s);await commit(raw,d);return {created:s.id};}
}
const send=m=>process.stdout.write(JSON.stringify(m)+'\n');
for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
  let m;try{if(line.length>100000)throw Error();m=JSON.parse(line);}catch{send({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}});continue;}
  if(!m||m.jsonrpc!=='2.0'||typeof m.method!=='string')continue;if(m.id===undefined)continue;
  try{let result;if(m.method==='initialize'){const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];result={protocolVersion:versions.includes(m.params?.protocolVersion)?m.params.protocolVersion:versions[0],capabilities:{tools:{}},serverInfo:{name:'cadence-focus',version:'1.0.0'}};}
    else if(m.method==='ping')result={};
    else if(m.method==='tools/list')result={tools:catalog};
    else if(m.method==='tools/call'){try{result={content:[{type:'text',text:JSON.stringify(await call(m.params?.name,m.params?.arguments??{}))}]};}catch(e){result={isError:true,content:[{type:'text',text:e.message}]};}}
    else{send({jsonrpc:'2.0',id:m.id,error:{code:-32601,message:'Method not found'}});continue;}
    send({jsonrpc:'2.0',id:m.id,result});
  }catch{send({jsonrpc:'2.0',id:m.id,error:{code:-32603,message:'Operation failed'}});}
}

