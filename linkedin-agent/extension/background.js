// Service worker: receives scraped post batches from the content script and
// POSTs them to the local companion service. Tracks lightweight stats for popup.
const DEFAULTS = {
  serviceUrl: 'http://localhost:8787',
  ingestToken: '',
  enabled: true,
};

async function getSettings() {
  return new Promise((resolve) => {
    chrome.storage.local.get(DEFAULTS, (s) => resolve(s));
  });
}

async function bumpStat(deltaSeen, deltaSent, ok) {
  const today = new Date().toISOString().slice(0, 10);
  const { stats = {} } = await chrome.storage.local.get('stats');
  if (stats.day !== today) { stats.day = today; stats.seen = 0; stats.sent = 0; }
  stats.seen = (stats.seen || 0) + deltaSeen;
  stats.sent = (stats.sent || 0) + deltaSent;
  stats.lastSync = Date.now();
  stats.lastOk = ok;
  await chrome.storage.local.set({ stats });
}

async function sendBatch(posts) {
  const { serviceUrl, ingestToken } = await getSettings();
  const res = await fetch(`${serviceUrl}/ingest`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(ingestToken ? { 'X-Ingest-Token': ingestToken } : {}),
    },
    body: JSON.stringify({ posts }),
  });
  if (!res.ok) throw new Error(`ingest HTTP ${res.status}`);
  return res.json();
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type !== 'LHA_POSTS') return;
  (async () => {
    try {
      const result = await sendBatch(msg.posts);
      await bumpStat(msg.posts.length, result.inserted ?? 0, true);
      sendResponse({ ok: true, ...result });
    } catch (err) {
      await bumpStat(0, 0, false);
      sendResponse({ ok: false, error: err.message });
    }
  })();
  return true; // keep the message channel open for the async response
});

// Seed defaults on install.
chrome.runtime.onInstalled.addListener(async () => {
  const cur = await chrome.storage.local.get(DEFAULTS);
  await chrome.storage.local.set({ ...DEFAULTS, ...cur });
});
