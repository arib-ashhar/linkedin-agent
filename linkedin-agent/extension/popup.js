const $ = (id) => document.getElementById(id);

function timeAgo(ts) {
  if (!ts) return '—';
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
}

async function render() {
  const { enabled = true, stats = {}, serviceUrl = 'http://localhost:8787' } =
    await chrome.storage.local.get(['enabled', 'stats', 'serviceUrl']);

  $('enabled').checked = enabled !== false;
  $('seen').textContent = stats.seen || 0;
  $('sent').textContent = stats.sent || 0;
  $('lastSync').textContent = timeAgo(stats.lastSync);
  $('dash').href = serviceUrl;

  // Probe the service.
  try {
    const r = await fetch(`${serviceUrl}/health`, { cache: 'no-store' });
    $('status').textContent = r.ok ? 'online' : 'error';
    $('status').className = r.ok ? 'ok' : 'bad';
  } catch {
    $('status').textContent = 'offline';
    $('status').className = 'bad';
  }
}

$('enabled').addEventListener('change', (e) => {
  chrome.storage.local.set({ enabled: e.target.checked });
});
$('opts').addEventListener('click', (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); });

render();
