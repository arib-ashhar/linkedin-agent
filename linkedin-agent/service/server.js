// Entry point: HTTP API (ingest + dashboard data), static dashboard, classify
// worker, and the digest/cleanup scheduler.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { config, ROOT } from './config.js';
import { insertPosts, listRelevant, stats } from './store.js';
import { startWorker } from './worker.js';
import { startScheduler } from './scheduler.js';
import { sendDigest } from './digest.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: '4mb' }));

// CORS: the extension content script POSTs from the linkedin.com origin.
app.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Headers', 'Content-Type, X-Ingest-Token');
  res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// --- Ingest API (called by the browser extension) ---
app.post('/ingest', (req, res) => {
  if (config.ingestToken && req.get('X-Ingest-Token') !== config.ingestToken) {
    return res.status(401).json({ error: 'bad ingest token' });
  }
  const posts = Array.isArray(req.body?.posts) ? req.body.posts : [];
  if (posts.length === 0) return res.json({ ok: true, inserted: 0, received: 0 });

  const inserted = insertPosts(posts, Date.now());
  res.json({ ok: true, received: posts.length, inserted });
});

// --- Dashboard data APIs (read-only) ---
app.get('/api/posts', (req, res) => {
  const min = Number(req.query.min ?? 0);
  const limit = Math.min(Number(req.query.limit ?? 200), 1000);
  res.json(listRelevant(min, limit));
});

app.get('/api/stats', (req, res) => {
  res.json(stats(config.relevanceThreshold));
});

// Manual "send digest now" button on the dashboard.
app.post('/api/send-digest', async (req, res) => {
  try {
    const result = await sendDigest();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/health', (req, res) => res.json({ ok: true }));

// --- Static dashboard ---
app.use('/', express.static(path.join(__dirname, 'dashboard')));

app.listen(config.port, () => {
  console.log(`\n  LinkedIn Hiring Agent service`);
  console.log(`  Dashboard:  http://localhost:${config.port}`);
  console.log(`  Ingest:     POST http://localhost:${config.port}/ingest`);
  console.log(`  Ollama:     ${config.ollama.baseUrl} (${config.ollama.model})`);
  console.log(`  Threshold:  ${config.relevanceThreshold}%   Retention: ${config.retentionDays}d\n`);
  startWorker();
  startScheduler();
});
