/** Only allow-listed hostnames and timestamps reach this export. */
export function timeCSV(rows) {
  return ['Title,Start (ISO),End (ISO),Tags', ...rows.map(({domain,start,end}) =>
    [domain, new Date(start).toISOString(), new Date(end).toISOString(), 'browser'].join(',')
  )].join('\r\n');
}
