# LinkedIn Hiring Agent — Plan

## 1. Goal

Continuously watch my LinkedIn home feed, find posts related to **hiring**, judge
whether each one is **relevant to my experience and role** using a **local LLM**,
store the relevant ones in a local database, and:

- **Email me** a digest of relevant hiring posts on a **configurable interval**.
- Provide a **local dashboard** showing the relevant posts (with links), a
  **% relevance** score per post, and **analytics** (e.g. how many posts scraped
  today / last 7 days, how many were relevant, etc.).

Everything runs **locally** on my machine. The only outbound network calls are
the digest emails. My LinkedIn password is **never stored** — the scraper rides
my real, already-logged-in browser session.

---

## 2. Hard constraints & design rationale

- **No official LinkedIn API for the home feed.** The Marketing/Partner/Sign-In
  APIs do not expose your feed. So we read the rendered page.
- **Don't log in from a robot.** A headless bot logging in with raw credentials
  is the easiest pattern for LinkedIn to detect → account lock/ban, plus it means
  storing the password. We avoid this entirely.
- **Ride the real session.** A browser extension reads the feed while I'm logged
  in normally. Lowest ban risk, no stored password, no CAPTCHA/2FA fights.
- **Two components.** The extension is good at *reading the feed* but a bad place
  to hold SMTP creds, run a database, or run scheduled jobs. So a small **local
  companion service** handles storage, classification, email, and the dashboard.

### Trade-offs accepted
- The scraper only collects while a **browser is open** on this machine. To make
  it "always running in the background," a dedicated background tab keeps the
  feed gently auto-scrolling so new recommendations keep loading hands-off.
- LinkedIn's DOM changes occasionally; scraper selectors are isolated in **one
  file** so fixes are quick.

---

## 3. Architecture

```
┌──────────────────────────────────┐         ┌─────────────────────────────────────┐
│  Chrome/Edge Extension (MV3)      │         │  Local companion service (Node)     │
│                                   │  POST   │                                     │
│  • content script scrapes feed    │ ──────► │  • /ingest  dedupe by post URN      │
│    posts as the page renders      │ /ingest │  • SQLite store (posts + metrics)   │
│  • background tab auto-scrolls    │         │  • classify via local LLM (Ollama)  │ ──► http://localhost:11434
│    to "keep parsing" continuously │         │  • scheduler → email digest         │ ──► my inbox (SMTP)
│  • popup: on/off, status, counts  │         │  • dashboard (web UI + analytics)   │ ──► http://localhost:8787
└──────────────────────────────────┘         └─────────────────────────────────────┘
        (my real LinkedIn session)                  (everything else stays local)
```

### Data flow
1. **Scrape** — content script reads each feed post: author, post text,
   permalink/URN, timestamp, any attached job link.
2. **Ship** — posts batched and POSTed to `http://localhost:8787/ingest`.
3. **Dedupe + window** — service ignores already-seen URNs and drops posts older
   than the configured retention window.
4. **Classify (local LLM)** — Ollama receives post text **+ my profile** (read
   from a `.txt` file) and returns JSON:
   `{ is_hiring, relevance_score, role, company, link, reason }`.
5. **Store** — relevant hiring posts saved to SQLite; every scraped post counted
   for analytics (even non-relevant ones, for the metrics).
6. **Digest** — on the configurable interval, the service emails the relevant
   posts collected since the last digest, with links and % relevance.
7. **Dashboard** — local web page lists relevant posts + shows analytics.

---

## 4. Components in detail

### 4.1 Browser extension (`/extension`)
- **`manifest.json`** — Manifest V3. Host permissions for `*.linkedin.com` and
  `http://localhost:8787/*`. Permissions: `storage`, `tabs`, `alarms`.
- **`content.js`** — runs on `linkedin.com/feed`. Scrapes posts; uses a
  `MutationObserver` to catch lazily-loaded posts; extracts:
  - author name + profile URL
  - post text (full, expanding "see more" where possible)
  - post permalink / URN (stable dedupe key)
  - relative timestamp → resolved to absolute time
  - any outbound job/apply links in the post
- **`scrape-selectors.js`** — **all DOM selectors live here** (single source of
  truth for quick fixes when LinkedIn changes markup).
- **`autoscroll.js`** — gentle, randomized-interval scrolling so new feed
  recommendations keep loading without hammering the page.
- **`background.js`** (service worker) — batches scraped posts, POSTs to the
  local service, retries on failure, exposes status to the popup.
- **`popup.html` / `popup.js`** — toggle on/off, show "scraping: on", posts seen
  today, last successful sync, link to open the dashboard.

### 4.2 Local companion service (`/service`)
Node.js. Suggested stack: **Express** (HTTP), **better-sqlite3** (DB),
**node-cron** (scheduler), **nodemailer** (email), **fetch** (Ollama).

- **`server.js`** — boots Express, mounts ingest API + dashboard, starts cron.
- **`routes/ingest.js`** — `POST /ingest` accepts a batch of posts; dedupes;
  enqueues new ones for classification.
- **`classify.js`** — builds the prompt (profile + post), calls Ollama
  `/api/generate` (or `/api/chat`) with `format: json`, parses the result,
  validates the schema, returns the classification.
- **`store.js`** — better-sqlite3 wrapper. Tables (see §6). Handles dedupe by
  URN, retention window, and analytics aggregation queries.
- **`digest.js`** — gathers relevant posts since last digest, renders an HTML
  email, sends via nodemailer, records the send time.
- **`scheduler.js`** — node-cron job on the configurable interval → triggers
  `digest.js`; also a periodic retention/cleanup job.
- **`dashboard/`** — served at `http://localhost:8787/`. Lists relevant posts
  (link, company, role, % relevance, time) + analytics widgets. Plain
  HTML/JS + a small `/api/*` for the data (kept simple, no heavy framework).
- **`profile.txt`** — my role/experience in plain text; read at classify time so
  I can edit it without touching code.
- **`config.json`** / **`.env`** — see §5.

---

## 5. Configuration

### `profile.txt` (plain text — the relevance brain)
Free-form description of who I am and what I want, e.g. role, years, stack,
domain, location/remote preference, target seniority, and explicit
likes/dislikes. The classifier reads this verbatim into the prompt.

### `config.json` (behavior)
```jsonc
{
  "digestIntervalCron": "0 8,18 * * *",   // configurable; default 8am & 6pm
  "relevanceThreshold": 60,                // only email posts at/above this %
  "retentionDays": 7,                      // how long to keep posts for analytics
  "ollama": {
    "baseUrl": "http://localhost:11434",
    "model": "llama3.1:8b"                 // configurable local model
  },
  "port": 8787
}
```

### `.env` (secrets — git-ignored)
```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=me@gmail.com
SMTP_PASS=xxxx-app-password-xxxx          # Gmail App Password, not real password
DIGEST_TO=me@gmail.com
```

---

## 6. Database schema (SQLite)

```sql
-- every post we ever ingested (drives analytics + dedupe)
CREATE TABLE posts (
  urn            TEXT PRIMARY KEY,      -- LinkedIn post URN (dedupe key)
  author         TEXT,
  author_url     TEXT,
  text           TEXT,
  permalink      TEXT,                  -- link to the post
  job_link       TEXT,                  -- extracted apply/job link if any
  posted_at      INTEGER,              -- epoch ms (resolved from relative time)
  scraped_at     INTEGER,              -- epoch ms
  is_hiring      INTEGER,              -- 0/1 from classifier
  relevance      INTEGER,              -- 0..100 % relevance
  role           TEXT,                 -- extracted
  company        TEXT,                 -- extracted
  reason         TEXT,                 -- LLM's short justification
  classified_at  INTEGER,
  emailed        INTEGER DEFAULT 0     -- included in a digest yet?
);

CREATE INDEX idx_posts_scraped_at ON posts(scraped_at);
CREATE INDEX idx_posts_relevance  ON posts(relevance);

-- digest send log
CREATE TABLE digests (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  sent_at   INTEGER,
  count     INTEGER
);
```

---

## 7. Local LLM classification

- **Engine:** Ollama (`http://localhost:11434`), model configurable
  (default `llama3.1:8b`).
- **Call:** `/api/generate` with `format: "json"` and `stream: false` for a
  single structured response.
- **Prompt shape:**
  - System/intro: "You score LinkedIn feed posts for a job-seeker."
  - Inject `profile.txt` verbatim.
  - Inject the post text.
  - Ask for strict JSON:
    ```json
    {
      "is_hiring": true,
      "relevance_score": 0-100,
      "role": "string",
      "company": "string",
      "reason": "one short sentence"
    }
    ```
- **Rules baked into the prompt:** if not a hiring post → `is_hiring=false`,
  `relevance_score=0`. Relevance considers fit vs. `profile.txt`
  (stack, seniority, domain, location/remote).
- **Robustness:** validate JSON; on parse failure, retry once with a stricter
  instruction; if still bad, store as `is_hiring=0` and flag for review.

---

## 8. Dashboard & analytics

Served at `http://localhost:8787/`.

**Posts view**
- Table of relevant hiring posts: time, company, role, **% relevance** (bar/
  badge), post link, job link, LLM reason. Sortable; filter by min relevance.

**Analytics view**
- Scraped today / last 7 days / total.
- Relevant (hiring & above threshold) today / 7 days.
- Hiring-but-not-relevant count (so I can sanity-check the filter).
- Relevance score distribution (simple histogram).
- Posts-per-day sparkline/bar for the last 7 days.
- Top companies / top roles seen.
- Last scrape time, last digest time + count.

Data via small read-only `/api/posts` and `/api/stats` endpoints.

---

## 9. Email digest

- Triggered by `scheduler.js` on `digestIntervalCron`.
- Selects posts where `is_hiring=1 AND relevance>=threshold AND emailed=0`.
- HTML email: one block per post — company · role · **relevance %** · post link
  · job link · one-line reason. Sorted by relevance desc.
- Marks included posts `emailed=1`; logs to `digests` table.
- If nothing new, skip sending (configurable: send "nothing today" or stay quiet).

---

## 10. Project layout

```
linkedin-agent/
├─ plan.md
├─ README.md                 # setup + run instructions
├─ extension/
│  ├─ manifest.json
│  ├─ content.js
│  ├─ scrape-selectors.js
│  ├─ autoscroll.js
│  ├─ background.js
│  ├─ popup.html
│  └─ popup.js
└─ service/
   ├─ package.json
   ├─ server.js
   ├─ scheduler.js
   ├─ classify.js
   ├─ store.js
   ├─ digest.js
   ├─ routes/
   │  └─ ingest.js
   ├─ dashboard/
   │  ├─ index.html
   │  └─ app.js
   ├─ profile.txt            # I edit this — drives relevance
   ├─ config.json
   ├─ .env                   # secrets, git-ignored
   └─ .gitignore
```

---

## 11. Setup / run (target experience)

1. **Install Ollama** (Windows) and pull the model: `ollama pull llama3.1:8b`.
2. **Service:** `cd service && npm install`, fill `profile.txt`, `config.json`,
   `.env`, then `npm start` → service + dashboard at `http://localhost:8787`.
3. **Extension:** load `/extension` unpacked in Chrome/Edge
   (`chrome://extensions` → Developer mode → Load unpacked).
4. Open LinkedIn, log in. The extension scrapes; the background tab keeps the
   feed scrolling. Relevant posts appear on the dashboard; digests arrive on
   schedule.

---

## 12. Build phases

1. **Phase 1 — Service skeleton + DB.** Express, SQLite schema, `/ingest`
   storing raw posts, `/api/posts` + `/api/stats`. Verify with fake POSTs.
2. **Phase 2 — Extension scraper.** Manifest, content script + selectors,
   auto-scroll, background POST. Verify real posts land in the DB.
3. **Phase 3 — Classification.** Wire Ollama, `profile.txt`, scoring, store
   results. Tune the prompt.
4. **Phase 4 — Dashboard.** Posts table + analytics widgets.
5. **Phase 5 — Email digest + scheduler.** Nodemailer, cron, mark-emailed.
6. **Phase 6 — Polish.** Retention/cleanup job, popup status, error handling,
   README, selector-fix guide.

---

## 13. Open questions / things to confirm before building

- **Ollama model** — default `llama3.1:8b`? Or a smaller/larger one based on
  this machine's RAM/GPU?
- **Digest interval default** — twice daily (8am/6pm) okay?
- **Relevance threshold** — start at 60%?
- **Email provider** — Gmail App Password, or another SMTP?
- **Browser** — Chrome or Edge (affects only the load-unpacked instructions)?
- **"Always running"** — confirm the accepted trade-off: scraping happens while
  a browser is open, with a background tab auto-scrolling. A fully 24/7 headless
  approach is possible later but carries higher ban risk + stores credentials.
```

