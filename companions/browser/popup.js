import { timeCSV } from './csv.js';
import { normalizeDomains, trackPageLink } from './domains.js';
const $=id=>document.getElementById(id);let zh=false,state=null;
const T=(a,b)=>zh?b:a,send=async msg=>{const r=await chrome.runtime.sendMessage(msg);if(r.error)throw Error();return r.log;};
function paint(){document.documentElement.lang=zh?'zh-CN':'en';$('lang').textContent=zh?'English':'简体中文';$('heading').textContent=T('Browser time','浏览器工时');
  $('hint').textContent=T('Only the exact domains listed below are timed, while their tab is active and you are using the device. URLs and page titles are never saved.','只记录下方域名在前台标签页且设备未闲置时的用时。不保存网址路径和页面标题。');
  $('track').textContent=T('Track this page in Cadence','在 Cadence 中记录此页');$('track').title=T('Open Cadence with this page title as a draft.','打开 Cadence，用当前页面标题填写草稿。');
  $('sites-label').textContent=T('Allowed domains (one per line)','允许的域名（每行一个）');$('record-label').textContent=T('Record suggestions','记录工时建议');
  $('save').textContent=T('Apply settings','应用设置');$('export').textContent=T('Export reviewed CSV','导出工时 CSV');$('clear').textContent=T('Clear records','清空记录');
  $('export').disabled=!state.rows.length;$('clear').disabled=!state.rows.length;
  $('msg').textContent=T('Saved intervals: ','已存时段：')+state.rows.length+'/2000';$('rows').replaceChildren();
  const groups=new Map();for(const r of state.rows)groups.set(r.domain,(groups.get(r.domain)||0)+r.end-r.start);for(const [domain,ms] of groups){const li=document.createElement('li');li.textContent=domain+' · '+Math.round(ms/1000)+T(' s',' 秒');$('rows').append(li);}
}
async function load(){zh=(await chrome.storage.local.get('zh')).zh??navigator.language.startsWith('zh');state=await send({op:'read'});$('domains').value=state.domains.join('\n');$('enabled').checked=state.enabled;paint();}
$('lang').onclick=async()=>{zh=!zh;await chrome.storage.local.set({zh});paint();};
$('save').onclick=async()=>{
  try {
    const domains=normalizeDomains($('domains').value.split(/[,，\n]/));
    const enable=$('enabled').checked && domains.length>0;
    if(enable && !await chrome.permissions.request({permissions:['tabs']})){
      $('enabled').checked=state.enabled;
      $('msg').textContent=T('Tab access was declined. Your settings were not changed.','未授予标签页权限，设置未更改。');
      return;
    }
    state=await send({op:'settings',domains,enabled:enable});
    if(!state.enabled)await chrome.permissions.remove({permissions:['tabs']});
    $('enabled').checked=state.enabled;paint();
  }catch{$('msg').textContent=T('Use exact hostnames such as example.com, without a path (180 characters maximum).','请填写 example.com 这样的完整域名，不含路径，最多 180 个字符。');}
};
$('track').onclick=async()=>{
  try{
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
    const url=trackPageLink(tab);
    if(!url)throw Error();
    await chrome.tabs.create({url});window.close();
  }catch{$('msg').textContent=T('Open an ordinary web page in a non-private window to start a draft.','请在非隐私窗口打开普通网页，再创建计时草稿。');}
};
$('clear').onclick=async()=>{if(confirm(T('Delete all saved intervals?','删除所有已保存时段？'))){state=await send({op:'clear'});paint();}};
$('export').onclick=async()=>{state=await send({op:'read'}); const a=document.createElement('a');a.download='cadence-browser-time.csv';a.href=URL.createObjectURL(new Blob([timeCSV(state.rows)],{type:'text/csv'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);};load();

