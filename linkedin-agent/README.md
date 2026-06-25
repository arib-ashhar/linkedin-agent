# LinkedIn Hiring Agent

Continuously watch your LinkedIn home feed, find **hiring posts**, judge how
**relevant** each one is to *your* experience using a **local LLM** (Ollama —
nothing leaves your machine), store them in a local database, show them on a
**dashboard**, and **email you a digest** on a schedule you choose.

Your LinkedIn password is **never stored**. The scraper is a browser extension
that rides your *already-logged-in* session, which is the lowest-risk way to
read the feed.

---

## How it works

```
┌──────────────────────────────────┐         ┌─────────────────────────────────────┐
│  Browser extension (Chrome/Edge)  │  POST   │  Local service (Node.js)            │
│  • scrapes feed posts as you      │ ──────► │  • dedupe + SQLite store            │
│    browse, auto-scrolls in bg     │ /ingest │  • classify w/ local LLM (Ollama)   │ ──► localhost:11434
│  • rides your real session        │         │  • dashboard + analytics            │ ──► localhost:8787
└──────────────────────────────────┘         │  • scheduled email digest           │ ──► your inbox
                                              └─────────────────────────────────────┘
```

- **Extension** → reads the feed, sends posts to the service.
- **Service** → dedupes, asks the local LLM "is this hiring + how relevant to me?",
  stores results, serves the dashboard, emails digests on a cron schedule.

See [`plan.md`](./plan.md) for the full design.

---

## Prerequisites (all platforms)

| Tool | Why | Check |
|------|-----|-------|
| **Node.js ≥ 18** | runs the service | `node -v` |
| **Ollama** | local LLM for classification | `ollama --version` |
| **Chrome or Edge** | runs the scraper extension | — |
| A **build toolchain** | `better-sqlite3` compiles a native module | see per-OS notes below |

> `better-sqlite3` ships prebuilt binaries for most Node versions, so usually
> **no compiler is needed**. The notes below are only if `npm install` tries to
> compile and fails.

---

## 1. Install Ollama and pull a model

### Windows
1. Download the installer from <https://ollama.com/download> and run it.
2. Ollama runs as a background service at `http://localhost:11434`.

### macOS
```bash
brew install ollama        # or download the .dmg from ollama.com
ollama serve &             # if not already running as an app
```

### Linux
```bash
curl -fsSL https://ollama.com/install.sh | sh
# starts a systemd service; otherwise run: ollama serve &
```

### Pull a model (all platforms)
```bash
ollama pull llama3.1:8b
```
- Good default if you have ~8 GB RAM/VRAM free.
- Lighter machine? Try `llama3.2:3b` (faster, less accurate).
- Beefier machine? Try `llama3.1:70b` or `qwen2.5:14b`.
- Whatever you pick, set the same name in `service/config.json` → `ollama.model`.

Verify it works:
```bash
ollama run llama3.1:8b "Say hi in 3 words"
```

---

## 2. Set up the service

```bash
cd service
npm install
```

**If `npm install` fails compiling `better-sqlite3`:**
- **Windows:** `npm install --global windows-build-tools` *(older Node)*, or install
  "Desktop development with C++" via the Visual Studio Build Tools. Usually not needed.
- **macOS:** `xcode-select --install`
- **Linux (Debian/Ubuntu):** `sudo apt-get install -y build-essential python3`

### Configure

1. **Your profile** — edit `service/profile.txt`. This free-text file is the
   "relevance brain": describe your role, stack, seniority, domain, and
   remote/location preferences. The LLM reads it verbatim.

2. **Behavior** — edit `service/config.json`:
   ```jsonc
   {
     "port": 8787,
     "digestIntervalCron": "0 8,18 * * *",  // 8am & 6pm daily — any cron expr
     "relevanceThreshold": 60,               // only email posts >= this %
     "retentionDays": 7,                     // keep posts this long
     "ollama": { "baseUrl": "http://localhost:11434", "model": "llama3.1:8b" }
   }
   ```
   Cron help: `"0 * * * *"` = hourly, `"0 9 * * *"` = 9am daily,
   `"*/30 * * * *"` = every 30 min. (<https://crontab.guru> is handy.)

3. **Secrets** — copy the example env file and fill it in:
   ```bash
   cp .env.example .env       # Windows (cmd): copy .env.example .env
   ```
   - **Gmail:** turn on 2-Step Verification, then create an **App Password** at
     <https://myaccount.google.com/apppasswords> and use that 16-char value as
     `SMTP_PASS` (not your normal password).
   - **Other providers:** set `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` accordingly
     (e.g. Outlook: `smtp.office365.com`, port `587`, secure `false`).
   - Set `INGEST_TOKEN` to any random string — you'll paste the same value into
     the extension settings.

### Run it
```bash
npm start
```
You should see the service banner and `Dashboard: http://localhost:8787`.
Open that URL — the dashboard loads (empty until the extension feeds it posts).

**Quick checks (optional):**
```bash
npm run test-classify   # sends a sample hiring post through Ollama
npm run test-email      # sends a digest right now (needs SMTP configured)
```

---

## 3. Install the browser extension

Works in **Chrome** and **Edge** (Chromium). Steps are identical; just use the
matching URL.

1. Go to `chrome://extensions` (or `edge://extensions`).
2. Toggle **Developer mode** (top-right).
3. Click **Load unpacked** and select the **`extension/`** folder of this repo.
4. The "LinkedIn Hiring Agent" icon appears in your toolbar. Pin it.
5. Click the icon → **Settings** and set:
   - **Local service URL**: `http://localhost:8787` (default)
   - **Ingest token**: the same `INGEST_TOKEN` you put in `service/.env`
   - Save.

---

## 4. Use it

1. Make sure the **service is running** (`npm start`) and **Ollama is up**.
2. Open <https://www.linkedin.com/feed/> and log in normally.
3. Click the extension icon — the **Scraping** toggle should be on and the
   service status should read **online**.
4. Leave the tab open. The extension auto-scrolls the feed, scrapes posts, and
   sends them to the service, which classifies them with the local LLM.
5. Watch results on the **dashboard** (`http://localhost:8787`):
   - relevant hiring posts with **% relevance**, company, role, links;
   - analytics: scraped today / 7d / total, relevance histogram, posts-per-day,
     top companies & roles, last scrape / last digest.
6. Digests email automatically on your `digestIntervalCron`. Or hit
   **"Send digest now"** on the dashboard.

> **"Always running" note:** scraping happens while a LinkedIn tab is open in
> your browser. Keep a pinned tab open (the extension keeps it scrolling). This
> is the trade-off for not storing your password / not running a detectable bot.

---

## Keeping it running in the background

- **Simplest:** keep a pinned LinkedIn tab open in your normal browser.
- **Service as a background process:** use a process manager so the Node service
  survives reboots:
  ```bash
  npm install -g pm2
  pm2 start server.js --name linkedin-agent
  pm2 save && pm2 startup     # follow printed instructions
  ```
  (On Windows, `pm2` works too, or use Task Scheduler to run `npm start`.)

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| Dashboard shows "service unreachable" | Is `npm start` running? Correct port? |
| Popup status = **offline** | Service not running, or wrong URL in extension Settings. |
| Posts seen but **0 stored** | Ingest token mismatch — make extension token == `.env` `INGEST_TOKEN`. |
| Everything `pending`, nothing classified | Ollama not running, or model name in `config.json` not pulled. Run `ollama list`. |
| Classifications all `error` | Check the service console; usually Ollama timeout — try a smaller model or raise `ollama.timeoutMs`. |
| No emails | Run `npm run test-email`; check SMTP creds. Gmail needs an **App Password**. |
| Scraper stopped finding posts | LinkedIn changed its markup — update selectors in `extension/scrape-selectors.js` (everything is in that one file). |
| `better-sqlite3` install error | See the build-toolchain notes in step 2. |

---

## Project layout

```
linkedin-agent/
├─ plan.md                  # full design doc
├─ README.md                # this file
├─ extension/               # Chrome/Edge MV3 extension (the scraper)
│  ├─ manifest.json
│  ├─ scrape-selectors.js   # ← all DOM selectors live here (fix breakage here)
│  ├─ autoscroll.js
│  ├─ content.js
│  ├─ background.js
│  ├─ popup.html / popup.js
│  └─ options.html / options.js
└─ service/                 # Node companion service
   ├─ server.js             # HTTP API + static dashboard + starts worker/scheduler
   ├─ config.js / config.json
   ├─ store.js              # SQLite layer
   ├─ classify.js           # Ollama prompt + call
   ├─ worker.js             # drains pending posts through the LLM
   ├─ digest.js             # builds + sends email digests
   ├─ scheduler.js          # cron: digest + retention cleanup
   ├─ profile.txt           # ← your profile (edit me)
   ├─ .env.example          # copy to .env and fill in
   └─ dashboard/            # index.html + app.js
```

---

## Privacy & terms

- All scraping, storage, and classification happen **locally**. The only data
  that leaves your machine is the digest email you send to yourself.
- Automating LinkedIn may conflict with their Terms of Service. This rides your
  own session and scrolls gently to minimize risk, but use it at your own
  discretion and don't share scraped data.
