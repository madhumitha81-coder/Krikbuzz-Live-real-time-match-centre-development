"use strict";

const express = require("express");
const db = require("../db");
const { authenticateToken } = require("./auth");

const router = express.Router();

// Submit a prediction
router.post("/", authenticateToken, async (req, res) => {
  try {
    const { match_id, type, value } = req.body || {};
    if (!match_id || !type || value === undefined || value === null) {
      return res.status(400).json({ error: "match_id, type and value are required" });
    }
    const match = await db.get("SELECT id FROM matches WHERE id = $1", [match_id]);
    if (!match) return res.status(404).json({ error: "Match not found" });

    const created = await db.get(
      `INSERT INTO predictions (match_id, user_id, type, value)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [match_id, req.user.userId, type, String(value)]
    );
    await db.query(
      "INSERT INTO leaderboard_points (user_id, points) VALUES ($1, 0) ON CONFLICT (user_id) DO NOTHING",
      [req.user.userId]
    );
    return res.status(201).json({
      prediction: {
        id: created.id,
        match_id: created.match_id,
        user_id: created.user_id,
        type: created.type,
        value: created.value,
        settled: created.settled,
        points: created.points,
      },
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Failed to save prediction" });
  }
});

// Get predictions for a match (optionally for current user)
router.get("/", async (req, res) => {
  try {
    const { match_id, user_id } = req.query;
    let sql = "SELECT * FROM predictions";
    const params = [];
    const clauses = [];
    if (match_id) {
      params.push(match_id);
      clauses.push(`match_id = $${params.length}`);
    }
    if (user_id) {
      params.push(parseInt(user_id, 10));
      clauses.push(`user_id = $${params.length}`);
    }
    if (clauses.length) sql += " WHERE " + clauses.join(" AND ");
    sql += " ORDER BY created_at DESC";
    const predictions = await db.all(sql, params);
    return res.json({ predictions });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Failed to load predictions" });
  }
});

module.exports = router;
