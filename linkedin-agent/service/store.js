// SQLite data layer: schema, dedupe, inserts, analytics queries, retention.
import fs from 'node:fs';
import Database from 'better-sqlite3';
import { DATA_DIR, DB_PATH } from './config.js';

fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS posts (
    urn            TEXT PRIMARY KEY,
    author         TEXT,
    author_url     TEXT,
    text           TEXT,
    permalink      TEXT,
    job_link       TEXT,
    posted_at      INTEGER,
    scraped_at     INTEGER,
    is_hiring      INTEGER DEFAULT 0,
    relevance      INTEGER DEFAULT 0,
    role           TEXT,
    company        TEXT,
    reason         TEXT,
    status         TEXT DEFAULT 'pending',   -- pending | classified | error
    classified_at  INTEGER,
    emailed        INTEGER DEFAULT 0
  );

  CREATE INDEX IF NOT EXISTS idx_posts_scraped_at ON posts(scraped_at);
  CREATE INDEX IF NOT EXISTS idx_posts_relevance  ON posts(relevance);
  CREATE INDEX IF NOT EXISTS idx_posts_status     ON posts(status);

  CREATE TABLE IF NOT EXISTS digests (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    sent_at INTEGER,
    count   INTEGER
  );
`);

const insertStmt = db.prepare(`
  INSERT INTO posts (urn, author, author_url, text, permalink, job_link, posted_at, scraped_at, status)
  VALUES (@urn, @author, @author_url, @text, @permalink, @job_link, @posted_at, @scraped_at, 'pending')
  ON CONFLICT(urn) DO NOTHING
`);

// Insert a batch of scraped posts. Returns how many were newly inserted.
export function insertPosts(posts, scrapedAt) {
  const tx = db.transaction((rows) => {
    let inserted = 0;
    for (const p of rows) {
      if (!p.urn) continue;
      const res = insertStmt.run({
        urn: String(p.urn),
        author: p.author ?? null,
        author_url: p.authorUrl ?? null,
        text: p.text ?? '',
        permalink: p.permalink ?? null,
        job_link: p.jobLink ?? null,
        posted_at: p.postedAt ?? null,
        scraped_at: scrapedAt,
      });
      inserted += res.changes;
    }
    return inserted;
  });
  return tx(posts);
}

const pendingStmt = db.prepare(`SELECT urn, text, author FROM posts WHERE status = 'pending' ORDER BY scraped_at ASC LIMIT ?`);
export function getPending(limit = 20) {
  return pendingStmt.all(limit);
}

const classifyStmt = db.prepare(`
  UPDATE posts SET
    is_hiring = @is_hiring,
    relevance = @relevance,
    role = @role,
    company = @company,
    reason = @reason,
    status = @status,
    classified_at = @classified_at
  WHERE urn = @urn
`);
export function saveClassification(urn, c, now) {
  classifyStmt.run({
    urn,
    is_hiring: c.is_hiring ? 1 : 0,
    relevance: Math.max(0, Math.min(100, Math.round(c.relevance_score ?? 0))),
    role: c.role ?? null,
    company: c.company ?? null,
    reason: c.reason ?? null,
    status: c.status ?? 'classified',
    classified_at: now,
  });
}

// Posts to include in the next digest: relevant, hiring, not yet emailed.
const digestSelectStmt = db.prepare(`
  SELECT * FROM posts
  WHERE is_hiring = 1 AND relevance >= ? AND emailed = 0 AND status = 'classified'
  ORDER BY relevance DESC, scraped_at DESC
`);
export function getDigestCandidates(threshold) {
  return digestSelectStmt.all(threshold);
}

const markEmailedStmt = db.prepare(`UPDATE posts SET emailed = 1 WHERE urn = ?`);
export function markEmailed(urns) {
  const tx = db.transaction((list) => {
    for (const urn of list) markEmailedStmt.run(urn);
  });
  tx(urns);
}

const logDigestStmt = db.prepare(`INSERT INTO digests (sent_at, count) VALUES (?, ?)`);
export function logDigest(sentAt, count) {
  logDigestStmt.run(sentAt, count);
}

// ---- Dashboard queries ----
const listStmt = db.prepare(`
  SELECT urn, author, author_url, text, permalink, job_link, posted_at, scraped_at,
         is_hiring, relevance, role, company, reason, status, emailed
  FROM posts
  WHERE is_hiring = 1 AND relevance >= ?
  ORDER BY scraped_at DESC
  LIMIT ?
`);
export function listRelevant(minRelevance = 0, limit = 200) {
  return listStmt.all(minRelevance, limit);
}

export function stats(threshold) {
  const since = (days) => Date.now() - days * 86400_000;
  const count = (sql, ...args) => db.prepare(sql).get(...args).n;

  const scrapedToday = count(`SELECT COUNT(*) n FROM posts WHERE scraped_at >= ?`, since(1));
  const scraped7d = count(`SELECT COUNT(*) n FROM posts WHERE scraped_at >= ?`, since(7));
  const scrapedTotal = count(`SELECT COUNT(*) n FROM posts`);
  const relevantToday = count(
    `SELECT COUNT(*) n FROM posts WHERE is_hiring=1 AND relevance>=? AND scraped_at >= ?`, threshold, since(1));
  const relevant7d = count(
    `SELECT COUNT(*) n FROM posts WHERE is_hiring=1 AND relevance>=? AND scraped_at >= ?`, threshold, since(7));
  const hiringNotRelevant = count(
    `SELECT COUNT(*) n FROM posts WHERE is_hiring=1 AND relevance<?`, threshold);
  const pending = count(`SELECT COUNT(*) n FROM posts WHERE status='pending'`);

  // posts scraped per day, last 7 days
  const perDay = db.prepare(`
    SELECT CAST((? - scraped_at) / 86400000 AS INTEGER) AS days_ago, COUNT(*) n
    FROM posts WHERE scraped_at >= ?
    GROUP BY days_ago ORDER BY days_ago ASC
  `).all(Date.now(), since(7));

  // relevance histogram in 20-point buckets (hiring posts only).
  // MIN(...,4) folds a perfect 100 (which would be bucket 5) into the 80-100 bucket.
  const histogram = db.prepare(`
    SELECT MIN(relevance / 20, 4) AS bucket, COUNT(*) n
    FROM posts WHERE is_hiring = 1
    GROUP BY bucket ORDER BY bucket ASC
  `).all();

  const topCompanies = db.prepare(`
    SELECT company, COUNT(*) n FROM posts
    WHERE is_hiring=1 AND company IS NOT NULL AND company <> ''
    GROUP BY company ORDER BY n DESC LIMIT 8
  `).all();

  const topRoles = db.prepare(`
    SELECT role, COUNT(*) n FROM posts
    WHERE is_hiring=1 AND role IS NOT NULL AND role <> ''
    GROUP BY role ORDER BY n DESC LIMIT 8
  `).all();

  const lastScrape = db.prepare(`SELECT MAX(scraped_at) t FROM posts`).get().t;
  const lastDigest = db.prepare(`SELECT sent_at, count FROM digests ORDER BY sent_at DESC LIMIT 1`).get();

  return {
    scrapedToday, scraped7d, scrapedTotal,
    relevantToday, relevant7d, hiringNotRelevant, pending,
    perDay, histogram, topCompanies, topRoles,
    lastScrape, lastDigest: lastDigest ?? null,
    threshold,
  };
}

const deleteOldStmt = db.prepare(`DELETE FROM posts WHERE scraped_at < ?`);
export function purgeOlderThan(days) {
  const res = deleteOldStmt.run(Date.now() - days * 86400_000);
  return res.changes;
}

export default db;
