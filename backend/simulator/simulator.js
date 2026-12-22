"use strict";

const db = require("../db");
const { broadcastBall, broadcastLeaderboard } = require("../ws/hub");
const { generateCommentary } = require("../llm/client");

const DEMO_MATCH_ID = process.env.DEMO_MATCH_ID || "demo";
const BALL_INTERVAL_MS = parseInt(process.env.BALL_INTERVAL_MS || "3000", 10);

const TEAM_A = "India";
const TEAM_B = "Australia";

const INDIA_BATSMEN = [
  "V. Kohli", "R. Sharma", "S. Gill", "S. Iyer", "H. Pandya",
  "R. Jadeja", "D. Karthik", "A. Patel", "K. Jadhav", "B. Kumar", "M. Siraj",
];
const INDIA_BOWLERS = [
  "J. Bumrah", "M. Siraj", "B. Kumar", "R. Jadeja", "A. Patel",
];
const AUS_BATSMEN = [
  "D. Warner", "T. Head", "M. Marsh", "S. Smith", "G. Maxwell",
  "M. Stoinis", "A. Carey", "P. Cummins", "M. Starc", "A. Zampa", "J. Hazlewood",
];
const AUS_BOWLERS = [
  "J. Hazlewood", "M. Starc", "A. Zampa", "N. Lyon", "C. Green",
];

let timer = null;
let running = false;
let advancingPromise = null;

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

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

function oversOf(oversVal) {
  const o = Math.floor(Number(oversVal) || 0);
  const b = Math.round(((Number(oversVal) || 0) - o) * 10);
  return { overs: o, ball: b };
}

function totalBalls(oversVal) {
  const { overs, ball } = oversOf(oversVal);
  return overs * 6 + ball;
}

function nextOversVal(oversVal, isLegal = true) {
  const { overs, ball } = oversOf(oversVal);
  if (!isLegal) return oversVal;
  let b = ball + 1;
  let o = overs;
  if (b >= 6) {
    b = 0;
    o += 1;
  }
  return parseFloat(`${o}.${b}`);
}

function oversDisplay(oversVal) {
  const { overs, ball } = oversOf(oversVal);
  return `${overs}.${ball}`;
}

async function getMatch() {
  return db.get("SELECT * FROM matches WHERE id = $1", [DEMO_MATCH_ID]);
}

async function setMatch(updates) {
  const keys = Object.keys(updates);
  const setClause = keys.map((k, idx) => `${k} = $${idx + 1}`).join(", ");
  const values = [...keys.map((k) => updates[k]), DEMO_MATCH_ID];
  await db.query(
    `UPDATE matches SET ${setClause}, updated_at = NOW() WHERE id = $${keys.length + 1}`,
    values
  );
}

async function insertBall(ball) {
  return db.get(
    `INSERT INTO balls (match_id, over, ball, runs, wicket, wide, no_ball, commentary)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [
      DEMO_MATCH_ID,
      ball.over,
      ball.ball,
      ball.runs,
      ball.wicket,
      ball.wide,
      ball.noBall,
      ball.commentary,
    ]
  );
}

function rotateStriker(match, oddRuns) {
  if (oddRuns) {
    return { striker: match.non_striker, non_striker: match.striker };
  }
  return { striker: match.striker, non_striker: match.non_striker };
}

async function settleMatchPredictions(winner, totalRunsA) {
  const pending = await db.all(
    "SELECT * FROM predictions WHERE match_id = $1 AND settled = 0",
    [DEMO_MATCH_ID]
  );
  if (!pending.length) return;

  const winnerNorm = String(winner || "").trim().toLowerCase();
  for (const p of pending) {
    let pts = 0;
    const type = String(p.type || "").toLowerCase();
    const val = String(p.value || "").trim().toLowerCase();
    if (type === "winner" && val && val === winnerNorm) {
      pts = 10;
    } else if (type === "total_runs") {
      const guessed = parseInt(val, 10);
      if (!Number.isNaN(guessed)) {
        const diff = Math.abs(guessed - totalRunsA);
        if (diff === 0) pts = 10;
        else if (diff <= 15) pts = 5;
      }
    }
    await db.query("UPDATE predictions SET settled = 1, points = $1 WHERE id = $2", [pts, p.id]);
    if (pts > 0) {
      await db.query(
        `INSERT INTO leaderboard_points (user_id, points) VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE SET points = leaderboard_points.points + EXCLUDED.points`,
        [p.user_id, pts]
      );
    }
  }
  broadcastLeaderboard();
}

async function resetMatch() {
  const s1 = pick(INDIA_BATSMEN);
  const s2 = pick(INDIA_BATSMEN.filter((b) => b !== s1));
  await setMatch({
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
  await db.query("DELETE FROM balls WHERE match_id = $1", [DEMO_MATCH_ID]);
}

async function deliverBall(match) {
  const isFirst = match.current_innings === 1;
  const curScore = isFirst ? match.score_a : match.score_b;
  const curWickets = isFirst ? match.wickets_a : match.wickets_b;
  const curOvers = isFirst ? match.overs_a : match.overs_b;
  const { overs } = oversOf(curOvers);
  const { runs, wicket, wide, noBall } = outcome();
  const isLegal = !wide && !noBall;
  const effectiveRuns = runs + (wide || noBall ? 1 : 0);

  const commentaryCtx = {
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

  const newScore = curScore + effectiveRuns;
  let newWickets = curWickets;
  if (wicket) {
    newWickets += 1;
    commentary = `WICKET! ${match.striker} is out. ${commentary}`;
  }

  const isOdd = runs % 2 === 1;
  const strike = rotateStriker(match, isOdd);

  const newOvers = nextOversVal(curOvers, isLegal);
  let newBowler = match.current_bowler;
  let overChanged = false;
  const { overs: nO, ball: nB } = oversOf(newOvers);
  if (isLegal && nB === 0 && nO > overs) {
    overChanged = true;
    newBowler = pick(isFirst ? AUS_BOWLERS : INDIA_BOWLERS);
  }

  const targetReached = !isFirst && match.target && newScore >= match.target;
  const inningsOver = nO >= 20 || newWickets >= 10 || targetReached;

  const scoreUpdates = isFirst
    ? { score_a: newScore, wickets_a: newWickets, overs_a: newOvers }
    : { score_b: newScore, wickets_b: newWickets, overs_b: newOvers };

  await setMatch({
    ...scoreUpdates,
    current_bowler: newBowler,
    striker: overChanged ? strike.non_striker : strike.striker,
    non_striker: overChanged ? strike.striker : strike.non_striker,
  });

  const ballRow = await insertBall({
    over: nO,
    ball: nB,
    runs: effectiveRuns,
    wicket: wicket ? 1 : 0,
    wide: wide ? 1 : 0,
    noBall: noBall ? 1 : 0,
    commentary,
  });

  const refreshed = await getMatch();
  const payload = {
    id: ballRow.id,
    match_id: DEMO_MATCH_ID,
    over: nO,
    ball: nB,
    runs: effectiveRuns,
    wicket: wicket ? 1 : 0,
    wide: wide ? 1 : 0,
    no_ball: noBall ? 1 : 0,
    commentary,
    striker: refreshed.striker,
    non_striker: refreshed.non_striker,
    bowler: newBowler,
    score: newScore,
    wickets: newWickets,
    overs: oversDisplay(newOvers),
    total_balls: totalBalls(newOvers),
    created_at: ballRow.created_at,
    innings: match.current_innings,
  };

  broadcastBall(DEMO_MATCH_ID, payload);

  if (inningsOver) {
    if (isFirst) {
      const s1 = pick(AUS_BATSMEN);
      const s2 = pick(AUS_BATSMEN.filter((b) => b !== s1));
      await setMatch({
        current_innings: 2,
        target: newScore + 1,
        score_b: 0,
        wickets_b: 0,
        overs_b: 0,
        striker: s1,
        non_striker: s2,
        current_bowler: pick(INDIA_BOWLERS),
      });
    } else {
      const winner =
        newScore >= (match.target || Infinity)
          ? TEAM_B
          : newScore === match.score_a
          ? "tie"
          : TEAM_A;
      await settleMatchPredictions(winner, match.score_a);
      await resetMatch();
    }
  }

  return payload;
}

/**
 * Serverless-safe on-demand simulator step.
 * Uses an atomic updated_at compare-and-swap in PostgreSQL so concurrent requests
 * do not deliver duplicate balls within BALL_INTERVAL_MS.
 */
async function maybeAdvanceDemoMatch() {
  if (advancingPromise) return advancingPromise;

  advancingPromise = (async () => {
    try {
      const claimed = await db.get(
        `UPDATE matches
         SET updated_at = NOW()
         WHERE id = $1
           AND status = 'live'
           AND updated_at <= NOW() - ($2 * INTERVAL '1 millisecond')
         RETURNING *`,
        [DEMO_MATCH_ID, BALL_INTERVAL_MS]
      );
      if (!claimed) return null;
      return await deliverBall(claimed);
    } catch (err) {
      console.error("[simulator] maybeAdvance error:", err.message);
      return null;
    } finally {
      advancingPromise = null;
    }
  })();

  return advancingPromise;
}

async function start() {
  if (running) return;
  running = true;
  let match = await getMatch();
  if (!match || match.current_innings > 2 || (match.current_innings === 2 && totalBalls(match.overs_b) >= 120)) {
    await resetMatch();
  }

  async function tick() {
    if (!running) return;
    try {
      const m = await getMatch();
      if (m) await deliverBall(m);
    } catch (err) {
      console.error("[simulator] tick error:", err.message);
    }
    if (running) timer = setTimeout(tick, BALL_INTERVAL_MS);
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

module.exports = { start, stop, maybeAdvanceDemoMatch, DEMO_MATCH_ID };
