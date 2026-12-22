"use strict";

// Serverless-compatible realtime stub.
// In Vercel serverless functions, persistent Socket.IO connections are replaced
// by HTTP polling from the frontend. These helpers are kept as safe no-ops so
// route handlers and the simulator can invoke them uniformly.

function initSocket() {
  return null;
}

function broadcastBall() {}
function broadcastChat() {}
function broadcastPrediction() {}
function broadcastLeaderboard() {}

function getIO() {
  return null;
}

module.exports = {
  initSocket,
  broadcastBall,
  broadcastChat,
  broadcastPrediction,
  broadcastLeaderboard,
  getIO,
};
