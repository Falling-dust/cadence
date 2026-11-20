export function normalizeDomains(input) {
  if (!Array.isArray(input)) throw new Error('domain');
  const domains = [...new Set(input.map(v => v.trim().toLowerCase()).filter(Boolean))];
  // The hostname is also the CSV entry title (Cadence titles max out at 180 characters).
  const label = /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/;
  if (domains.length > 100 || domains.some(d => d.length > 180 || !d.split('.').every(part => label.test(part)))) throw new Error('domain');
  return domains;
}

/** Explicit popup action. Never include a URL, page path, or browsing history. */
export function trackPageLink(tab) {
  if (!tab || tab.incognito || typeof tab.title !== 'string') return null;
  try { if (!['http:', 'https:'].includes(new URL(tab.url).protocol)) return null; } catch { return null; }
  const title = tab.title.trim().slice(0, 180).toWellFormed();
  return title ? 'https://cadence-priority-and-mood.avidpoppy3.chatgpt.site/#focus?title=' + encodeURIComponent(title) : null;
}
