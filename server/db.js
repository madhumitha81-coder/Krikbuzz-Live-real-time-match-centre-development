"use strict";

const initSqlJs = require("sql.js");
const path = require("path");
const fs = require("fs");

const DB_PATH = process.env.DB_PATH || path.join(__dirname, "data", "krikbuzz.db");
const fsDir = path.dirname(DB_PATH);

const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS matches (
    id TEXT PRIMARY KEY,
    team_a TEXT NOT NULL,
    team_b TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'upcoming',
    current_innings INTEGER NOT NULL DEFAULT 1,
    score_a INTEGER NOT NULL DEFAULT 0,
    wickets_a INTEGER NOT NULL DEFAULT 0,
    overs_a REAL NOT NULL DEFAULT 0,
    score_b INTEGER NOT NULL DEFAULT 0,
    wickets_b INTEGER NOT NULL DEFAULT 0,
    overs_b REAL NOT NULL DEFAULT 0,
    target INTEGER,
    striker TEXT,
    non_striker TEXT,
    current_batsman TEXT,
    current_bowler TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS balls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id TEXT NOT NULL,
    over INTEGER NOT NULL,
    ball INTEGER NOT NULL,
    runs INTEGER NOT NULL DEFAULT 0,
    wicket INTEGER NOT NULL DEFAULT 0,
    wide INTEGER NOT NULL DEFAULT 0,
    no_ball INTEGER NOT NULL DEFAULT 0,
    commentary TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_balls_match ON balls(match_id, created_at);

  CREATE TABLE IF NOT EXISTS predictions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id TEXT NOT NULL,
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    value TEXT NOT NULL,
    settled INTEGER NOT NULL DEFAULT 0,
    points INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS chat_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id TEXT NOT NULL,
    user_id INTEGER NOT NULL,
    username TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    moderated INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_chat_match ON chat_messages(match_id, created_at);

  CREATE TABLE IF NOT EXISTS ai_questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id TEXT NOT NULL,
    user_id INTEGER NOT NULL,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS leaderboard_points (
    user_id INTEGER PRIMARY KEY,
    points INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`;

let sqlDb = null;
let saveTimer = null;

function save() {
  if (!sqlDb) return;
  const data = sqlDb.export();
  fs.writeFileSync(DB_PATH, Buffer.from(data));
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    save();
  }, 50);
}

function normParams(...args) {
  if (args.length === 0) return undefined;
  if (args.length === 1 && Array.isArray(args[0])) return args[0];
  return args;
}

function createStatement(sql) {
  return {
    get(...args) {
      const params = normParams(...args);
      const stmt = sqlDb.prepare(sql);
      if (params !== undefined) stmt.bind(params);
      const rows = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      stmt.free();
      return rows.length ? rows[0] : undefined;
    },
    all(...args) {
      const params = normParams(...args);
      const stmt = sqlDb.prepare(sql);
      if (params !== undefined) stmt.bind(params);
      const rows = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      stmt.free();
      return rows;
    },
    run(...args) {
      const params = normParams(...args);
      const stmt = sqlDb.prepare(sql);
      if (params !== undefined) stmt.bind(params);
      stmt.run();
      stmt.free();
      const idRows = sqlDb.exec("SELECT last_insert_rowid() as id");
      const id = idRows && idRows[0] ? idRows[0].values[0][0] : 0;
      scheduleSave();
      return { lastInsertRowid: Number(id) };
    },
  };
}

const db = {
  prepare(sql) {
    return createStatement(sql);
  },
  exec(sql) {
    const stmt = null; // noop
    const result = sqlDb.exec(sql);
    scheduleSave();
    return result;
  },
  pragma(p) {
    sqlDb.exec("PRAGMA " + p + ";");
  },
  save,
};

async function init() {
  const SQL = await initSqlJs();
  if (!fs.existsSync(fsDir)) fs.mkdirSync(fsDir, { recursive: true });
  if (fs.existsSync(DB_PATH)) {
    const buf = fs.readFileSync(DB_PATH);
    sqlDb = new SQL.Database(buf);
  } else {
    sqlDb = new SQL.Database();
  }
  sqlDb.exec("PRAGMA foreign_keys = ON;");
  sqlDb.exec(SCHEMA_SQL);
  save();

  // Seed demo match if missing
  const existing = db
    .prepare("SELECT id FROM matches WHERE id = ?")
    .get(process.env.DEMO_MATCH_ID || "demo");
  if (!existing) {
    db.prepare(
      "INSERT INTO matches (id, team_a, team_b, status, current_innings, striker, non_striker, current_batsman, current_bowler) VALUES (?, ?, ?, 'live', 1, ?, ?, ?, ?)"
    ).run(["demo", "India", "Australia", "V. Kohli", "R. Sharma", "V. Kohli", "J. Bumrah"]);
  }
}

module.exports = { db, init, save, DB_PATH };
