"use strict";

const http = require("http");
const app = require("./app");
const { ensureInit } = require("./db");
const { start: startSimulator, stop: stopSimulator } = require("./simulator/simulator");

const PORT = parseInt(process.env.PORT || "3000", 10);

async function startLocalServer() {
  await ensureInit();
  const server = http.createServer(app);

  server.listen(PORT, () => {
    console.log(`Krikbuzz Live API listening on http://localhost:${PORT}`);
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

  return server;
}

if (require.main === module) {
  startLocalServer().catch((err) => {
    console.error("[startup error]", err);
    process.exit(1);
  });
}

module.exports = app;
