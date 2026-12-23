"use strict";

require("dotenv").config();

const express = require("express");
const cors = require("cors");
const path = require("path");

const { ensureInit } = require("./db");
const { DEMO_MATCH_ID } = require("./simulator/simulator");

const authRoutes = require("./routes/auth");
const matchesRoutes = require("./routes/matches");
const predictionsRoutes = require("./routes/predictions");
const chatRoutes = require("./routes/chat");
const askRoutes = require("./routes/ask");
const leaderboardRoutes = require("./routes/leaderboard");

const app = express();
const CORS_ORIGIN = process.env.CORS_ORIGIN || "*";

app.use(cors({ origin: CORS_ORIGIN, credentials: true }));
app.use(express.json());

// Ensure Neon PostgreSQL schema & demo match exist before handling API requests
app.use("/api", async (req, res, next) => {
  try {
    await ensureInit();
    next();
  } catch (err) {
    console.error("[db init error]", err);
    res.status(500).json({ error: "Database initialization failed" });
  }
});

// Health
app.get("/health", async (req, res) => {
  try {
    await ensureInit();
    res.json({
      status: "ok",
      service: "krikbuzz-live",
      database: "neon-postgresql",
      demo_match: DEMO_MATCH_ID,
    });
  } catch (err) {
    res.status(500).json({ status: "error", error: err.message });
  }
});

// API routes
app.use("/api/auth", authRoutes.router);
app.use("/api/matches", matchesRoutes);
app.use("/api/predictions", predictionsRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/ask", askRoutes);
app.use("/api/leaderboard", leaderboardRoutes);

// Serve static client for local development
const fs = require("fs");
const publicDir = path.join(__dirname, "..", "public");
const clientDir = fs.existsSync(publicDir) ? publicDir : path.join(__dirname, "..", "frontend");
app.use(express.static(clientDir));

app.get("*", (req, res) => {
  res.sendFile(path.join(clientDir, "index.html"));
});

module.exports = app;
