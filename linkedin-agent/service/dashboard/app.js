// Dashboard logic: fetches /api/stats and /api/posts, renders widgets + table.
const $ = (id) => document.getElementById(id);

function timeAgo(ts) {
  if (!ts) return '—';
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function esc(s) {
  const d = document.createElement('div');
  d.textContent = s ?? '';
  return d.innerHTML;
}

function relColor(r) {
  if (r >= 80) return 'var(--green)';
  if (r >= 60) return 'var(--amber)';
  return '#64748b';
}

function barList(el, items, labelKey, valueKey) {
  if (!items || items.length === 0) { el.innerHTML = '<div class="muted" style="font-size:13px;">no data yet</div>'; return; }
  const max = Math.max(...items.map((i) => i[valueKey]), 1);
  el.innerHTML = items.map((i) => `
    <div class="bar-row">
      <span class="name">${esc(i[labelKey] || '—')}</span>
      <span class="bar-track"><span class="bar-fill" style="width:${(i[valueKey] / max) * 100}%"></span></span>
      <span class="n">${i[valueKey]}</span>
    </div>`).join('');
}

async function loadStats() {
  const s = await fetch('/api/stats').then((r) => r.json());

  $('stats').innerHTML = [
    ['Scraped today', s.scrapedToday],
    ['Scraped 7d', s.scraped7d],
    ['Scraped total', s.scrapedTotal],
    ['Relevant today', s.relevantToday],
    ['Relevant 7d', s.relevant7d],
    ['Hiring (below cut)', s.hiringNotRelevant],
    ['Pending classify', s.pending],
  ].map(([label, num]) => `
    <div class="stat"><div class="num">${num}</div><div class="label">${label}</div></div>`).join('');

  // per-day: convert days_ago -> label
  const perDay = (s.perDay || []).map((d) => ({
    name: d.days_ago === 0 ? 'today' : `${d.days_ago}d ago`, n: d.n,
  }));
  barList($('perDay'), perDay, 'name', 'n');

  const buckets = ['0-19', '20-39', '40-59', '60-79', '80-100'];
  const hist = buckets.map((label, i) => ({
    name: label, n: (s.histogram.find((h) => h.bucket === i) || {}).n || 0,
  }));
  barList($('histogram'), hist, 'name', 'n');

  barList($('topCompanies'), s.topCompanies, 'company', 'n');
  barList($('topRoles'), s.topRoles, 'role', 'n');

  const digestInfo = s.lastDigest
    ? `last digest ${timeAgo(s.lastDigest.sent_at)} (${s.lastDigest.count} posts)`
    : 'no digest sent yet';
  $('lastInfo').textContent =
    `last scrape ${timeAgo(s.lastScrape)} · ${digestInfo} · threshold ${s.threshold}%`;
}

async function loadPosts() {
  const min = Number($('minRange').value);
  const posts = await fetch(`/api/posts?min=${min}`).then((r) => r.json());
  const rows = $('rows');
  $('emptyMsg').style.display = posts.length ? 'none' : 'block';

  rows.innerHTML = posts.map((p) => `
    <tr>
      <td><span class="pill" style="background:${relColor(p.relevance)}">${p.relevance}%</span></td>
      <td><strong>${esc(p.company || 'Unknown')}</strong><br>
          <span class="muted">${esc(p.role || '—')}</span><br>
          <span class="muted" style="font-size:12px;">${esc(p.author || '')}</span></td>
      <td class="post-text">${esc((p.text || '').slice(0, 180))}${(p.text || '').length > 180 ? '…' : ''}</td>
      <td class="muted" style="font-size:12px;max-width:200px;">${esc(p.reason || '')}</td>
      <td class="muted" style="font-size:12px;white-space:nowrap;">${timeAgo(p.scraped_at)}</td>
      <td style="white-space:nowrap;">
        ${p.permalink ? `<a href="${esc(p.permalink)}" target="_blank">post</a>` : ''}
        ${p.job_link ? ` · <a href="${esc(p.job_link)}" target="_blank">job</a>` : ''}
      </td>
    </tr>`).join('');
}

async function refresh() {
  try { await Promise.all([loadStats(), loadPosts()]); }
  catch (e) { $('lastInfo').textContent = 'service unreachable — is it running?'; }
}

$('refreshBtn').onclick = refresh;
$('minRange').oninput = () => { $('minVal').textContent = $('minRange').value + '%'; loadPosts(); };
$('digestBtn').onclick = async () => {
  $('digestBtn').textContent = 'Sending…';
  try {
    const r = await fetch('/api/send-digest', { method: 'POST' }).then((r) => r.json());
    $('digestBtn').textContent = r.sent ? `Sent ${r.count}` : 'Nothing to send';
  } catch { $('digestBtn').textContent = 'Failed'; }
  setTimeout(() => ($('digestBtn').textContent = 'Send digest now'), 2500);
};

refresh();
setInterval(refresh, 15000); // auto-refresh every 15s
