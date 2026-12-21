"use strict";

const express = require("express");
const { db } = require("../db");
const { authenticateToken } = require("./auth");

const router = express.Router();

// Submit a prediction
router.post("/", authenticateToken, (req, res) => {
  const { match_id, type, value } = req.body || {};
  if (!match_id || !type || value === undefined || value === null) {
    return res.status(400).json({ error: "match_id, type and value are required" });
  }
  const match = db.prepare("SELECT id FROM matches WHERE id = ?").get(match_id);
  if (!match) return res.status(404).json({ error: "Match not found" });
  const info = db
    .prepare(
      "INSERT INTO predictions (match_id, user_id, type, value) VALUES (?, ?, ?, ?)"
    )
    .run(match_id, req.user.userId, type, String(value));
  db.prepare(
    "INSERT INTO leaderboard_points (user_id, points) VALUES (?, 0) ON CONFLICT(user_id) DO NOTHING"
  ).run(req.user.userId);
  return res.status(201).json({
    prediction: {
      id: info.lastInsertRowid,
      match_id,
      user_id: req.user.userId,
      type,
      value: String(value),
      settled: 0,
      points: 0,
    },
  });
});

// Get predictions for a match (optionally for current user)
router.get("/", (req, res) => {
  const { match_id, user_id } = req.query;
  let sql = "SELECT * FROM predictions";
  const params = [];
  const clauses = [];
  if (match_id) {
    clauses.push("match_id = ?");
    params.push(match_id);
  }
  if (user_id) {
    clauses.push("user_id = ?");
    params.push(user_id);
  }
  if (clauses.length) sql += " WHERE " + clauses.join(" AND ");
  sql += " ORDER BY created_at DESC";
  const predictions = db.prepare(sql).all(params);
  return res.json({ predictions });
});

module.exports = router;
