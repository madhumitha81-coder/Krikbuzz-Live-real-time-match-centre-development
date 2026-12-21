"use strict";

const { db } = require("../db");
const { broadcastBall, getIO } = require("../ws/hub");
const { generateCommentary } = require("../llm/client");

const DEMO_MATCH_ID = process.env.DEMO_MATCH_ID || "demo";
const BALL_INTERVAL_MS = parseInt(process.env.BALL_INTERVAL_MS || "3000", 10);

const TEAM_A = "India";
const TEAM_B = "Australia";

const INDIA_BATSMEN = [
  "V. Kohli", "R. Sharma", "S. Gill", "S. Iyer", "H. Pandya",
  "R. Jadeja", "D. Karthik", "A. Patel", "K. Jadhav", "B. Kumar", "M. Siraj",
];
const AUS_BOWLERS = [
  "J. Hazlewood", "M. Starc", "A. Zampa", "N. Lyon", "C. Green",
];

let timer = null;
let running = false;

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

// Outcome: runs, wicket, wide, no_ball
function outcome() {
  const r = Math.random();
  if (r < 0.02) return { runs: 0, wide: 1, wicket: 0, noBall: 0 };
  if (r < 0.04) return { runs: 1, wide: 0, wicket: 0, noBall: 1 };
  if (r < 0.14) return { runs: 0, wide: 0, wicket: 1, noBall: 0 };
  if (r < 0.49) return { runs: 0, wide: 0, wicket: 0, noBall: 0 };
  if (r < 0.74) return { runs: 1, wide: 0, wicket: 0, noBall: 0 };
  if (r < 0.84) return { runs: 2, wide: 0, wicket: 0, noBall: 0 };
  if (r < 0.86) return { runs: 3, wide: 0, wicket: 0, noBall: 0 };
  if (r < 0.96) return { runs: 4, wide: 0, wicket: 0, noBall: 0 };
  return { runs: 6, wide: 0, wicket: 0, noBall: 0 };
}

// Overs stored as O.B (one decimal, B = ball number 1-6). E.g. 5.3 = 5 overs 3 balls.
function oversOf(oversVal) {
  const o = Math.floor(oversVal);
  const b = Math.round((oversVal - o) * 10);
  return { overs: o, ball: b };
}
function totalBalls(oversVal) {
  const { overs, ball } = oversOf(oversVal);
  return overs * 6 + Math.max(0, ball - 1);
}
function nextOversVal(oversVal, extraBalls = 0) {
  const { overs, ball } = oversOf(oversVal);
  let b = ball + 1 + extraBalls;
  let o = overs;
  while (b > 6) {
    b -= 6;
    o += 1;
  }
  if (b === 0) b = 6;
  return parseFloat(`${o}.${b}`);
}
function oversDisplay(oversVal) {
  const { overs, ball } = oversOf(oversVal);
  return ball === 0 ? `${overs}.0` : `${overs}.${ball}`;
}

function getMatch() {
  return db.prepare("SELECT * FROM matches WHERE id = ?").get(DEMO_MATCH_ID);
}

function setMatch(updates) {
  const keys = Object.keys(updates);
  const set = keys.map((k) => `${k} = ?`).join(", ");
  const values = [...keys.map((k) => updates[k]), DEMO_MATCH_ID];
  db.prepare(`UPDATE matches SET ${set}, updated_at = datetime('now') WHERE id = ?`).run(...values);
}

function insertBall(ball) {
  const info = db
    .prepare(
      `INSERT INTO balls (match_id, over, ball, runs, wicket, wide, no_ball, commentary)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      DEMO_MATCH_ID,
      ball.over,
      ball.ball,
      ball.runs,
      ball.wicket,
      ball.wide,
      ball.noBall,
      ball.commentary
    );
  return db.prepare("SELECT * FROM balls WHERE id = ?").get(info.lastInsertRowid);
}

function rotateStriker(match, oddRuns) {
  if (oddRuns) {
    setMatch({ striker: match.non_striker, non_striker: match.striker });
    return { striker: match.non_striker, non_striker: match.striker };
  }
  return { striker: match.striker, non_striker: match.non_striker };
}

async function deliverBall(match) {
  const { overs, ball } = oversOf(match.overs_a);
  const { runs, wicket, wide, noBall } = outcome();

  const extraBalls = (wide || noBall) ? 1 : 0;
  const effectiveRuns = runs + (wide || noBall ? 1 : 0);

  let commentaryCtx = {
    batsman: match.striker,
    runs: effectiveRuns,
    wicket,
    bowler: match.current_bowler,
  };
  let commentary = await generateCommentary(commentaryCtx).catch(() => {
    const t = [
      `${match.striker} defends it. No run.`,
      `${match.striker} takes a quick single.`,
      `${match.striker} hits it to the boundary!`,
      `WICKET! ${match.striker} is out!`,
    ];
    return t[Math.floor(Math.random() * t.length)];
  });

  let newScore = match.score_a;
  let newWickets = match.wickets_a;
  if (wicket) {
    newWickets += 1;
    commentary = `WICKET! ${match.striker} is out. ${commentary}`;
  }
  newScore += effectiveRuns;

  const isOdd = effectiveRuns % 2 === 1 && !wide && !noBall;
  const strike = rotateStriker(match, isOdd);

  let newOvers = nextOversVal(match.overs_a, extraBalls);
  let newBowler = match.current_bowler;
  let overChanged = false;
  const { overs: nO, ball: nB } = oversOf(newOvers);
  if (!wide && !noBall && nB === 1 && nO > overs) {
    overChanged = true;
    newBowler = pick(AUS_BOWLERS);
    // rotate strike at end of over
    setMatch({ striker: strike.non_striker, non_striker: strike.striker });
  }

  const inningsOver = nO >= 20 && nB === 1;

  setMatch({
    score_a: newScore,
    wickets_a: newWickets,
    overs_a: newOvers,
    current_bowler: newBowler,
    striker: overChanged ? strike.non_striker : strike.striker,
    non_striker: overChanged ? strike.striker : strike.non_striker,
  });

  const ballRow = insertBall({
    over: nO,
    ball: nB,
    runs: effectiveRuns,
    wicket: wicket ? 1 : 0,
    wide: wide ? 1 : 0,
    noBall: noBall ? 1 : 0,
    commentary,
  });

  const payload = {
    match_id: DEMO_MATCH_ID,
    over: nO,
    ball: nB,
    runs: effectiveRuns,
    wicket: wicket ? 1 : 0,
    wide: wide ? 1 : 0,
    no_ball: noBall ? 1 : 0,
    commentary,
    striker: strike.striker,
    non_striker: strike.non_striker,
    bowler: newBowler,
    score: newScore,
    wickets: newWickets,
    overs: oversDisplay(newOvers),
    total_balls: totalBalls(newOvers),
    created_at: ballRow.created_at,
    innings: match.current_innings,
  };
  // refresh striker after potential setMatch calls overwrote in-memory
  const refreshed = getMatch();
  payload.striker = refreshed.striker;
  payload.non_striker = refreshed.non_striker;

  broadcastBall(DEMO_MATCH_ID, payload);

  if (inningsOver) {
    if (match.current_innings === 1) {
      setMatch({
        current_innings: 2,
        target: newScore + 1,
        score_b: 0,
        wickets_b: 0,
        overs_b: 0,
        striker: pick(INDIA_BATSMEN),
        non_striker: pick(INDIA_BATSMEN.filter((b) => b !== pick(INDIA_BATSMEN))),
        current_bowler: pick(AUS_BOWLERS),
      });
      announce("innings_break", {
        message: `${TEAM_A} ${newScore}/${newWickets}. ${TEAM_B} need ${newScore + 1} to win.`,
      });
    } else {
      announce("match_over", { message: "Match complete! A new demo match begins shortly." });
      resetMatch();
    }
  }

  return payload;
}

function announce(type, payload) {
  const io = getIO();
  if (!io) return;
  io.emit(type, { match_id: DEMO_MATCH_ID, ...payload });
}

function resetMatch() {
  const s1 = pick(INDIA_BATSMEN);
  const s2 = pick(INDIA_BATSMEN.filter((b) => b !== s1));
  setMatch({
    current_innings: 1,
    score_a: 0,
    wickets_a: 0,
    overs_a: 0.0,
    score_b: 0,
    wickets_b: 0,
    overs_b: 0.0,
    target: null,
    striker: s1,
    non_striker: s2,
    current_batsman: s1,
    current_bowler: pick(AUS_BOWLERS),
  });
  db.prepare("DELETE FROM balls WHERE match_id = ?").run(DEMO_MATCH_ID);
  announce("match_reset", { message: "New demo match underway!" });
}

async function start() {
  if (running) return;
  running = true;
  let match = getMatch();
  if (!match || match.current_innings > 2 || (match.current_innings === 2 && totalBalls(match.overs_a) >= 120)) {
    resetMatch();
    match = getMatch();
  }

  async function tick() {
    try {
      const m = getMatch();
      await deliverBall(m);
    } catch (err) {
      console.error("[simulator] tick error:", err.message);
    }
    timer = setTimeout(tick, BALL_INTERVAL_MS);
  }

  await tick();
  console.log(`[simulator] started for match ${DEMO_MATCH_ID} (${BALL_INTERVAL_MS}ms/ball)`);
}

function stop() {
  if (timer) clearTimeout(timer);
  timer = null;
  running = false;
  console.log("[simulator] stopped");
}

module.exports = { start, stop, DEMO_MATCH_ID };
