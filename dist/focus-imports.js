import { getReminder, setReminder } from './focus-reminders.js';
import { t, getLocale } from './i18n.js';
import { readCalendar, readDetailedCSV, mergeRows } from './focus-files.js';
import { fileStatus, observeFile, disconnectFile, newSharedFile, openSharedFile, packFocus } from './focus-sync.js';
const button=(key,label)=>`<button type="button" class="button secondary" data-focus-file="${key}">${label}</button>`;
const fileMessage = () => {
  const s=fileStatus();
  if (s.error==='conflict')return t('Changes were found on both devices. Sync stopped and your local edits were kept. Download your copy before choosing which file to use.','两台设备都有更改，同步已停止，本地修改保留。请先下载本地副本，再选择要使用的文件。');
  if (s.error)return t('File sync stopped. Check file access and reconnect. Local time entries are still here.','文件同步已停止。请检查文件权限后重新连接，本地记录仍在。');
  return s.name?t('Connected: {name}', '已连接：{name}',{name:s.name}):t('No file connected.', '未连接文件。');
};
export function renderFocusImports(){
  const f=fileStatus();return `<details class="focus-tools"><summary>${t('Import & connect','导入与连接')}</summary><div class="focus-tools-grid">
    <section><h3>${t('Calendar and time files','日历与工时文件')}</h3><p>${t('Preview timed .ics events from your calendar, or bring in a Toggl detailed CSV or Cadence report. Choose what to add.','预览日历中的 .ics 定时事件，或导入 Toggl 详细 CSV 或 Cadence 报告，再选择要添加的记录。')}</p>
      <div class="focus-tool-buttons">${button('import',t('Import a file','导入文件'))}${button('feed',t('Read calendar URL','读取日历链接'))}</div><input data-time-upload hidden type="file" accept=".ics,.csv,text/calendar,text/csv"></section>
    <section><h3>${t('Take Focus to another device','在其他设备上使用专注工作区')}</h3><p>${t('Use your browser’s Install or Add to Home Screen option for offline access after your first visit. Download a Focus-only copy. In desktop Chrome or Edge, connect a file in your synced folder to exchange changes while Cadence is open. Reconnect after reloading.','首次在线访问后，可通过浏览器的安装或添加到主屏幕功能离线使用。下载仅含专注数据的副本。桌面 Chrome 或 Edge 可连接同步文件夹中的文件，在 Cadence 打开时交换更改。刷新后需要重新连接。')}</p>
      <div class="focus-tool-buttons">${button('snapshot',t('Download Focus data','下载专注数据'))} ${button('restore',t('Restore Focus data','恢复专注数据'))}
      ${f.supported?button('new',t('Create synced file','新建同步文件'))+button('open',t('Connect existing file','连接已有文件')):''}</div>
      <input data-focus-restore type="file" accept=".json,application/json" hidden><p data-file-status role="status"></p><button type="button" class="text-button" data-focus-file="disconnect" ${f.name?'':'hidden'}>${t('Disconnect','断开连接')}</button></section>
    <section><h3>${t('Browser activity suggestions','浏览器活动建议')}</h3><p>${t('The optional desktop browser extension records time on sites you choose. Review its suggestions and import the CSV when you want them in your timesheet.','可选桌面浏览器扩展仅记录你选择的网站上的时长。先检查建议，再导出 CSV 并导入工时表。')}</p><a class="button secondary" href="./companions/cadence-browser.zip" download>${t('Download extension','下载扩展')}</a>
      <p>${t('Unzip, open the extensions page in Chrome or Edge, enable Developer mode and choose Load unpacked. Tracking starts switched off.','解压后，打开 Chrome 或 Edge 的扩展页面，启用开发者模式，选择“加载已解压的扩展”。记录默认关闭。')}</p></section>
    <section><h3>${t('Ask your AI assistant','让 AI 助手查询工时')}</h3><p>${t('Connect a local Focus data file to an MCP-compatible assistant. It can answer questions about time, estimates and earnings. You choose the file and the assistant.','将本地专注数据文件连接到兼容 MCP 的助手，即可查询工时、估算和收入。文件和助手都由你选择。')}</p>
      <a class="button secondary" href="./companions/cadence-focus.mjs" download>${t('Download MCP companion','下载 MCP 工具')}</a><details><summary>${t('Setup and scheduled reports','设置与定时报表')}</summary><p>${t('Requires Node.js 20+. In the assistant’s local MCP settings use node as the command and the two absolute file paths below as arguments. Read-only by default. Your assistant receives the results it requests.','需要 Node.js 20 或更高版本。在助手的本地 MCP 设置中将命令设为 node，并将下方两个绝对路径作为参数。默认为只读；助手会收到其查询结果。')}</p><code>node /path/cadence-focus.mjs /path/cadence-focus.json</code><p>${t('Add --write to allow the assistant to log time and create projects in that file. For an unattended CSV report, schedule this command with your OS scheduler:','添加 --write 可允许助手在该文件中记录工时并创建项目。如需无人值守的 CSV 报表，可在系统计划任务中定时运行：')}</p><code>node /path/cadence-focus.mjs /path/cadence-focus.json --csv /path/report.csv</code></details></section>
    <section><h3>${t('Focus interval reminder','专注间隔提醒')}</h3><label class="field">${t('Remind me to take a break','提醒我休息')}<select data-reminder>${[0,15,25,45,60,90].map(n=>`<option value="${n}" ${n===getReminder()?'selected':''}>${n?t('{n} minutes','{n} 分钟',{n}):t('Off','关闭')}</option>`).join('')}</select></label><p>${t('One reminder per running timer while Cadence is open. The timer continues until you stop it.','每段计时提醒一次，Cadence 需保持打开。计时器会继续运行，直到你手动停止。')}</p>${globalThis.Notification && Notification.permission==='default'?button('notifications',t('Allow desktop alerts','允许桌面提醒')):''}</section>
  </div></details>`;
}
function toastError(error,toast){
  if(error?.name==='AbortError')return;
  const msgs={currency:['This file uses a different billing currency. Import separately; Cadence does not convert currencies.','文件使用不同的计费币种，无法直接合并。Cadence 不进行货币转换。'],limit:['Import up to 2,000 entries per file.','每个文件最多可导入 2,000 条记录。'],nonempty:['Choose a new, empty file. Use Connect existing file to open an existing copy.','请选择新建的空文件。如要使用现有副本，请选择“连接已有文件”。'],size:['Choose a file smaller than 5 MB.','请选择小于 5 MB 的文件。']};
  toast(t(...(msgs[error?.message]||['Could not complete this action. Check the file format, date columns and permissions. Your workspace was kept.','无法完成操作。请检查文件格式、日期列和访问权限，现有数据已保留。'])));
}
export function bindFocusImports(ctx){
  const { root,modal,openDialog,dialogHeading,escape,toast,update }=ctx;
  const tools=root.querySelector('.focus-tools');if(!tools)return ()=>{};
  const abort=new AbortController(),options={signal:abort.signal};
  const status=()=>{tools.querySelector('[data-file-status]').textContent=fileMessage();tools.querySelector('[data-focus-file="disconnect"]').hidden=!fileStatus().name;};status();
  const remove=observeFile(status);
  function preview(data,isCSV){
    const {rows,skipped}=data;
    if(!rows.length){toast(t('No supported timed entries found. Calendar imports accept individual timed events; CSV needs a detailed time export.','未找到支持的工时记录。日历需要单次定时事件，CSV 需要工时明细。'));return;}
    const fmt=new Intl.DateTimeFormat(getLocale(),{dateStyle:'medium',timeStyle:'short'}),selected=new Set();
    rows.forEach((_,i)=>selected.add(i));
    openDialog(`${dialogHeading(t('IMPORT PREVIEW','导入预览'),t('Choose time entries','选择工时记录'))}
      <p class="focus-import-note">${t('{n} available · {s} skipped. Calendar entries need a start and end time. Recurring series and all-day events are skipped.','可导入 {n} 条，已跳过 {s} 条。日历事件需有起止时间；重复系列和全天事件将跳过。',{n:rows.length,s:skipped})}</p>
      <label class="field">${t('Add selected entries to','将选中记录添加至')}<select data-import-target><option value="plan" ${!isCSV?'selected':''}>${t('Plan as tasks','计划任务')}</option><option value="log" ${isCSV?'selected':''}>${t('Timesheet as completed work','已完成工时')}</option></select></label>
      <p class="focus-import-note">${t('Only past entries can be logged as work. Matching entries already present are skipped.','仅过去的记录可计入工时，已有的匹配记录将跳过。')}</p>
      <label class="focus-import-select"><input data-all type="checkbox" checked> ${t('Select all','全选')}</label><div class="focus-import-list">${rows.map((r,i)=>`<label><input type="checkbox" data-import-index="${i}" checked><span><strong>${escape(r.title)}</strong><small>${escape(fmt.format(r.start))} – ${escape(fmt.format(r.end))}${r.project?' · '+escape(r.project):''}</small></span></label>`).join('')}</div>
      <div class="dialog-actions"><button class="button secondary" data-close>${t('Cancel','取消')}</button><button class="button primary" data-commit-import></button></div>`);
    const commit=modal.querySelector('[data-commit-import]'),all=modal.querySelector('[data-all]');
    const label=()=>{commit.textContent=t('Import selected ({n})','导入所选（{n}）',{n:selected.size});commit.disabled=!selected.size;all.checked=selected.size===rows.length;all.indeterminate=selected.size>0&&selected.size<rows.length;};label();
    modal.querySelector('.focus-import-list').onchange=e=>{const n=Number(e.target.dataset.importIndex);if(e.target.checked)selected.add(n);else selected.delete(n);label();};
    all.onchange=()=>{modal.querySelectorAll('[data-import-index]').forEach((box,i)=>{box.checked=all.checked;if(box.checked)selected.add(i);else selected.delete(i);});label();};
    commit.onclick=()=>{try{let stats;const target=modal.querySelector('[data-import-target]').value;
      update(draft=>{stats=mergeRows(draft,rows.filter((_,i)=>selected.has(i)),target);});modal.close();
      toast(t('Added {added}; {duplicates} duplicates and {future} future time entries skipped.','已添加 {added} 条；跳过重复 {duplicates} 条、未来工时 {future} 条。',stats));
    }catch(e){toastError(e,toast);}};
  }
  tools.addEventListener('click',async e=>{const a=e.target.closest('[data-focus-file]')?.dataset.focusFile;if(!a)return;
    try{if(a==='notifications'){await Notification.requestPermission();ctx.render();return;}
      if(a==='feed'){
        openDialog(`${dialogHeading(t('EXTERNAL CALENDAR','外部日历'),t('Read a calendar feed','读取日历订阅源'))}<form data-feed-form><label class="field">${t('iCalendar feed URL','iCalendar 订阅链接')}<input type="url" name="feed" required placeholder="https://…" autofocus></label><p class="focus-import-note">${t('Cadence reads the URL when you click Preview. The calendar host must allow browser access. The address is not saved. If the host blocks access, import an .ics file instead.','点击预览时，浏览器会读取链接。日历提供方必须允许跨域访问。链接不会保存。如不允许读取，请改为导入 .ics 文件。')}</p><p data-feed-error role="alert"></p><div class="dialog-actions"><button type="button" class="button secondary" data-close>${t('Cancel','取消')}</button><button type="submit" class="button primary">${t('Preview','预览')}</button></div></form>`);
        const form=modal.querySelector('[data-feed-form]');
        form.onsubmit=async event=>{event.preventDefault();const go=form.querySelector('[type=submit]');go.disabled=true;
          try{const u=new URL(form.elements.feed.value.replace(/^webcal:/i,'https:'));if(u.protocol!=='https:' || u.username || u.password)throw Error();
            const response=await fetch(u.href,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});
            if(!response.ok || Number(response.headers.get('content-length'))>5_000_000)throw Error();
            const reader=response.body.getReader(),chunks=[];let length=0;
            while(true){const {value,done}=await reader.read();if(done)break;length+=value.byteLength;if(length>5_000_000){await reader.cancel();throw Error();}chunks.push(value);}
            const data=readCalendar(await new Blob(chunks).text());if(modal.open && form.isConnected && !abort.signal.aborted)preview(data,false);
          }catch{if(form.isConnected)form.querySelector('[data-feed-error]').textContent=t('Could not read this feed. Check the HTTPS address or export a calendar file and use Import a file.','无法读取订阅源。请检查 HTTPS 地址，或导出日历文件后选择“导入文件”。');}finally{go.disabled=false;}};
        return;}
      if(a==='import')tools.querySelector('[data-time-upload]').click();
      if(a==='restore')tools.querySelector('[data-focus-restore]').click();
      if(a==='new')await newSharedFile();if(a==='open')await openSharedFile();if(a==='disconnect')disconnectFile();
      if(a==='snapshot'){const link=document.createElement('a');link.download='cadence-focus.json';link.href=URL.createObjectURL(new Blob([JSON.stringify(packFocus(ctx.state))],{type:'application/json'}));link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);}
    }catch(err){toastError(err,toast);}},options);
  tools.addEventListener('change',async e=>{
    if(e.target.matches('[data-reminder]')){setReminder(Number(e.target.value));return;}
    const file=e.target.files?.[0];if(!file)return; e.target.value='';
    try{if(file.size>5_000_000)throw Error('size');const source=await file.text();if(abort.signal.aborted)return;
      if(e.target.matches('[data-focus-restore]')){const {readFocusFile}=await import('./focus-sync.js');const snap=readFocusFile(source,ctx.state,{allowModuleExport:true});
        ctx.confirmDialog(t('Replace Focus data?','替换专注数据？'),t('Replace projects, planned tasks, the running timer and all time entries with {n} entries from this file? Other modules are kept.','使用这个文件中的 {n} 条记录替换项目、计划任务、正在运行的计时器和全部工时记录？其他模块将保留。',{n:snap.sessions.length}),t('Restore','恢复'),()=>{disconnectFile();update(s=>{s.focus=snap.focus;s.timer=snap.timer;s.sessions=snap.sessions;});});return;}
      const csv=file.name.toLowerCase().endsWith('.csv');preview(csv?readDetailedCSV(source):readCalendar(source),csv);
    }catch(err){toastError(err,toast);}
  },options);
  return ()=>{abort.abort();remove();};
}

