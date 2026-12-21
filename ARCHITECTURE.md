# ARCHITECTURE.md — Krikbuzz Live

## Overview
Krikbuzz Live is a real-time cricket match centre. Fans open one screen during a match and get sub-second score pushes, ball-by-ball commentary, predictions, chat, and AI Q&A. A built-in ball simulator keeps match `demo` always live (≥1 ball every 3s, looping forever) so the demo never goes stale.

## Diagram (text)

```
Fans (mobile web)
   | HTTPS / WSS
   v
+---------------------+
|  Node + Express     |  REST API: /api/auth, /api/matches, /api/predictions,
|  + Socket.io        |  /api/chat, /api/ask, /api/leaderboard
+---------------------+
   | WebSocket (socket.io)
   v
+---------------------+      +---------------------+
|  WS Hub (rooms)     |      | Ball Simulator      |
|  fans out each ball | ---> | drives match `demo` |
+---------------------+      | (≥1 ball / 3s)      |
                             +---------------------+
   | SQLite (sql.js) persisted to server/data/krikbuzz.db
   v
+---------------------+
|  users              |  id, username, password_hash
|  matches            |  id, teams, status, score, wickets, overs, striker, bowler, target
|  balls              |  match_id, over, ball, runs, wicket, wide, no_ball, commentary
|  predictions        |  match_id, user_id, type, value, settled, points
|  chat_messages      |  match_id, user_id, username, message, moderated
|  ai_questions       |  match_id, user_id, question, answer
|  leaderboard_points |  user_id, points
+---------------------+

LLM provider (OpenRouter / Gemini / Groq / mock) — commentary, Q&A, moderation
```

## Data model
- `users(id, username, password_hash, created_at)` — auth
- `matches(id PK, team_a, team_b, status, current_innings, score_a, wickets_a, overs_a, score_b, wickets_b, overs_b, target, striker, non_striker, current_bowler, updated_at)` — one row per match; demo id fixed `demo`
- `balls(id, match_id, over, ball, runs, wicket, wide, no_ball, commentary, created_at)` — append-only ball log
- `predictions(id, match_id, user_id, type, value, settled, points, created_at)` — fan predictions
- `chat_messages(id, match_id, user_id, username, message, created_at, moderated)` — fan chat
- `ai_questions(id, match_id, user_id, question, answer, created_at)` — Q&A history
- `leaderboard_points(user_id PK, points)` — cumulative points

## How it works
1. **Simulator** (`server/simulator.js`) picks a random ball outcome each tick (3s), updates `matches` + inserts a `ball`, generates LLM commentary (fallback template if no key), then `broadcastBall` pushes a `ball` Socket.io event to the `match:demo` room and a `match_update` to everyone.
2. **WS hub** (`server/ws/hub.js`) authenticates via JWT in the handshake, manages `join_match`/`leave_match` rooms, persists chat via WS `send_chat`, and relays events.
3. **REST API** (`server/routes/*`) handles auth (bcrypt + JWT), match CRUD, predictions, chat (LLM-moderated), ask (LLM Q&A), leaderboard.
4. **Client** (`client/`) is vanilla JS + Socket.io, mobile-first, tabbed panels. Reconnections re-join the match room automatically.

## Trade-offs
- **sql.js (SQLite in-WASM) instead of better-sqlite3**: no native build needed on Windows/Render; persists to a single `.db` file. Saves periodically (debounced 50ms) and on shutdown. Suitable for a single-instance demo; not for multi-node write scaling.
- **Single always-live demo match** rather than real fixture data: guarantees the live link always has action without depending on an external cricket feed.
- **Mock LLM fallback**: works without an API key; set `OPENROUTER_API_KEY` for real commentary/Q&A/moderation.
- **In-memory Socket.io rooms**: fine for one server instance; multi-node would need Redis adapter.

## Required names (kept exactly)
- Demo match id: `demo`
- Endpoints: `/api/auth/register`, `/api/auth/login`, `/api/auth/me`, `/api/matches`, `/api/matches/:id`, `/api/matches/:id/balls`, `/api/predictions`, `/api/chat`, `/api/ask`, `/api/leaderboard`, `/health`
- Socket events: `join_match`, `leave_match`, `send_chat`, `ball`, `match_update`, `chat_message`, `innings_break`, `match_over`, `match_reset`
