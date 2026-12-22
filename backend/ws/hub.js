"use strict";

const { db } = require("../db");
const jwt = require("jsonwebtoken");
const { moderateMessage } = require("../llm/client");

const JWT_SECRET = process.env.JWT_SECRET || "change-me";

let io;
const matchRooms = new Map(); // matchId -> Set of socketIds

function initSocket(server) {
  const { Server } = require("socket.io");
  io = new Server(server, {
    cors: {
      origin: process.env.CORS_ORIGIN || "*",
      methods: ["GET", "POST"],
      credentials: true,
    },
    transports: ["websocket", "polling"],
  });

  io.use((socket, next) => {
    const token =
      socket.handshake.auth.token ||
      (socket.handshake.headers.authorization || "").replace(/^Bearer\s/i, "");
    if (!token) {
      return next(new Error("Authentication required"));
    }
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      socket.user = { userId: decoded.userId, id: decoded.userId, username: decoded.username };
      next();
    } catch (err) {
      next(new Error("Invalid token"));
    }
  });

  io.on("connection", (socket) => {
    const user = socket.user;

    socket.on("join_match", (matchId) => {
      if (!matchId) return;
      socket.join(`match:${matchId}`);
      if (!matchRooms.has(matchId)) matchRooms.set(matchId, new Set());
      matchRooms.get(matchId).add(socket.id);
      socket.emit("joined", { matchId, user });
    });

    socket.on("leave_match", (matchId) => {
      if (!matchId) return;
      socket.leave(`match:${matchId}`);
      const set = matchRooms.get(matchId);
      if (set) {
        set.delete(socket.id);
        if (set.size === 0) matchRooms.delete(matchId);
      }
    });

    socket.on("send_chat", async ({ match_id, message }, cb) => {
      if (!match_id || !message || !message.trim()) {
        return cb && cb({ error: "match_id and message required" });
      }
      const { allowed, reason } = await moderateMessage(message);
      const userRow = db
        .prepare("SELECT username FROM users WHERE id = ?")
        .get(user.userId);
      const username = userRow ? userRow.username : "fan";
      const moderated = allowed ? 0 : 1;
      const info = db
        .prepare(
          "INSERT INTO chat_messages (match_id, user_id, username, message, moderated) VALUES (?, ?, ?, ?, ?)"
        )
        .run(match_id, user.userId, username, message.trim(), moderated);
      const row = db.prepare("SELECT * FROM chat_messages WHERE id = ?").get(info.lastInsertRowid);
      const payload = {
        id: row.id,
        match_id: row.match_id,
        user_id: row.user_id,
        username: row.username,
        message: row.message,
        created_at: row.created_at,
        moderated: row.moderated,
      };
      io.to(`match:${match_id}`).emit("chat_message", payload);
      cb && cb({ ok: true, moderated, reason });
    });

    socket.on("disconnect", () => {
      matchRooms.forEach((set, matchId) => {
        if (set.has(socket.id)) {
          set.delete(socket.id);
          if (set.size === 0) matchRooms.delete(matchId);
        }
      });
    });
  });
}

function broadcastBall(matchId, payload) {
  if (!io) return;
  io.to(`match:${matchId}`).emit("ball", payload);
  io.emit("match_update", { matchId, ...payload });
}

function broadcastChat(matchId, payload) {
  if (!io) return;
  io.to(`match:${matchId}`).emit("chat_message", payload);
}

function broadcastPrediction(matchId, payload) {
  if (!io) return;
  io.to(`match:${matchId}`).emit("prediction", payload);
}

function broadcastLeaderboard() {
  if (!io) return;
  io.emit("leaderboard", {});
}

function getIO() {
  return io;
}

module.exports = {
  initSocket,
  broadcastBall,
  broadcastChat,
  broadcastPrediction,
  broadcastLeaderboard,
  getIO,
};
