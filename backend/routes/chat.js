"use strict";

const express = require("express");
const { db } = require("../db");
const { authenticateToken } = require("./auth");
const { moderateMessage } = require("../llm/client");
const { broadcastChat } = require("../ws/hub");

const router = express.Router();

// Send a chat message
router.post("/", authenticateToken, async (req, res) => {
  const { match_id, message } = req.body || {};
  if (!match_id || !message || !message.trim()) {
    return res.status(400).json({ error: "match_id and message are required" });
  }
  if (message.length > 500) {
    return res.status(400).json({ error: "Message too long" });
  }
  const match = db.prepare("SELECT id FROM matches WHERE id = ?").get(match_id);
  if (!match) return res.status(404).json({ error: "Match not found" });

  const moderation = await moderateMessage(message);
  const moderated = moderation.allowed ? 0 : 1;

  const user = db
    .prepare("SELECT username FROM users WHERE id = ?")
    .get(req.user.userId);
  const username = user ? user.username : "fan";

  const info = db
    .prepare(
      "INSERT INTO chat_messages (match_id, user_id, username, message, moderated) VALUES (?, ?, ?, ?, ?)"
    )
    .run(match_id, req.user.userId, username, message.trim(), moderated);

  const row = db
    .prepare("SELECT * FROM chat_messages WHERE id = ?")
    .get(info.lastInsertRowid);

  const payload = {
    id: row.id,
    match_id: row.match_id,
    user_id: row.user_id,
    username: row.username,
    message: row.message,
    created_at: row.created_at,
    moderated: row.moderated,
  };
  if (!moderated) {
    broadcastChat(match_id, payload);
  }

  return res.status(201).json({
    message: payload,
    moderated,
    reason: moderation.reason,
  });
});

// Get chat history for a match
router.get("/", (req, res) => {
  const { match_id, limit = 100, before } = req.query;
  if (!match_id) return res.status(400).json({ error: "match_id is required" });
  let sql =
    "SELECT * FROM chat_messages WHERE match_id = ? AND moderated = 0";
  const params = [match_id];
  if (before) {
    sql += " AND id < ?";
    params.push(before);
  }
  sql += " ORDER BY id DESC LIMIT ?";
  params.push(parseInt(limit, 10) || 100);
  const messages = db.prepare(sql).all(params).reverse();
  return res.json({ messages });
});

module.exports = router;
