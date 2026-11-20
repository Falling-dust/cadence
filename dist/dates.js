// A calendar day in the visitor’s time zone. UTC dates can change hours before or after local midnight.
export function localDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

// Treat each local day as a half-open interval; DST days can contain 23 or 25 hours.
// Splitting cumulative recorded milliseconds (rather than wall time) preserves imported durations.
export function sessionsOnDay(sessions, key) {
  const [year,month,day] = key.split('-').map(Number);
  const lo = +new Date(year,month-1,day), hi = +new Date(year,month-1,day+1);
  const slices = [];
  for (const s of sessions) {
    const start = Math.max(lo,s.startedAt), end = Math.min(hi,s.endedAt), span = s.endedAt-s.startedAt;
    if (span===0 && s.startedAt>=lo && s.startedAt<hi) { slices.push(s); continue; }
    if (start>=end) continue;
    const offset = time => Math.round(s.durationMs*((time-s.startedAt)/span));
    slices.push({...s, startedAt:start, endedAt:end, durationMs:offset(end)-offset(start)});
  }
  return slices;
}
