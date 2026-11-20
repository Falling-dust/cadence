import { localDate } from './dates.js';
const maxTime = Date.UTC(2100,0,1);
const dateParts = s => /^(\d{4})-?(\d{2})-?(\d{2})[T ](\d{2}):?(\d{2})(?::?(\d{2}))?$/.exec(s)?.slice(1).map(n => Number(n || 0));
const partsUtc = p => Date.UTC(p[0],p[1]-1,p[2],p[3],p[4],p[5]);
const utcParts = d => [d.getUTCFullYear(),d.getUTCMonth()+1,d.getUTCDate(),d.getUTCHours(),d.getUTCMinutes(),d.getUTCSeconds()];
const localParts = d => [d.getFullYear(),d.getMonth()+1,d.getDate(),d.getHours(),d.getMinutes(),d.getSeconds()];
const eq = (a,b) => a.every((v,i) => v === b[i]);
const zones = new Map();
export function parseMoment(value, tz = '') {
  const s = String(value).trim(), utc = /Z$/i.test(s), p = dateParts(s.replace(/Z$/i,''));
  if (!p) return NaN;
  const wall = partsUtc(p);
  if (!eq(utcParts(new Date(wall)),p)) return NaN;
  let result;
  if (utc) result = wall;
  else if (!tz) {
    const d = new Date(p[0],p[1]-1,p[2],p[3],p[4],p[5]);
    result = eq(localParts(d),p) ? +d : NaN;
  } else {
    try {
      if (!zones.has(tz)) zones.set(tz,new Intl.DateTimeFormat('en-US-u-nu-latn',{timeZone:tz,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}));
      const inZone = t => { const parts = Object.fromEntries(zones.get(tz).formatToParts(t).map(x=>[x.type,x.value]));return ['year','month','day','hour','minute','second'].map(k=>Number(parts[k])); };
      let guess = wall;
      for(let i=0;i<4;i++){const diff=wall-partsUtc(inZone(guess));if(!diff)break;guess+=diff;}
      result = eq(inZone(guess),p) ? guess : NaN;
    } catch { return NaN; }
  }
  return result >= 0 && result <= maxTime ? result : NaN;
}
function unescapeICS(s){return s.replace(/\\([\\,;nN])/g,(_,v)=>/[nN]/.test(v)?'\n':v);}
const textTitle = v => String(v ?? '').trim();
const validTitle = v => v.length > 0 && v.length <= 180;
const dayKey = ms => localDate(new Date(ms));
const noTags = () => ({project:'',client:'',tags:[],billable:false,rate:0,costRate:0});
function checkCount(n){ if(n>2000) throw Error('limit'); }
export function readCalendar(text) {
  const lines = text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').replace(/\n[ \t]/g,'').split('\n');
  if (!lines.some(l=>/^BEGIN:VCALENDAR$/i.test(l.trim())) || !lines.some(l=>/^END:VCALENDAR$/i.test(l.trim()))) throw Error('calendar');
  let event=null, depth=0, skipped=0, count=0; const rows=[];
  for(const line of lines){
    if(/^BEGIN:VEVENT$/i.test(line)){ event={};depth=0;checkCount(++count);continue; }
    if(!event)continue;
    if(/^END:VEVENT$/i.test(line)){
      const prop=k=>event[k]?.v??'';
      const title=textTitle(unescapeICS(prop('SUMMARY')));
      const instant=k=>parseMoment(prop(k),event[k]?.tz);
      const start=instant('DTSTART');
      let end=instant('DTEND');
      if(!prop('DTEND') && prop('DURATION')){
        const m=/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(prop('DURATION'));
        if(m)end=start+(Number(m[1]||0)*86400+Number(m[2]||0)*3600+Number(m[3]||0)*60+Number(m[4]||0))*1000;
      }
      if(validTitle(title) && Number.isFinite(start) && Number.isFinite(end) && end>start && end<=maxTime && !event.RRULE && !event.RDATE && !event.EXDATE && prop('STATUS').toUpperCase()!=='CANCELLED'){
        let cadenceId=null;
        if(prop('UID').endsWith('@cadence.local')){try{cadenceId=decodeURIComponent(prop('UID').slice(0,-14));}catch{}}
        rows.push({title,start,end,cadenceId,...noTags()});
      }else skipped++;
      event=null;continue;
    }
    if(/^BEGIN:/i.test(line)){depth++;continue;} if(/^END:/i.test(line)){depth--;continue;} if(depth)continue;
    const match=/^((?:[^:"]|"[^"]*")*):(.*)$/.exec(line);if(!match)continue;
    const name=match[1].split(';')[0].toUpperCase();
    if(!['DTSTART','DTEND','DURATION','SUMMARY','UID','RRULE','RDATE','EXDATE','STATUS'].includes(name))continue;
    event[name]={v:match[2],tz:/(?:^|;)TZID=(?:"([^"]+)"|([^;]+))/i.exec(match[1])?.slice(1).find(Boolean)??''};
  }
  return {rows,skipped};
}
function parseCSV(text) {
  const arr=[], rows=[];let field='',quoted=false;
  const push=()=>{arr.push(field);field='';};
  const row=()=>{push();if(arr.some(s=>s.trim()))rows.push(arr.splice(0));else arr.length=0;checkCount(rows.length-1);};
  const s=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  for(let i=0;i<s.length;i++){const c=s[i];if(c==='"'){if(quoted && s[i+1]==='"'){field+='"';i++;}else if(quoted||!field)quoted=!quoted;else field+=c;}
    else if(c===','&&!quoted)push();else if(c==='\n'&&!quoted)row();else field+=c;}
  if(quoted)throw Error('csv');row();return rows;
}
export function readDetailedCSV(text) {
  const [header,...records]=parseCSV(text);
  if(!header)throw Error('csv');
  const h=header.map(s=>s.trim().toLowerCase()), at=(...names)=>names.map(n=>h.indexOf(n)).find(n=>n>=0)??-1;
  const ix={title:at('description','title','entry','标题'),sd:at('start date'),st:at('start time'),ed:at('end date','stop date'),et:at('end time','stop time'),isoStart:at('start (iso)','开始（iso）'),isoEnd:at('end (iso)','结束（iso）'),seconds:at('recorded seconds','记录秒数'),project:at('project','项目'),client:at('client','客户'),tags:at('tags','标签'),billable:at('billable','billable?','计费'),rate:at('billable rate','hourly rate','rate','每小时费率'),cost:at('cost rate','hourly cost','每小时成本'),currency:at('currency','币种')};
  const iso = ix.isoStart>=0 && ix.isoEnd>=0;
  if(ix.title<0 || (!iso && ['sd','st','ed','et'].some(k=>ix[k]<0)))throw Error('csv');
  const rows=[];let skipped=0;
  for(const r of records){
    const val=k=>{const v=String(r[ix[k]]??'').trim();return iso && /^'[=+@-]/.test(v)?v.slice(1):v;};
    const stamp=v=>{if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(v))return NaN;const ms=Date.parse(v);return ms>=0&&ms<=maxTime&&Number.isFinite(parseMoment(v.replace(/\.\d{1,3}Z$/,'Z')))?ms:NaN;};
    const title=val('title'),start=iso?stamp(val('isoStart')):parseMoment(val('sd')+'T'+val('st')),end=iso?stamp(val('isoEnd')):parseMoment(val('ed')+'T'+val('et'));
    const durationMs=ix.seconds<0?end-start:Math.round(Number(val('seconds'))*1000);
    const rate=Number(val('rate')||0),costRate=Number(val('cost')||0), bill=val('billable').toLowerCase();
    const tags=[...new Map(val('tags').split(',').map(s=>s.trim()).filter(Boolean).map(s=>[s.toLowerCase(),s])).values()];
    const okMoney=n=>Number.isFinite(n)&&n>=0&&n<=1e6&&Math.abs(n*100-Math.round(n*100))<.0001;
    if(!validTitle(title)||!Number.isFinite(start)||!Number.isFinite(end)||end<=start||!Number.isFinite(durationMs)||durationMs<0||durationMs>end-start||!okMoney(rate)||!okMoney(costRate)||tags.length>16||tags.some(t=>t.length>40)||val('project').length>120||val('client').length>120||!['','yes','no','true','false','1','0','y','n','billable','non-billable','是','否'].includes(bill)){skipped++;continue;}
    rows.push({title,start,end,durationMs,currency:val('currency'),project:val('project'),client:val('client'),tags,billable:['yes','true','1','y','billable','是'].includes(bill),rate,costRate});
  }
  return {rows,skipped};
}
export function plannedRow(r) {
  return {title:r.title,scheduledStart:r.start,scheduledEnd:r.end,startDate:dayKey(r.start),endDate:dayKey(r.end-1),hours:Math.round((r.end-r.start)/36000)/100,status:'planned'};
}
const recordKey = (title,start,end,projectId)=>JSON.stringify([title,start,end,projectId??null]);
const planKey = p=>JSON.stringify([p.title,p.startDate,p.endDate,p.hours,p.projectId,p.scheduledStart,p.scheduledEnd]);
export function mergeRows(draft,rows,target,now=Date.now(),uuid=()=>crypto.randomUUID()){
  const projects=draft.focus.projects;
  const projectKeys=new Map(projects.map(p=>[JSON.stringify([p.name,p.client]),p]));
  const sessionIds=new Set(draft.sessions.map(s=>s.id));
  const knownSessions=new Set(draft.sessions.map(s=>recordKey(s.title,s.startedAt,s.endedAt,s.projectId)));
  const knownPlans=new Set(draft.focus.plans.map(planKey));let added=0,duplicates=0,future=0;
  for(const row of rows){
    const name=row.project || row.client, pk=JSON.stringify([name,row.client]);
    let project=name?projectKeys.get(pk):null;
    const previousKey=recordKey(row.title,row.start,row.end,project?.id);
    if (row.currency && row.currency!==draft.focus.currency && (row.rate || row.costRate)) throw Error('currency');
    if(target==='log' && row.end>now){future++;continue;}
    if(target==='log' && (((!name||project) && knownSessions.has(previousKey)) || sessionIds.has(row.cadenceId))){duplicates++;continue;}
    if(name&&!project){project={id:uuid(),name,client:row.client,estimateHours:0,budget:0,rate:row.rate,costRate:row.costRate,archived:false};projects.push(project);projectKeys.set(pk,project);}
    const projectId=project?.id??null;
    if(target==='plan'){const plan={...plannedRow(row),projectId};const key=planKey(plan);if(knownPlans.has(key)){duplicates++;continue;}
      draft.focus.plans.push({...plan,id:uuid()});knownPlans.add(key);
    }else{draft.sessions.push({id:uuid(),itemId:null,title:row.title,startedAt:row.start,endedAt:row.end,durationMs:row.durationMs??row.end-row.start,projectId,tags:row.tags,billable:row.billable,rate:row.rate,costRate:row.costRate});knownSessions.add(recordKey(row.title,row.start,row.end,projectId));}
    added++;
  }
  return {added,duplicates,future};
}

