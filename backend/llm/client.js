"use strict";

const PROVIDER = process.env.LLM_PROVIDER || "mock";
const API_KEY = process.env.OPENROUTER_API_KEY || "";
const MODEL = process.env.OPENROUTER_MODEL || "meta-llama/llama-3.1-8b-instruct:free";
const BASE_URL = (process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/$/, "");

const COMMENTARY_TEMPLATES = [
  "{{batsman}} plays a defensive shot. No run.",
  "{{batsman}} pushes it towards point for a quick single.",
  "{{batsman}} cracks it through the covers! Boundary!",
  "{{batsman}} goes for the big hit... and it's gone for six!",
  "{{batsman}} edges it! The wicketkeeper takes a simple catch. WICKET!",
  "{{batsman}} defends it back to the bowler.",
  "{{batsman}} flicks it through mid-wicket for two runs.",
  "{{batsman}} misses it completely. Hit on the pad - appeal for LBW!",
  "{{batsman}} slices it over third man for four.",
  "{{batsman}} works it off the pads for a single.",
];

const QA_SYSTEM =
  "You are a cricket match centre expert. Answer the fan's question using only the live match context provided. " +
  "Keep answers short, energetic, and cricket-focused. If you don't know, say so plainly.";

function pickTemplate(ctx) {
  const t = COMMENTARY_TEMPLATES[Math.floor(Math.random() * COMMENTARY_TEMPLATES.length)];
  return t.replace("{{batsman}}", ctx.batsman || "the batter");
}

async function callOpenRouter(messages) {
  if (!API_KEY) return null;
  const res = await fetch(`${BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${API_KEY}`,
      "HTTP-Referer": "https://krikbuzz.live",
      "X-Title": "Krikbuzz Live",
    },
    body: JSON.stringify({
      model: MODEL,
      messages,
      temperature: 0.7,
      max_tokens: 220,
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`OpenRouter ${res.status}: ${text}`);
  }
  const data = await res.json();
  return data.choices[0].message.content.trim();
}

function fallbackCommentary(ctx) {
  return pickTemplate(ctx);
}

function fallbackQA(question, ctx) {
  const q = (question || "").toLowerCase();
  const isSecond = ctx.innings === 2;
  const battingTeam = isSecond ? ctx.teamB : ctx.teamA;
  const score = isSecond ? ctx.scoreB : ctx.scoreA;
  const wickets = isSecond ? ctx.wicketsB : ctx.wicketsA;
  const overs = isSecond ? ctx.oversB : ctx.oversA;
  const scoreLine = `${battingTeam} ${score}/${wickets} in ${overs} overs`;
  if (q.includes("score") || q.includes("running")) {
    return `It's ${scoreLine}. ${ctx.striker} is at the crease with ${ctx.nonStriker}.`;
  }
  if (q.includes("wicket") || q.includes("out")) {
    return `${wickets} wicket(s) have fallen in this innings so far.`;
  }
  if (q.includes("batsman") || q.includes("batter")) {
    return `${ctx.striker} is at the crease with ${ctx.nonStriker} at the other end.`;
  }
  if (q.includes("target") || q.includes("chasing")) {
    return ctx.target ? `Chasing ${ctx.target} to win.` : `First innings in progress.`;
  }
  return `The match is live: ${scoreLine}. Ask me about the score, wickets, or the current batsmen!`;
}

async function generateCommentary(ctx) {
  try {
    const text = await callOpenRouter([
      {
        role: "system",
        content:
          "You are a cricket commentator. Write one short, energetic line (max 20 words) describing this ball. " +
          "Mention the batsman, runs, and whether it's a wicket. No emojis.",
      },
      {
        role: "user",
        content: JSON.stringify(ctx),
      },
    ]);
    if (text) return text;
  } catch (e) {
    console.warn("[LLM] commentary fallback:", e.message);
  }
  return fallbackCommentary(ctx);
}

async function answerQuestion(question, ctx) {
  try {
    const text = await callOpenRouter([
      { role: "system", content: QA_SYSTEM },
      {
        role: "user",
        content: `Match context: ${JSON.stringify(ctx)}\n\nFan question: ${question}`,
      },
    ]);
    if (text) return text;
  } catch (e) {
    console.warn("[LLM] Q&A fallback:", e.message);
  }
  return fallbackQA(question, ctx);
}

async function moderateMessage(message) {
  const blocked = ["abuse", "spam", "scam"].some((w) =>
    (message || "").toLowerCase().includes(w)
  );
  if (blocked) return { allowed: false, reason: "Message contains blocked content." };
  try {
    const text = await callOpenRouter([
      {
        role: "system",
        content:
          "You are a chat moderator for a cricket fan app. Reply with exactly ALLOWED or BLOCKED:reason. " +
          "Block hate speech, spam, scams, and personal attacks. Allow cricket chat.",
      },
      { role: "user", content: message },
    ]);
    if (text) {
      if (text.toUpperCase().startsWith("BLOCKED")) {
        return {
          allowed: false,
          reason: text.replace(/^BLOCKED:/i, "").trim() || "Blocked by moderator.",
        };
      }
      return { allowed: true };
    }
  } catch (e) {
    console.warn("[LLM] moderation fallback:", e.message);
  }
  return { allowed: !blocked, reason: blocked ? "Blocked content." : undefined };
}

module.exports = {
  generateCommentary,
  answerQuestion,
  moderateMessage,
  provider: PROVIDER,
};
