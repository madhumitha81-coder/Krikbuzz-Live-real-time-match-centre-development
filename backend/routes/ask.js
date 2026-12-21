"use strict";

const express = require("express");
const { db } = require("../db");
const { authenticateToken } = require("./auth");
const { answerQuestion } = require("../llm/client");

const router = express.Router();

router.post("/", authenticateToken, async (req, res) => {
  const { match_id, question } = req.body || {};
  if (!match_id || !question || !question.trim()) {
    return res.status(400).json({ error: "match_id and question are required" });
  }
  const match = db.prepare("SELECT * FROM matches WHERE id = ?").get(match_id);
  if (!match) return res.status(404).json({ error: "Match not found" });

  const latestBall = db
    .prepare("SELECT * FROM balls WHERE match_id = ? ORDER BY id DESC LIMIT 1")
    .get(match_id);

  const ctx = {
    matchId: match.id,
    teamA: match.team_a,
    teamB: match.team_b,
    status: match.status,
    innings: match.current_innings,
    scoreA: match.score_a,
    wicketsA: match.wickets_a,
    oversA: match.overs_a,
    scoreB: match.score_b,
    wicketsB: match.wickets_b,
    oversB: match.overs_b,
    target: match.target,
    striker: match.striker,
    nonStriker: match.non_striker,
    strikerRuns: latestBall ? latestBall.runs : 0,
    strikerBalls: 1,
    lastBall: latestBall ? { runs: latestBall.runs, wicket: latestBall.wicket } : null,
  };

  const answer = await answerQuestion(question, ctx);

  const info = db
    .prepare(
      "INSERT INTO ai_questions (match_id, user_id, question, answer) VALUES (?, ?, ?, ?)"
    )
    .run(match_id, req.user.userId, question.trim(), answer);

  return res.json({
    answer,
    question_id: info.lastInsertRowid,
  });
});

module.exports = router;
