"use strict";

const express = require("express");
const { db } = require("../db");
const { authenticateToken } = require("./auth");

const router = express.Router();

// List all matches
router.get("/", (req, res) => {
  const matches = db.prepare("SELECT * FROM matches ORDER BY updated_at DESC").all();
  return res.json({ matches });
});

// Get single match with latest balls
router.get("/:id", (req, res) => {
  const match = db.prepare("SELECT * FROM matches WHERE id = ?").get(req.params.id);
  if (!match) return res.status(404).json({ error: "Match not found" });
  const balls = db
    .prepare("SELECT * FROM balls WHERE match_id = ? ORDER BY id DESC LIMIT 30")
    .all(req.params.id)
    .reverse();
  return res.json({ match, balls });
});

// Ball-by-ball feed for a match
router.get("/:id/balls", (req, res) => {
  const { limit = 50, before } = req.query;
  let sql = "SELECT * FROM balls WHERE match_id = ?";
  const params = [req.params.id];
  if (before) {
    sql += " AND id < ?";
    params.push(before);
  }
  sql += " ORDER BY id DESC LIMIT ?";
  params.push(parseInt(limit, 10) || 50);
  const balls = db.prepare(sql).all(params).reverse();
  return res.json({ balls });
});

// Create a match (authenticated)
router.post("/", authenticateToken, (req, res) => {
  const { id, team_a, team_b } = req.body || {};
  if (!id || !team_a || !team_b) {
    return res.status(400).json({ error: "id, team_a and team_b are required" });
  }
  try {
    db.prepare(
      `INSERT INTO matches (id, team_a, team_b, status, current_innings, striker, non_striker, current_batsman, current_bowler)
       VALUES (?, ?, ?, 'upcoming', 1, ?, ?, ?, ?)`
    ).run(id, team_a, team_b, "Batsman A", "Batsman B", "Batsman A", "Bowler A");
    const match = db.prepare("SELECT * FROM matches WHERE id = ?").get(id);
    return res.status(201).json({ match });
  } catch (err) {
    return res.status(409).json({ error: "Match already exists" });
  }
});

module.exports = router;
