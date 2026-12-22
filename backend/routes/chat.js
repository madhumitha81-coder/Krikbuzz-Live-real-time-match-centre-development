"use strict";

const express = require("express");
const db = require("../db");
const { authenticateToken } = require("./auth");
const { moderateMessage } = require("../llm/client");
const { broadcastChat } = require("../ws/hub");

const router = express.Router();

// Send a chat message
router.post("/", authenticateToken, async (req, res) => {
  try {
    const { match_id, message } = req.body || {};
    if (!match_id || !message || !message.trim()) {
      return res.status(400).json({ error: "match_id and message are required" });
    }
    if (message.length > 500) {
      return res.status(400).json({ error: "Message too long" });
    }
    const match = await db.get("SELECT id FROM matches WHERE id = $1", [match_id]);
    if (!match) return res.status(404).json({ error: "Match not found" });

    const moderation = await moderateMessage(message);
    const moderated = moderation.allowed ? 0 : 1;

    const user = await db.get("SELECT username FROM users WHERE id = $1", [req.user.userId]);
    const username = user ? user.username : "fan";

    const row = await db.get(
      `INSERT INTO chat_messages (match_id, user_id, username, message, moderated)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [match_id, req.user.userId, username, message.trim(), moderated]
    );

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
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Failed to send message" });
  }
});

// Get chat history for a match
router.get("/", async (req, res) => {
  try {
    const { match_id, limit = 100, before } = req.query;
    if (!match_id) return res.status(400).json({ error: "match_id is required" });
    const params = [match_id];
    let sql = "SELECT * FROM chat_messages WHERE match_id = $1 AND moderated = 0";
    if (before) {
      params.push(parseInt(before, 10));
      sql += ` AND id < $${params.length}`;
    }
    params.push(parseInt(limit, 10) || 100);
    sql += ` ORDER BY id DESC LIMIT $${params.length}`;
    const messages = (await db.all(sql, params)).reverse();
    return res.json({ messages });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Failed to load chat" });
  }
});

module.exports = router;
