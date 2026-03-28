# 🤖 PatchPilot — Self-Healing CI/CD Pipeline Bot

PatchPilot is an AI-powered bot that automatically detects GitHub Actions failures, diagnoses the root cause using Google Gemini 2.5 Flash, validates the fix in an isolated Docker sandbox, and opens a Pull Request — fully autonomous, zero human intervention required.

---

## 🚀 How It Works

```
GitHub Actions fails
       ↓
Webhook triggers PatchPilot
       ↓
Fetches error logs from GitHub
       ↓
Gemini AI analyzes logs + code → generates fix
       ↓
Docker sandbox clones repo, applies fix, runs tests
       ↓
Tests pass? → Pull Request opened automatically ✅
Tests fail? → Marked as sandbox_fail, no PR ❌
```

---

## ✨ Features

- **Secure Webhook Listener** — HMAC-SHA256 signature verification on all incoming GitHub events
- **AI-Powered Diagnosis** — Gemini 2.5 Flash analyzes error logs and changed files, returns targeted fixes with confidence rating (high / medium / low)
- **Docker Sandbox Validation** — clones the repo, applies the AI fix, runs the full test suite in an isolated container (`--network none`) before any PR is created
- **Automatic PR Creation** — creates a new branch, commits the fix, and opens a PR with a detailed description; low-confidence fixes open as Draft PRs
- **Duplicate PR Prevention** — checks for existing open PRs before creating a new one
- **Multi-language Support** — sandbox supports Node.js, Python, Go, Java (Maven), and Ruby projects
- **Real-time Dashboard** — live fix attempt table with status, confidence, author, PR link, and per-row log viewer
- **Metrics & Analytics** — success rate, average fix time, token usage, estimated API cost, error type breakdown, 14-day trend chart, per-repo stats
- **Dual Database** — MongoDB Atlas as primary store; SQLite fallback when MongoDB is unavailable
- **Bot Loop Prevention** — skips events triggered by `github-actions[bot]` to avoid infinite fix loops

---

## 🛠️ Tech Stack

| Layer | Technology |
|-------|-----------|
| Backend | Node.js, Express.js |
| AI | Google Gemini 2.5 Flash (`@google/generative-ai`) |
| Database | MongoDB Atlas, Mongoose, SQLite (`better-sqlite3`) |
| DevOps | Docker, Railway |
| Integrations | GitHub REST API, GitHub Webhooks, Axios, adm-zip |
| Frontend | Server-rendered HTML, CSS, Vanilla JS |

---

## 📁 Project Structure

```
autofix-bot/
├── server.js              # Entry point, webhook listener, Express setup
├── handlers/
│   └── workflowHandler.js # Orchestrates the full fix pipeline
├── ai/
│   └── analyzer.js        # Gemini AI integration, prompt building, fix parsing
├── github/
│   └── prCreator.js       # Branch creation, file commits, PR opening
├── sandbox/
│   └── validator.js       # Docker sandbox, repo clone, test runner
├── utils/
│   └── githubClient.js    # GitHub API client, log fetching, file fetching
├── db/
│   ├── mongo.js           # MongoDB connection
│   ├── operations.js      # MongoDB CRUD + aggregation queries
│   └── database.js        # Bridge layer for dashboard compatibility
├── metrics/
│   ├── metrics.js         # SQLite metrics store
│   └── metricsPage.js     # Metrics dashboard route (server-rendered HTML)
├── dashboard/
│   └── dashboard.js       # Main dashboard route (server-rendered HTML)
├── Dockerfile
├── railway.toml
└── package.json
```

---

## ⚙️ Setup & Installation

### Prerequisites

- Node.js 20+
- Docker (for sandbox validation)
- MongoDB Atlas URI (optional — falls back to mock data)
- Google Gemini API key
- GitHub Personal Access Token

### 1. Clone the repository

```bash
git clone https://github.com/Aayushman120205/autofix-bot.git
cd autofix-bot
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

```bash
cp env.example .env
```

Edit `.env`:

```env
PORT=3000
GITHUB_WEBHOOK_SECRET=your_webhook_secret
GITHUB_TOKEN=your_github_pat
GEMINI_API_KEY=your_gemini_api_key
MONGODB_URI=mongodb+srv://user:pass@cluster.mongodb.net/
MONGODB_DB=autofix
```

### 4. Run locally

```bash
npm run dev
```

The server starts on `http://localhost:3000`

| Endpoint | Description |
|----------|-------------|
| `/` | Redirects to dashboard |
| `/dashboard` | Live fix attempts dashboard |
| `/metrics` | Analytics and metrics page |
| `/metrics/api` | Metrics JSON API |
| `/health` | Health check |
| `/webhook` | GitHub webhook receiver |

---

## 🔗 Connect a GitHub Repository

1. Go to your repo → **Settings → Webhooks → Add webhook**
2. Set **Payload URL** to `https://your-deployment-url/webhook`
3. Set **Content type** to `application/json`
4. Set **Secret** to match your `GITHUB_WEBHOOK_SECRET`
5. Select **Send me everything** or choose `Workflow runs`
6. Add this workflow file to your repo at `.github/workflows/autofix-trigger.yml`:

```yaml
name: CI
on: [push]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - run: npm install
      - run: npm test
```

Now push a breaking change — PatchPilot will detect the failure and open a fix PR automatically.

---

## 🐳 Docker Deployment

```bash
docker build -t patchpilot .
docker run -p 3000:3000 --env-file .env patchpilot
```

---

## ☁️ Deploy on Railway

1. Push to GitHub
2. Create a new Railway project → **Deploy from GitHub repo**
3. Add all environment variables in Railway dashboard
4. Railway auto-detects the `Dockerfile` and deploys

---

## 📊 Dashboard Preview

- **Fix Attempts Table** — commit SHA, repo, branch, status, confidence, author, PR link, timestamp
- **Log Viewer** — click any row to see per-phase logs (webhook → ai → sandbox → pr)
- **Sparkline Chart** — last 7 days of fix attempts vs fixes
- **Per-repo Breakdown** — success rate progress bar per repository

---

## 📈 Metrics Preview

- Success rate, average fix time, token usage, estimated API cost
- Fix rate by error type (syntax, type, test failure, lint, missing module)
- AI confidence distribution (high / medium / low)
- 14-day trend chart
- Top failure reasons
- Per-repository breakdown table

---

## 🔒 Security

- All webhook payloads verified via HMAC-SHA256 before processing
- Docker sandbox runs with `--network none` — no internet access during test execution
- Memory limited to 1024MB, CPU limited to 1 core per sandbox run
- Bot-triggered events are skipped to prevent infinite loops

---

## 📄 License

MIT License — feel free to use, modify, and distribute.

---

> Built with ❤️ by [Aayushman](https://github.com/Aayushman120205)
