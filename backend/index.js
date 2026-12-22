"use strict";

require("dotenv").config();

const express = require("express");
const cors = require("cors");
const http = require("http");
const path = require("path");

const { db, init } = require("./db");
const {
  initSocket,
  broadcastBall,
  broadcastChat,
  broadcastPrediction,
  broadcastLeaderboard,
} = require("./ws/hub");
const { start: startSimulator, stop: stopSimulator, DEMO_MATCH_ID } = require("./simulator/simulator");

const authRoutes = require("./routes/auth");
const matchesRoutes = require("./routes/matches");
const predictionsRoutes = require("./routes/predictions");
const chatRoutes = require("./routes/chat");
const askRoutes = require("./routes/ask");
const leaderboardRoutes = require("./routes/leaderboard");

const app = express();
const server = http.createServer(app);

const PORT = parseInt(process.env.PORT || "3000", 10);
const CORS_ORIGIN = process.env.CORS_ORIGIN || "*";

app.use(cors({ origin: CORS_ORIGIN, credentials: true }));
app.use(express.json());

// Health
app.get("/health", (req, res) => {
  res.json({ status: "ok", service: "krikbuzz-live", demo_match: DEMO_MATCH_ID });
});

// API routes
app.use("/api/auth", authRoutes.router);
app.use("/api/matches", matchesRoutes);
app.use("/api/predictions", predictionsRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/ask", askRoutes);
app.use("/api/leaderboard", leaderboardRoutes);

// Serve static client
const clientDir = path.join(__dirname, "..", "frontend");
app.use(express.static(clientDir));

app.get("*", (req, res) => {
  res.sendFile(path.join(clientDir, "index.html"));
});

async function main() {
  await init();
  initSocket(server);

  server.listen(PORT, () => {
    console.log(`Krikbuzz Live API+WS listening on http://localhost:${PORT}`);
    startSimulator();
  });

  const shutdown = () => {
    stopSimulator();
    server.close();
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
  process.on("unhandledRejection", (e) => console.error("[unhandledRejection]", e));
}

main().catch((err) => {
  console.error("[startup error]", err);
  process.exit(1);
});

module.exports = { app, server };
