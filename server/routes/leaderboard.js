"use strict";

const express = require("express");
const { db } = require("../db");

const router = express.Router();

router.get("/", (req, res) => {
  const rows = db
    .prepare(
      `SELECT u.id, u.username, COALESCE(lp.points, 0) AS points
       FROM users u
       LEFT JOIN leaderboard_points lp ON lp.user_id = u.id
       ORDER BY points DESC, u.username ASC
       LIMIT 50`
    )
    .all();
  return res.json({ leaderboard: rows });
});

module.exports = router;
