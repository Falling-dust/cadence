import { getState, subscribe } from './store.js';
import { t } from './i18n.js';
// This is a device preference: a reminder on a laptop shouldn't turn on notifications on another device.
const key='cadence.focus.reminder';
function stored(key){try{return localStorage.getItem(key);}catch{return null;}}
function save(key,value){try{localStorage.setItem(key,value);}catch{}}
let minutes = Number(stored(key));if(![0,15,25,45,60,90].includes(minutes))minutes=0;
let delivered=stored(key+'.delivered')||'', timeout, toast;
export const getReminder=()=>minutes;
export function setReminder(value){if(![0,15,25,45,60,90].includes(value))return;minutes=value;save(key,String(value));schedule();}
function schedule(){
  clearTimeout(timeout);const {timer}=getState();if(!minutes||!timer||!toast)return;
  const token=timer.startedAt+':'+minutes,remaining=timer.startedAt+minutes*60_000-Date.now();
  if(token===delivered || token===stored(key+'.delivered'))return;
  if(remaining>0){timeout=setTimeout(schedule,Math.min(remaining,2_147_483_647));return;}
  delivered=token;save(key+'.delivered',token);
  const message=t('Your {n}-minute focus interval is up. Stop the timer for a break when you’re ready.','已专注 {n} 分钟。准备休息时，请停止计时器。',{n:minutes});
  toast(message,{duration:12000});
  if(document.hidden && globalThis.Notification?.permission==='granted'){
    try{new Notification('Cadence',{body:message,tag:'cadence-focus-break'});}catch{/* The visible in-app reminder is still available. */}
  }
}
export function startReminders(notify){
  toast=notify;subscribe(schedule);window.addEventListener('focus',schedule);document.addEventListener('visibilitychange',schedule);schedule();
}

