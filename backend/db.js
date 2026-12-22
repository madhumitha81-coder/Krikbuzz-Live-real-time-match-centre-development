"use strict";

const { neon } = require("@neondatabase/serverless");

let sqlClient = null;
let initPromise = null;

function getClient() {
  if (!sqlClient) {
    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new Error("DATABASE_URL environment variable is required");
    }
    sqlClient = neon(url);
  }
  return sqlClient;
}

async function query(text, params = []) {
  const client = getClient();
  return client.query(text, params);
}

async function get(text, params = []) {
  const rows = await query(text, params);
  return rows.length ? rows[0] : undefined;
}

async function all(text, params = []) {
  return query(text, params);
}

async function run(text, params = []) {
  const rows = await query(text, params);
  return {
    rows,
    lastInsertRowid: rows && rows[0] && rows[0].id !== undefined ? Number(rows[0].id) : 0,
  };
}

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS matches (
    id TEXT PRIMARY KEY,
    team_a TEXT NOT NULL,
    team_b TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'upcoming',
    current_innings INTEGER NOT NULL DEFAULT 1,
    score_a INTEGER NOT NULL DEFAULT 0,
    wickets_a INTEGER NOT NULL DEFAULT 0,
    overs_a DOUBLE PRECISION NOT NULL DEFAULT 0,
    score_b INTEGER NOT NULL DEFAULT 0,
    wickets_b INTEGER NOT NULL DEFAULT 0,
    overs_b DOUBLE PRECISION NOT NULL DEFAULT 0,
    target INTEGER,
    striker TEXT,
    non_striker TEXT,
    current_batsman TEXT,
    current_bowler TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS balls (
    id SERIAL PRIMARY KEY,
    match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    over INTEGER NOT NULL,
    ball INTEGER NOT NULL,
    runs INTEGER NOT NULL DEFAULT 0,
    wicket INTEGER NOT NULL DEFAULT 0,
    wide INTEGER NOT NULL DEFAULT 0,
    no_ball INTEGER NOT NULL DEFAULT 0,
    commentary TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_balls_match ON balls(match_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS predictions (
    id SERIAL PRIMARY KEY,
    match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    value TEXT NOT NULL,
    settled INTEGER NOT NULL DEFAULT 0,
    points INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS chat_messages (
    id SERIAL PRIMARY KEY,
    match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    username TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    moderated INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS idx_chat_match ON chat_messages(match_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS ai_questions (
    id SERIAL PRIMARY KEY,
    match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS leaderboard_points (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    points INTEGER NOT NULL DEFAULT 0
  )`,
];

async function init() {
  for (const stmt of SCHEMA_STATEMENTS) {
    await query(stmt);
  }

  const demoId = process.env.DEMO_MATCH_ID || "demo";
  await query(
    `INSERT INTO matches (id, team_a, team_b, status, current_innings, striker, non_striker, current_batsman, current_bowler)
     VALUES ($1, $2, $3, 'live', 1, $4, $5, $6, $7)
     ON CONFLICT (id) DO NOTHING`,
    [demoId, "India", "Australia", "V. Kohli", "R. Sharma", "V. Kohli", "J. Hazlewood"]
  );
}

function ensureInit() {
  if (!initPromise) {
    initPromise = init().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

module.exports = {
  query,
  get,
  all,
  run,
  init,
  ensureInit,
};
