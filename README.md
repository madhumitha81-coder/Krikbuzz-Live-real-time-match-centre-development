# Krikbuzz Live

Real-time cricket match centre. A mobile-first web app where fans follow a live scoreboard, ball-by-ball feed, predictions, fan chat, and "Ask the match" Q&A — all pushed instantly over WebSockets.

**Demo match id:** `demo` — always live, at least one ball every 3 seconds, looping forever.

## Screens
- **Scoreboard** — live score, wickets, overs, striker/non-striker, bowler, target (chase)
- **Feed** — ball-by-ball commentary, updates push in real time to every connected fan
- **Predictions** — pick winner / top scorer / team total, leaderboard points
- **Chat** — fan chat with LLM moderation
- **Ask** — ask the match anything (score, wickets, batsmen) answered by an LLM
- **Leaderboard** — top fans by prediction points

## Tech stack
- Node.js + Express REST API
- Socket.io WebSocket hub (fan-out every ball to all connected clients)
- sql.js (SQLite) persistent storage: users, matches, balls, predictions, chat, ai_questions, leaderboard_points
- Vanilla JS mobile-first client (no build step)
- LLM (OpenRouter / Gemini / Groq / mock) for commentary, Q&A, moderation

## Required endpoints
- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`
- `GET /api/matches`, `GET /api/matches/:id`, `GET /api/matches/:id/balls`, `POST /api/matches`
- `POST /api/predictions`, `GET /api/predictions`
- `POST /api/chat`, `GET /api/chat`
- `POST /api/ask`
- `GET /api/leaderboard`
- `GET /health`

## Local setup
```bash
npm install
cp .env.example .env
# (optional) set OPENROUTER_API_KEY for real LLM commentary/Q&A; otherwise mock fallback is used
npm start
# open http://localhost:3000
```

Test logins: register any account, e.g. `fan1 / pass123`.

## Demo match
A ball simulator drives match `demo` continuously (≥1 ball / 3s, loops forever). No DB seed required — it creates itself on first start.

## AI usage log
- LLM used for: ball commentary generation, fan Q&A answers, chat moderation
- Provider: OpenRouter (configurable via `LLM_PROVIDER`); falls back to deterministic templates if no API key is set
- No user data is logged; prompts contain only match context + the fan's message

## Deploy
See `.kilo/` or deploy to Render/Railway: `npm start`, PORT from env, SQLite file persists on disk.

### Render (one-click)
1. Push this repo to GitHub (public).
2. Go to Render → "New Web Service" → connect the repo.
3. Render auto-detects `render.yaml` (Node, `npm install` / `npm start`).
4. Add env var `OPENROUTER_API_KEY` (optional; app works with mock LLM without it).
5. The live link stays up — the simulator keeps match `demo` live forever.

### Submit (before Sun 27 Dec)
1. Create a public GitHub repo (created after 21 Dec).
   ```bash
   git remote add origin https://github.com/<your-user>/<your-repo>.git
   git branch -M main
   git push -u origin main
   ```
2. Deploy to Render and verify the live link works in an incognito window.
3. Submit: GitHub repo link + live link + 3-line summary.
4. Repo must have `README.md` (setup, `.env.example`, test logins, feature status, AI usage log) and `ARCHITECTURE.md` (diagram, data model, trade-offs).
5. No secrets in the repo or history (`.env` is gitignored; `JWT_SECRET` is generated on Render).

