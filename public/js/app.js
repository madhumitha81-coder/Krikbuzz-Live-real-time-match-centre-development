const API_BASE = "";
const DEMO_MATCH_ID = "demo";
let token = localStorage.getItem("kb_token") || "";
let refreshTimer = null;
let chatTimer = null;
let appBound = false;
let currentSection = "scoreboard";
let feedNewCount = 0;
let lastBallId = null;
let lastInnings = null;

const el = (id) => document.getElementById(id);

function showScreen(id) {
  document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"));
  el(id).classList.add("active");
}

function toast(msg, ms = 2200) {
  const t = el("toast");
  t.textContent = msg;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), ms);
}

function flashEvent(label, cls) {
  const f = el("event-flash");
  if (!f) return;
  f.textContent = label;
  f.className = "event-flash show " + cls;
  setTimeout(() => {
    f.className = "event-flash";
  }, 1150);
}

function setWsStatus(state) {
  const dot = el("ws-dot");
  const label = el("ws-label");
  if (!dot || !label) return;
  dot.className = "ws-dot " + (state === "online" ? "online" : state === "offline" ? "offline" : "");
  label.textContent =
    state === "online" ? "Live sync" : state === "offline" ? "Reconnecting..." : "Connecting...";
}

function api(path, opts = {}) {
  const headers = { "Content-Type": "application/json", ...opts.headers };
  if (token) headers.Authorization = "Bearer " + token;
  return fetch(API_BASE + path, { ...opts, headers }).then(async (r) => {
    const body = r.headers.get("content-type") || "";
    const data = body.includes("application/json") ? await r.json() : await r.text();
    if (!r.ok) throw new Error(typeof data === "string" ? data : (data.error || "Request failed"));
    return data;
  });
}

function setAuth(t) {
  token = t;
  if (t) localStorage.setItem("kb_token", t);
  else localStorage.removeItem("kb_token");
  updateHeader();
}

function updateHeader() {
  const userEl = el("header-user");
  if (!userEl) return;
  if (token) {
    try {
      const payload = JSON.parse(atob(token.split(".")[1]));
      userEl.textContent = payload.username || "fan";
    } catch (e) {
      userEl.textContent = "fan";
    }
  } else {
    userEl.textContent = "guest";
  }
}

function oversToBalls(oversVal) {
  const o = Math.floor(Number(oversVal) || 0);
  const b = Math.round(((Number(oversVal) || 0) - o) * 10);
  return o * 6 + b;
}

function formatOvers(oversVal) {
  const o = Math.floor(Number(oversVal) || 0);
  const b = Math.round(((Number(oversVal) || 0) - o) * 10);
  return `${o}.${b}`;
}

function ballShortLabel(b) {
  if (b.wicket) return "W";
  if (b.wide) return "WD";
  if (b.no_ball) return "NB";
  if (b.runs === 0) return "•";
  return String(b.runs);
}

function ballPillClass(b) {
  if (b.wicket) return "wicket";
  if (b.wide || b.no_ball) return "extra";
  if (b.runs === 6) return "six";
  if (b.runs === 4) return "four";
  if (b.runs === 0) return "dot";
  return "";
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function meId() {
  try { return JSON.parse(atob(token.split(".")[1])).userId || 0; } catch (e) { return 0; }
}

// ---------- Auth ----------
async function bindAuth() {
  const form = el("auth-form");
  const btn = el("auth-btn");
  const msg = el("auth-msg");
  const loginFields = el("login-fields");
  const regFields = el("register-fields");
  let mode = "login";

  document.querySelectorAll(".tab").forEach((t) => {
    t.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((x) => x.classList.remove("active"));
      t.classList.add("active");
      mode = t.dataset.tab === "login" ? "login" : "register";
      loginFields.style.display = mode === "login" ? "" : "none";
      regFields.style.display = mode === "register" ? "" : "none";
      btn.textContent = mode === "login" ? "Log in" : "Sign up";
      msg.textContent = "";
    });
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    msg.textContent = "";
    btn.disabled = true;
    try {
      const username = (mode === "login" ? el("login-username").value : el("reg-username").value).trim();
      const password = mode === "login" ? el("login-password").value : el("reg-password").value;
      const data = await api("/api/auth/" + mode, {
        method: "POST",
        body: JSON.stringify({ username, password }),
      });
      setAuth(data.token);
      showScreen("app");
      initApp();
    } catch (err) {
      msg.textContent = err.message;
      toast(err.message);
    } finally {
      btn.disabled = false;
    }
  });

  // Auto-login if token exists
  if (token) {
    try {
      await api("/api/auth/me");
      showScreen("app");
      initApp();
    } catch (e) {
      setAuth("");
      showScreen("auth-screen");
    }
  } else {
    showScreen("auth-screen");
  }
}

// ---------- App ----------
function resetFeedBadge() {
  feedNewCount = 0;
  const btn = document.querySelector('.tbtn[data-section="feed"]');
  if (btn) btn.textContent = "Feed";
}

function logout() {
  if (refreshTimer) {
    clearInterval(refreshTimer);
    refreshTimer = null;
  }
  if (chatTimer) {
    clearInterval(chatTimer);
    chatTimer = null;
  }
  setAuth("");
  setWsStatus("connecting");
  currentSection = "scoreboard";
  lastBallId = null;
  lastInnings = null;
  resetFeedBadge();
  document.querySelectorAll(".tbtn").forEach((b) => b.classList.toggle("active", b.dataset.section === "scoreboard"));
  document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.id === "panel-scoreboard"));
  el("chat-messages").innerHTML = "";
  el("feed-list").innerHTML = "";
  el("my-preds").innerHTML = "";
  el("ask-answer").textContent = "Ask a question above or tap a suggestion to get live match insights.";
  el("login-password").value = "";
  el("reg-password").value = "";
  el("auth-msg").textContent = "";
  showScreen("auth-screen");
  toast("Logged out");
}

async function initApp() {
  if (!appBound) {
    appBound = true;
    bindTabs();

    const logoutBtn = el("logout-btn");
    if (logoutBtn) logoutBtn.addEventListener("click", logout);

    const refreshFeedBtn = el("refresh-feed");
    if (refreshFeedBtn) refreshFeedBtn.addEventListener("click", loadFeed);

    // Prediction quick chips
    document.querySelectorAll("[data-pred-val]").forEach((btn) => {
      btn.addEventListener("click", () => {
        el("pred-type").value = "winner";
        el("pred-value").value = btn.dataset.predVal;
      });
    });

    // Ask quick chips
    document.querySelectorAll("[data-ask-q]").forEach((btn) => {
      btn.addEventListener("click", () => {
        el("ask-q").value = btn.dataset.askQ;
        el("ask-form").dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
      });
    });

    // Predictions form
    el("pred-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const type = el("pred-type").value;
      const value = el("pred-value").value.trim();
      if (!value) return;
      try {
        await api("/api/predictions", {
          method: "POST",
          body: JSON.stringify({ match_id: DEMO_MATCH_ID, type, value }),
        });
        el("pred-value").value = "";
        await loadPredictions();
        toast("Prediction saved!");
      } catch (err) {
        toast(err.message);
      }
    });

    // Chat
    const chatSend = el("chat-send");
    const chatText = el("chat-text");
    const sendChat = async () => {
      const m = chatText.value.trim();
      if (!m) return;
      chatText.value = "";
      chatSend.disabled = true;
      try {
        const res = await api("/api/chat", {
          method: "POST",
          body: JSON.stringify({ match_id: DEMO_MATCH_ID, message: m }),
        });
        if (res.moderated) toast("Message blocked: " + (res.reason || "moderated"));
        else appendChat(res.message);
      } catch (err) {
        toast(err.message);
      } finally {
        chatSend.disabled = false;
      }
    };
    chatSend.addEventListener("click", sendChat);
    chatText.addEventListener("keypress", (e) => { if (e.key === "Enter") sendChat(); });

    // Ask AI
    el("ask-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const q = el("ask-q").value.trim();
      if (!q) return;
      const ans = el("ask-answer");
      ans.textContent = "Analyzing live match data…";
      try {
        const res = await api("/api/ask", {
          method: "POST",
          body: JSON.stringify({ match_id: DEMO_MATCH_ID, question: q }),
        });
        ans.textContent = res.answer;
      } catch (err) {
        ans.textContent = "Error: " + err.message;
        toast(err.message);
      }
    });
  }

  updateHeader();
  await loadMatch();
  await loadFeed();
  await loadChat();
  await loadPredictions();
  await loadLeaderboard();
  startLiveSync();
}

function bindTabs() {
  document.querySelectorAll(".tbtn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tbtn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      currentSection = btn.dataset.section;
      document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
      el("panel-" + currentSection).classList.add("active");
      if (currentSection === "feed") {
        resetFeedBadge();
        loadFeed();
      }
      if (currentSection === "chat") loadChat();
      if (currentSection === "leaderboard") loadLeaderboard();
      if (currentSection === "predictions") loadPredictions();
    });
  });
}

function renderLastSix(balls) {
  const wrap = el("last-six");
  if (!wrap) return;
  const recent = (balls || []).slice(-6);
  if (!recent.length) {
    wrap.innerHTML = `<span class="ball-pill dot">-</span>`;
    return;
  }
  wrap.innerHTML = recent
    .map((b) => `<span class="ball-pill ${ballPillClass(b)}" title="${escapeHtml(b.commentary || "")}">${ballShortLabel(b)}</span>`)
    .join("");
}

function renderStats(m, balls) {
  const list = balls || [];
  let fours = 0, sixes = 0, dots = 0, extras = 0, wickets = 0;
  for (const b of list) {
    if (b.runs === 4 && !b.wide && !b.no_ball) fours++;
    if (b.runs === 6 && !b.wide && !b.no_ball) sixes++;
    if (b.runs === 0 && !b.wicket && !b.wide && !b.no_ball) dots++;
    if (b.wide || b.no_ball) extras++;
    if (b.wicket) wickets++;
  }
  el("stat-fours").textContent = fours;
  el("stat-sixes").textContent = sixes;
  el("stat-dots").textContent = dots;
  el("stat-extras").textContent = extras;
  el("stat-wickets").textContent = wickets;
  el("stat-balls").textContent = list.length;

  const summary = el("innings-summary");
  if (m.current_innings === 2 && m.target) {
    const need = Math.max(0, m.target - m.score_b);
    const ballsLeft = Math.max(0, 120 - oversToBalls(m.overs_b));
    summary.innerHTML = `<strong>${escapeHtml(m.team_a)}</strong> posted <strong>${m.score_a}/${m.wickets_a}</strong> (${formatOvers(m.overs_a)} ov). <strong>${escapeHtml(m.team_b)}</strong> need <strong>${need}</strong> runs from <strong>${ballsLeft}</strong> balls to win.`;
  } else {
    summary.innerHTML = `<strong>${escapeHtml(m.team_a)}</strong> batting first: <strong>${m.score_a}/${m.wickets_a}</strong> in <strong>${formatOvers(m.overs_a)}</strong> overs. Chase begins after 20 overs or 10 wickets.`;
  }
}

async function loadMatch() {
  try {
    const data = await api("/api/matches/" + DEMO_MATCH_ID);
    const m = data.match;
    const balls = data.balls || [];
    const isSecond = m.current_innings === 2;
    const score = isSecond ? m.score_b : m.score_a;
    const wickets = isSecond ? m.wickets_b : m.wickets_a;
    const oversVal = isSecond ? m.overs_b : m.overs_a;
    const ballsBowled = oversToBalls(oversVal);
    const crr = ballsBowled > 0 ? (score / (ballsBowled / 6)) : 0;

    el("match-title").textContent = m.team_a + " vs " + m.team_b;
    el("innings").textContent = "Innings " + m.current_innings;
    el("batting-team").textContent = (isSecond ? m.team_b : m.team_a).slice(0, 3).toUpperCase();
    el("big-score").textContent = `${score} / ${wickets}`;
    el("score-sub").textContent = `${formatOvers(oversVal)} ov`;
    el("crr").textContent = crr.toFixed(2);
    el("batsman").textContent = m.striker || "--";
    el("nonstriker").textContent = m.non_striker || "--";
    el("bowler").textContent = m.current_bowler || "--";

    const target = el("target");
    const rrrBox = el("rrr-box");
    const projBox = el("proj-box");
    if (isSecond && m.target) {
      const need = Math.max(0, m.target - m.score_b);
      const ballsLeft = Math.max(0, 120 - ballsBowled);
      const rrr = ballsLeft > 0 ? (need / (ballsLeft / 6)) : 0;
      target.style.display = "";
      target.textContent = `Target: ${m.target} · Need ${need} off ${ballsLeft} balls`;
      rrrBox.style.display = "";
      projBox.style.display = "none";
      el("rrr").textContent = rrr.toFixed(2);
    } else {
      target.style.display = "none";
      rrrBox.style.display = "none";
      projBox.style.display = "";
      el("proj-score").textContent = ballsBowled > 0 ? Math.round(crr * 20) : "--";
    }

    const chip = el("status-chip");
    chip.className = m.status === "live" ? "chip" : "chip off";
    chip.innerHTML = m.status === "live" ? `<span class="pulse-dot"></span>LIVE` : escapeHtml(m.status.toUpperCase());

    if (balls.length > 0) {
      const lb = balls[balls.length - 1];
      el("last-ball").textContent = `${lb.over}.${lb.ball} — ${lb.commentary || ""}`;
    }

    renderLastSix(balls);
    renderStats(m, balls);
    setWsStatus("online");

    // Detect new deliveries & innings transitions during live polling
    if (lastInnings !== null && m.current_innings !== lastInnings) {
      if (m.current_innings === 2) {
        toast(`Innings break! Target: ${m.target}`, 3500);
      } else {
        toast("New demo match underway!", 3000);
        loadFeed();
        loadLeaderboard();
        loadPredictions();
      }
    }
    lastInnings = m.current_innings;

    if (balls.length > 0) {
      const latest = balls[balls.length - 1];
      if (lastBallId !== null && latest.id > lastBallId) {
        const newBalls = balls.filter((b) => b.id > lastBallId);
        const feedList = el("feed-list");
        newBalls.forEach((nb) => {
          if (feedList && !feedList.querySelector(`[data-ball-id="${nb.id}"]`)) {
            appendBallItem(feedList, nb, true);
          }
        });
        if (latest.wicket) flashEvent("WICKET!", "wicket");
        else if (latest.runs === 6 && !latest.wide && !latest.no_ball) flashEvent("SIX!", "six");
        else if (latest.runs === 4 && !latest.wide && !latest.no_ball) flashEvent("FOUR!", "four");

        if (currentSection !== "feed") {
          feedNewCount += newBalls.length;
          const btn = document.querySelector('.tbtn[data-section="feed"]');
          if (btn) btn.textContent = "Feed (" + feedNewCount + ")";
        }
      } else if (lastBallId !== null && latest.id < lastBallId) {
        loadFeed();
      }
      lastBallId = latest.id;
    } else {
      lastBallId = 0;
    }
  } catch (e) {
    console.warn("loadMatch", e);
    setWsStatus("offline");
  }
}

async function loadFeed() {
  try {
    const data = await api("/api/matches/" + DEMO_MATCH_ID + "/balls?limit=30");
    const list = el("feed-list");
    list.innerHTML = "";
    const balls = data.balls || [];
    if (!balls.length) {
      list.innerHTML = `<div class="empty-hint">Waiting for deliveries...</div>`;
      return;
    }
    balls.slice().reverse().forEach((b) => appendBallItem(list, b, false));
  } catch (e) {
    console.warn("loadFeed", e);
  }
}

function appendBallItem(list, b, prepend = true) {
  const empty = list.querySelector(".empty-hint");
  if (empty) empty.remove();

  const div = document.createElement("div");
  if (b.id) div.dataset.ballId = String(b.id);
  const isBoundary = !b.wicket && (b.runs === 4 || b.runs === 6);
  div.className = "ball-item" + (b.wicket ? " wicket" : isBoundary ? " boundary" : "") + (prepend ? " new" : "");
  const badgeCls = b.wicket ? "wicket" : b.runs === 6 ? "six" : b.runs === 4 ? "four" : "";
  const tag = b.wicket ? "WICKET" : b.wide ? "WIDE" : b.no_ball ? "NO BALL" : `${b.runs} run${b.runs === 1 ? "" : "s"}`;

  div.innerHTML = `
    <div class="ball-info">
      <span class="ball-ov">${b.over}.${b.ball}</span>
      <span class="ball-tag">${tag}</span>
    </div>
    <div class="ball-comment" title="${escapeHtml(b.commentary || "")}">${escapeHtml(b.commentary || "")}</div>
    <div class="ball-runs ${badgeCls}">${ballShortLabel(b)}</div>
  `;
  if (prepend) list.prepend(div);
  else list.appendChild(div);
  setTimeout(() => div.classList.remove("new"), 1200);
}

async function loadChat() {
  try {
    const data = await api("/api/chat?match_id=" + DEMO_MATCH_ID + "&limit=100");
    const list = el("chat-messages");
    list.innerHTML = "";
    const msgs = data.messages || [];
    if (!msgs.length) {
      list.innerHTML = `<div class="empty-hint">No messages yet. Start the fan banter!</div>`;
      return;
    }
    msgs.forEach((m) => appendChat(m));
  } catch (e) {
    console.warn("loadChat", e);
  }
}

function appendChat(msg) {
  if (!msg) return;
  const list = el("chat-messages");
  const empty = list.querySelector(".empty-hint");
  if (empty) empty.remove();
  if (msg.id && list.querySelector(`[data-msg-id="${msg.id}"]`)) return;
  const div = document.createElement("div");
  if (msg.id) div.dataset.msgId = String(msg.id);
  div.className = "msg-item" + (msg.moderated ? " moderated" : "") + (msg.user_id === meId() ? " own" : "");
  div.innerHTML = `<div class="who">${escapeHtml(msg.username)}</div><div>${escapeHtml(msg.message)}</div>`;
  list.appendChild(div);
  list.scrollTop = list.scrollHeight;
}

// ---------- Live Polling (Vercel-compatible) ----------
function startLiveSync() {
  if (refreshTimer) clearInterval(refreshTimer);
  if (chatTimer) clearInterval(chatTimer);

  setWsStatus("online");

  refreshTimer = setInterval(async () => {
    await loadMatch();
    if (currentSection === "leaderboard") await loadLeaderboard();
    if (currentSection === "predictions") await loadPredictions();
  }, 3000);

  chatTimer = setInterval(async () => {
    if (currentSection === "chat") {
      try {
        const data = await api("/api/chat?match_id=" + DEMO_MATCH_ID + "&limit=100");
        (data.messages || []).forEach((m) => appendChat(m));
      } catch (e) {
        console.warn("chat poll", e);
      }
    }
  }, 3000);
}

// ---------- Predictions ----------
async function loadPredictions() {
  try {
    const data = await api("/api/predictions?match_id=" + DEMO_MATCH_ID + "&user_id=" + meId());
    const list = el("my-preds");
    list.innerHTML = "";
    const preds = (data.predictions || []).slice(0, 10);
    if (!preds.length) {
      list.innerHTML = `<div class="empty-hint">No predictions yet. Pick a winner above!</div>`;
      return;
    }
    preds.forEach((p) => {
      const div = document.createElement("div");
      div.className = "pred-item";
      const statusText = p.settled ? `${p.points} pts` : "Pending";
      div.innerHTML = `<div><div class="t">${escapeHtml(p.type.replace(/_/g, " "))}</div><div class="v">${escapeHtml(p.value)}</div></div><div class="pred-pts">${statusText}</div>`;
      list.appendChild(div);
    });
  } catch (e) {
    console.warn("loadPredictions", e);
  }
}

// ---------- Leaderboard ----------
async function loadLeaderboard() {
  try {
    const data = await api("/api/leaderboard");
    const list = el("leaderboard-list");
    list.innerHTML = "";
    const rows = data.leaderboard || [];
    if (!rows.length) {
      list.innerHTML = `<div class="empty-hint">No rankings yet.</div>`;
      return;
    }
    rows.forEach((u, i) => {
      const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `#${i + 1}`;
      const div = document.createElement("div");
      div.className = "lb-item" + (i === 0 ? " top-1" : "");
      div.innerHTML = `<div class="pos">${medal}</div><div class="user">${escapeHtml(u.username)}</div><div class="pts">${u.points} pts</div>`;
      list.appendChild(div);
    });
  } catch (e) {
    console.warn("loadLeaderboard", e);
  }
}

bindAuth();
