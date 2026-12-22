"use strict";

const express = require("express");
const db = require("../db");
const { authenticateToken } = require("./auth");
const { maybeAdvanceDemoMatch, DEMO_MATCH_ID } = require("../simulator/simulator");

const router = express.Router();

// List all matches
router.get("/", async (req, res) => {
  try {
    const matches = await db.all("SELECT * FROM matches ORDER BY updated_at DESC");
    return res.json({ matches });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Failed to load matches" });
  }
});

// Get single match with latest balls
router.get("/:id", async (req, res) => {
  try {
    if (req.params.id === DEMO_MATCH_ID) {
      await maybeAdvanceDemoMatch();
    }
    const match = await db.get("SELECT * FROM matches WHERE id = $1", [req.params.id]);
    if (!match) return res.status(404).json({ error: "Match not found" });
    const balls = (
      await db.all(
        "SELECT * FROM balls WHERE match_id = $1 ORDER BY id DESC LIMIT 30",
        [req.params.id]
      )
    ).reverse();
    return res.json({ match, balls });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Failed to load match" });
  }
});

// Ball-by-ball feed for a match
router.get("/:id/balls", async (req, res) => {
  try {
    const { limit = 50, before } = req.query;
    const params = [req.params.id];
    let sql = "SELECT * FROM balls WHERE match_id = $1";
    if (before) {
      params.push(parseInt(before, 10));
      sql += ` AND id < $${params.length}`;
    }
    params.push(parseInt(limit, 10) || 50);
    sql += ` ORDER BY id DESC LIMIT $${params.length}`;
    const balls = (await db.all(sql, params)).reverse();
    return res.json({ balls });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Failed to load balls" });
  }
});

// Create a match (authenticated)
router.post("/", authenticateToken, async (req, res) => {
  const { id, team_a, team_b } = req.body || {};
  if (!id || !team_a || !team_b) {
    return res.status(400).json({ error: "id, team_a and team_b are required" });
  }
  try {
    const match = await db.get(
      `INSERT INTO matches (id, team_a, team_b, status, current_innings, striker, non_striker, current_batsman, current_bowler)
       VALUES ($1, $2, $3, 'upcoming', 1, $4, $5, $6, $7)
       RETURNING *`,
      [id, team_a, team_b, "Batsman A", "Batsman B", "Batsman A", "Bowler A"]
    );
    return res.status(201).json({ match });
  } catch (err) {
    return res.status(409).json({ error: "Match already exists" });
  }
});

module.exports = router;
