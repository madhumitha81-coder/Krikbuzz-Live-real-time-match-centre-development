"use strict";

const express = require("express");
const db = require("../db");

const router = express.Router();

router.get("/", async (req, res) => {
  try {
    const rows = await db.all(
      `SELECT u.id, u.username, COALESCE(lp.points, 0) AS points
       FROM users u
       LEFT JOIN leaderboard_points lp ON lp.user_id = u.id
       ORDER BY points DESC, u.username ASC
       LIMIT 50`
    );
    return res.json({ leaderboard: rows });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Failed to load leaderboard" });
  }
});

module.exports = router;
