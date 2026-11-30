import { getState, update, validateState, subscribe } from './store.js';
import { t } from './i18n.js';
import { FOCUS_FILE_FORMAT, unpackWorkspace } from './workspace-transfer.js';
export const fileFormat = FOCUS_FILE_FORMAT;
export function packFocus(state) { return {format:fileFormat,focus:state.focus,timer:state.timer,sessions:state.sessions}; }
const localText = ()=>JSON.stringify(packFocus(getState()));
export function readFocusFile(text,base,{allowModuleExport = false} = {}) {
  if(typeof text!=='string'||new Blob([text]).size>5_000_000) throw Error('size');
  const input=JSON.parse(text);
  if (!allowModuleExport && input?.format !== fileFormat) throw Error('format');
  const {modules, data} = unpackWorkspace(input);
  if (modules.length !== 1 || modules[0] !== 'focus') throw Error('format');
  return packFocus(validateState({...base,focus:data.focus,timer:data.timer,sessions:data.sessions}));
}
let active=null, interval=null, unsubscribe=null, error='';
const listeners=new Set();
export const observeFile = fn=>{listeners.add(fn);return ()=>listeners.delete(fn);};
const notify=()=>{for(const fn of listeners)fn();};
export const fileStatus=()=>({name:active?.handle.name||'',error,supported:typeof window.showOpenFilePicker==='function' && typeof window.showSaveFilePicker==='function'});
function restore(data){update(state=>{state.focus=data.focus;state.timer=data.timer;state.sessions=data.sessions;});}
export function disconnectFile() { clearInterval(interval);unsubscribe?.();unsubscribe=null;active=null;error='';notify(); }
async function read(handle){const file=await handle.getFile();if(file.size>5_000_000)throw Error('size');return await file.text();}
async function write(handle,text){if(new Blob([text]).size>5_000_000)throw Error('size');const stream=await handle.createWritable();await stream.write(text);await stream.close();}
function attach(handle,saved){disconnectFile();const connection=active={handle,saved,busy:false};unsubscribe=subscribe(()=>syncFile());interval=setInterval(syncFile,8000);notify();return connection;}
export async function syncFile(){
  const c=active;if(!c || c.busy)return;c.busy=true;
  try{
    const raw=await read(c.handle);if(c!==active)return;
    const remote=JSON.stringify(readFocusFile(raw,getState())), local=localText();
    if(remote===local){c.saved=local;return;}
    if(remote!==c.saved && local!==c.saved) throw Error('conflict');
    if(remote!==c.saved){c.saved=remote;restore(JSON.parse(remote));}
    else if(local!==c.saved){await write(c.handle,local);c.saved=local;}
  }catch(e){if(c===active){disconnectFile();error=e.message==='conflict'?'conflict':'unavailable';notify();}}
  finally {c.busy=false;}
}
const types=[{description:'Cadence Focus',accept:{'application/json':['.json']}}];
export async function newSharedFile(){
  const handle=await window.showSaveFilePicker({suggestedName:'cadence-focus.json',types});
  if((await handle.getFile()).size)throw Error('nonempty');
  const value=localText();await write(handle,value);attach(handle,value);
}
export async function openSharedFile(){
  const [handle]=await window.showOpenFilePicker({types,multiple:false});
  const raw=await read(handle), snap=readFocusFile(raw,getState());
  // Opening a file replaces only Module 3. Ask after validating and showing the actual contents.
  if(!window.confirm(t('Use “{file}” with {n} time entries and {p} projects? It will replace this browser’s Focus data, including its running timer. Other modules stay as they are.','使用“{file}”中的 {n} 条工时和 {p} 个项目？当前浏览器的专注数据（包括正在运行的计时器）将被替换。其他模块保持不变。',{file:handle.name,n:snap.sessions.length,p:snap.focus.projects.length})))return;
  if(await handle.requestPermission({mode:'readwrite'})!=='granted')throw Error('permissions');
  disconnectFile();restore(snap);attach(handle,localText());
}

