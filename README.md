# Krikbuzz Live

Real-time cricket match centre where fans follow a live scoreboard, ball-by-ball commentary, predictions, AI-moderated fan chat, **Ask the Match** Q&A, and a live leaderboard — deployed on **Vercel** with **Neon PostgreSQL**.

**Demo Match ID:** `demo` (always live, advancing automatically across 1st & 2nd innings).

---

## Features

- **Live Scoreboard** — live score, wickets, overs, **CRR**, **RRR** (during chase), **Projected Score**, target bar, **Last 6 deliveries** strip, striker/non-striker, bowler, and animated **FOUR! / SIX! / WICKET!** flash banners
- **Match Center Stats** — live tracking of 4s, 6s, dot balls, extras (WD/NB), wickets, and chase summary
- **Ball-by-Ball Feed** — color-coded deliveries and commentary updated via live 3-second polling
- **Predictions & Auto-Settlement** — predict Match Winner (`+10 pts`), Team Total Runs (`+10` exact / `+5` within 15 runs), or Top Scorer; automatic settlement at match completion
- **Live Fan Chat** — persistent messaging with LLM-assisted moderation
- **Ask the Match (AI Q&A)** — live context-aware cricket Q&A with one-tap suggested questions
- **Leaderboard** — top 50 fans ranked by prediction points with gold/silver/bronze badges
- **Auth & Logout** — JWT-based registration, login, auto-login, live sync indicator, and clean logout

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Hosting / Serverless | **Vercel** (`index.js` + `vercel.json` + `public/`) |
| Database | **Neon PostgreSQL** (`@neondatabase/serverless`) |
| Backend API | Node.js (≥18) + Express REST API |
| Live Updates | Vercel-compatible HTTP polling (3s interval) |
| Frontend | Mobile-first HTML5, CSS3, Vanilla JS (zero build step) |
| Auth | JWT (`jsonwebtoken`) + `bcryptjs` |
| AI / LLM | OpenRouter (with deterministic mock fallback when unavailable) |

---

## Project Structure

```text
krikbuzz-live/
├── index.js                     # Root Express entry point for Vercel
├── vercel.json                  # Vercel routing & @vercel/node build config
├── backend/
│   ├── app.js                   # Express app, middleware & Neon DB init
│   ├── index.js                 # Local HTTP server + background simulator
│   ├── db.js                    # Neon PostgreSQL connection & schema
│   ├── llm/client.js            # Commentary, Q&A & chat moderation
│   ├── routes/
│   │   ├── auth.js              # Register, login, profile (/me)
│   │   ├── matches.js           # Matches & ball-by-ball feed
│   │   ├── predictions.js       # Submit & list predictions
│   │   ├── chat.js              # Persistent moderated chat
│   │   ├── ask.js               # Ask the Match AI Q&A
│   │   └── leaderboard.js       # Top fan rankings
│   ├── simulator/simulator.js   # On-demand (Vercel) & interval (local) simulator
│   └── ws/hub.js                # Serverless-safe realtime stub
├── public/                      # Static frontend served by Vercel CDN
│   ├── index.html
│   ├── css/style.css
│   └── js/app.js
├── frontend/                    # Original frontend source copy
├── ARCHITECTURE.md              # System diagram, data model & trade-offs
├── .env.example                 # Environment variable template
└── package.json
```

---

## API Endpoints

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/health` | No | Service & Neon database health check |
| `POST` | `/api/auth/register` | No | Create fan account |
| `POST` | `/api/auth/login` | No | Login & receive JWT |
| `GET` | `/api/auth/me` | Yes | Current user profile |
| `GET` | `/api/matches` | No | List matches |
| `GET` | `/api/matches/:id` | No | Match details + latest balls (advances `demo`) |
| `GET` | `/api/matches/:id/balls` | No | Ball-by-ball feed (`limit`, `before`) |
| `POST` | `/api/matches` | Yes | Create a match |
| `POST` | `/api/predictions` | Yes | Submit a prediction |
| `GET` | `/api/predictions` | No | List predictions (`match_id`, `user_id`) |
| `POST` | `/api/chat` | Yes | Send moderated chat message |
| `GET` | `/api/chat` | No | Fetch chat history (`match_id`) |
| `POST` | `/api/ask` | Yes | Ask the Match AI Q&A |
| `GET` | `/api/leaderboard` | No | Top 50 fans by points |

---

## Environment Variables

Configure these in `.env` locally and in **Vercel → Settings → Environment Variables**:

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | Yes | Neon PostgreSQL connection string |
| `JWT_SECRET` | Yes | Secret used to sign JWT tokens |
| `OPENROUTER_API_KEY` | No | OpenRouter key for AI commentary/Q&A/moderation (mock fallback if omitted) |
| `OPENROUTER_MODEL` | No | Model slug (e.g. `openrouter/free`) |
| `LLM_PROVIDER` | No | `openrouter` or `mock` |
| `DEMO_MATCH_ID` | No | Defaults to `demo` |
| `BALL_INTERVAL_MS` | No | Simulator interval in ms (defaults to `3000`) |

---

## Local Setup

```powershell
npm install
copy .env.example .env
# Add DATABASE_URL (Neon PostgreSQL) and JWT_SECRET to .env
npm start
# Open http://localhost:3000
```

**Test accounts:** Register any username/password (for example `fan1` / `pass123`).

---

## Deploy on Vercel

1. Connect this GitHub repository to **Vercel**.
2. Leave **Root Directory**, **Build Command**, and **Output Directory** empty.
3. Add `DATABASE_URL`, `JWT_SECRET`, and (optionally) `OPENROUTER_API_KEY` in **Environment Variables**.
4. Push to `main` (or run `npx vercel --prod`).
5. Verify `/health` returns `{"status":"ok","service":"krikbuzz-live","database":"neon-postgresql","demo_match":"demo"}`.

---

## AI Usage Log

- **Used for:** Ball-by-ball commentary generation, **Ask the Match** Q&A, and fan chat moderation.
- **Provider:** OpenRouter (configurable via `LLM_PROVIDER` and `OPENROUTER_MODEL`); falls back automatically to deterministic templates if no key is set or the model is unavailable.
- **Privacy:** No passwords or tokens are sent or logged — prompts contain only match context and the user's message/question.
