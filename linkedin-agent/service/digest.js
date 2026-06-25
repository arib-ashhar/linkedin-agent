// Builds and sends the periodic email digest of relevant hiring posts.
import nodemailer from 'nodemailer';
import { config } from './config.js';
import { getDigestCandidates, markEmailed, logDigest } from './store.js';

function esc(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function relevanceColor(r) {
  if (r >= 80) return '#16a34a';
  if (r >= 60) return '#ca8a04';
  return '#6b7280';
}

function renderHtml(posts) {
  const rows = posts.map((p) => `
    <div style="border:1px solid #e5e7eb;border-radius:10px;padding:14px 16px;margin:0 0 12px;">
      <div style="display:flex;justify-content:space-between;align-items:baseline;">
        <strong style="font-size:15px;">${esc(p.company || 'Unknown company')}</strong>
        <span style="background:${relevanceColor(p.relevance)};color:#fff;border-radius:999px;
                     padding:2px 10px;font-size:12px;font-weight:600;">${p.relevance}% match</span>
      </div>
      <div style="color:#111827;font-size:14px;margin:4px 0;">${esc(p.role || '(role not specified)')}</div>
      <div style="color:#6b7280;font-size:13px;margin:2px 0 8px;">by ${esc(p.author || 'unknown')}</div>
      ${p.reason ? `<div style="color:#374151;font-size:13px;font-style:italic;margin-bottom:8px;">“${esc(p.reason)}”</div>` : ''}
      <div>
        ${p.permalink ? `<a href="${esc(p.permalink)}" style="color:#2563eb;font-size:13px;margin-right:14px;">View post →</a>` : ''}
        ${p.job_link ? `<a href="${esc(p.job_link)}" style="color:#2563eb;font-size:13px;">Job link →</a>` : ''}
      </div>
    </div>`).join('');

  return `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:640px;margin:auto;">
    <h2 style="font-size:18px;">🎯 ${posts.length} relevant hiring post${posts.length === 1 ? '' : 's'}</h2>
    <p style="color:#6b7280;font-size:13px;">Sorted by relevance. From your LinkedIn feed.</p>
    ${rows}
    <p style="color:#9ca3af;font-size:12px;margin-top:16px;">Sent by your local LinkedIn Hiring Agent.</p>
  </div>`;
}

function renderText(posts) {
  return posts.map((p) =>
    `[${p.relevance}%] ${p.company || 'Unknown'} — ${p.role || 'role n/a'}\n` +
    `  by ${p.author || 'unknown'}\n` +
    (p.reason ? `  "${p.reason}"\n` : '') +
    (p.permalink ? `  Post: ${p.permalink}\n` : '') +
    (p.job_link ? `  Job:  ${p.job_link}\n` : '')
  ).join('\n');
}

let transporter = null;
function getTransporter() {
  if (transporter) return transporter;
  const { host, port, secure, user, pass } = config.smtp;
  if (!host || !user || !pass) {
    throw new Error('SMTP not configured — set SMTP_HOST/SMTP_USER/SMTP_PASS in .env');
  }
  transporter = nodemailer.createTransport({ host, port, secure, auth: { user, pass } });
  return transporter;
}

// Send the digest. Returns { sent, count }. Safe to call on a schedule.
export async function sendDigest() {
  const posts = getDigestCandidates(config.relevanceThreshold);

  if (posts.length === 0 && !config.sendEmptyDigest) {
    console.log('[digest] nothing new to send');
    return { sent: false, count: 0 };
  }

  const subject = posts.length
    ? `🎯 ${posts.length} new hiring post${posts.length === 1 ? '' : 's'} matching your profile`
    : 'No new hiring posts in this window';

  await getTransporter().sendMail({
    from: config.digestFrom,
    to: config.digestTo,
    subject,
    text: posts.length ? renderText(posts) : 'No new relevant hiring posts this period.',
    html: posts.length ? renderHtml(posts) : '<p>No new relevant hiring posts this period.</p>',
  });

  const now = Date.now();
  markEmailed(posts.map((p) => p.urn));
  logDigest(now, posts.length);
  console.log(`[digest] sent ${posts.length} post(s) to ${config.digestTo}`);
  return { sent: true, count: posts.length };
}

// `npm run test-email` — send immediately regardless of schedule.
if (process.argv.includes('--once')) {
  sendDigest()
    .then((r) => { console.log('Result:', r); process.exit(0); })
    .catch((e) => { console.error('Failed:', e.message); process.exit(1); });
}
