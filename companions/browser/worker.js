import { normalizeDomains } from './domains.js';

export function installRecorder(chrome, clock = Date.now) {
  const defaults = () => ({ enabled: false, domains: [], rows: [], current: null });
  let chain = Promise.resolve();

  async function focusedDomain(allowed) {
    try {
      const win = await chrome.windows.getLastFocused();
      if (!win?.focused || win.incognito || await chrome.idle.queryState(60) !== 'active') return null;
      const [tab] = await chrome.tabs.query({ windowId: win.id, active: true });
      if (!tab || tab.incognito) return null;
      const url = new URL(tab.url);
      return (url.protocol === 'http:' || url.protocol === 'https:') && allowed.includes(url.hostname) ? url.hostname : null;
    } catch {
      // Windows/tabs can disappear between those two queries.
      return null;
    }
  }

  async function processAction(msg = {}) {
    const { log = defaults() } = await chrome.storage.local.get('log');
    const now = clock(), prev = log.current;
    // Never infer work across sleep or a long gap between service worker wakeups.
    if (prev && now > prev.at && now - prev.at <= 100000) {
      const last = log.rows.at(-1);
      if (last?.domain === prev.domain && last.end === prev.at) last.end = now;
      else if (log.rows.length < 2000) log.rows.push({ domain: prev.domain, start: prev.at, end: now });
    }
    log.current = null;
    if (msg.op === 'settings') {
      log.domains = normalizeDomains(msg.domains);
      log.enabled = msg.enabled === true && log.domains.length > 0;
    }
    if (msg.op === 'clear') log.rows = [];
    if (log.enabled) {
      if (!await chrome.permissions.contains({permissions:['tabs']})) log.enabled = false;
      else if (log.rows.length < 2000) {
        const domain = await focusedDomain(log.domains);
        if (domain) log.current = { domain, at: now };
      }
    }
    await chrome.storage.local.set({log});
    return log;
  }
  function run(msg) {
    const next = chain.then(() => processAction(msg));
    chain = next.catch(() => {});
    return next;
  }
  const checkpoint = () => { run().catch(() => {}); };
  for (const event of [chrome.tabs.onActivated, chrome.tabs.onRemoved, chrome.windows.onFocusChanged, chrome.idle.onStateChanged, chrome.alarms.onAlarm]) event.addListener(checkpoint);
  chrome.tabs.onUpdated.addListener((id, change) => { if (change.url || change.status === 'complete') checkpoint(); });
  chrome.permissions.onRemoved.addListener(p => { if (p.permissions?.includes('tabs')) checkpoint(); });
  const arm = () => chrome.alarms.create('checkpoint', {periodInMinutes: 1});
  chrome.runtime.onInstalled.addListener(arm); chrome.runtime.onStartup.addListener(arm);
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return;
    run(msg).then(log => reply({log}), () => reply({error:true}));
    return true;
  });
}
if (globalThis.chrome?.runtime?.id) installRecorder(globalThis.chrome);
