const API_BASE = "";
const DEMO_MATCH_ID = "demo";
let token = localStorage.getItem("kb_token") || "";
let socket = null;
let currentSection = "scoreboard";
let feedNewCount = 0;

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
  const chip = el("status-chip");
  const userEl = el("header-user");
  if (!chip || !userEl) return;
  if (token) {
    try {
      const payload = JSON.parse(atob(token.split(".")[1]));
      userEl.textContent = payload.username;
    } catch (e) {
      userEl.textContent = "fan";
    }
  } else {
    userEl.textContent = "guest";
  }
}

// ---------- Auth ----------
function bindAuth() {
  const loginBtn = el("login-tab") || null;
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
      const username = mode === "login" ? el("login-username").value : el("reg-username").value;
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
async function initApp() {
  el("panel-scoreboard").innerHTML = "";
  bindTabs();
  updateHeader();
  await loadMatch();
  await loadFeed();
  await loadPredictions();
  await loadLeaderboard();
  connectWS();

  // Periodic refresh of scoreboard + feed
  setInterval(async () => {
    await loadMatch();
    if (currentSection === "feed") await loadFeed();
    if (currentSection === "leaderboard") await loadLeaderboard();
  }, 4000);

  // Predictions form
  const pf = el("pred-form");
  pf.addEventListener("submit", async (e) => {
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
      toast("Prediction saved");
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
      if (!res.moderated) appendChat(res.message);
      else toast("Message blocked: " + (res.reason || "moderated"));
    } catch (err) {
      toast(err.message);
    } finally {
      chatSend.disabled = false;
    }
  };
  chatSend.addEventListener("click", sendChat);
  chatText.addEventListener("keypress", (e) => { if (e.key === "Enter") sendChat(); });

  // Ask
  const askForm = el("ask-form");
  askForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = el("ask-q").value.trim();
    if (!q) return;
    const ans = el("ask-answer");
    ans.textContent = "Thinking…";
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

function bindTabs() {
  document.querySelectorAll(".tbtn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tbtn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      currentSection = btn.dataset.section;
      document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
      el("panel-" + currentSection).classList.add("active");
      feedNewCount = 0;
      if (currentSection === "feed") awaitLoadFeed();
    });
  });
}

async function loadMatch() {
  try {
    const data = await api("/api/matches/" + DEMO_MATCH_ID);
    const m = data.match;
    el("match-title").textContent = m.team_a + " vs " + m.team_b;
    el("innings").textContent = "Innings " + m.current_innings;
    el("big-score").textContent = (m.current_innings === 1 ? m.score_a : m.score_b) + " / " + (m.current_innings === 1 ? m.wickets_a : m.wickets_b);
    el("score-sub").textContent = (m.current_innings === 1 ? m.overs_a : m.overs_b) + " ov";
    el("batsman").textContent = m.striker;
    el("nonstriker").textContent = m.non_striker;
    el("bowler").textContent = m.current_bowler;
    el("batsman-runs").textContent = "—";
    el("nonstriker-runs").textContent = "—";
    el("batsman-balls").textContent = "—b";
    el("nonstriker-balls").textContent = "—b";
    const target = el("target");
    if (m.current_innings === 2 && m.target) {
      target.style.display = "";
      target.textContent = "Target: " + m.target + " | Need " + Math.max(0, m.target - m.score_b) + " off " + (120 - Math.round(m.overs_b * 6)) + " balls";
    } else {
      target.style.display = "none";
    }
    el("status-chip").className = m.status === "live" ? "chip" : "chip off";
    el("status-chip").textContent = m.status === "live" ? "LIVE" : m.status.toUpperCase();
  } catch (e) {
    console.warn("loadMatch", e);
  }
}

async function loadFeed() {
  try {
    const data = await api("/api/matches/" + DEMO_MATCH_ID + "/balls?limit=30");
    const list = el("feed-list");
    list.innerHTML = "";
    (data.balls || []).forEach((b) => appendBallItem(list, b, false));
  } catch (e) {
    console.warn("loadFeed", e);
  }
}

async function awaitLoadFeed() {
  await loadFeed();
}

function appendBallItem(list, b, prepend = true) {
  const div = document.createElement("div");
  div.className = "ball-item" + (b.wicket ? " wicket" : "") + (prepend ? " new" : "");
  const runsCls = b.runs >= 4 ? "ball-runs" : "ball-runs";
  div.innerHTML = `
    <div class="ball-info">
      <span class="ball-ov">${b.over}.${b.ball}</span>
      <span>${b.wide ? "WD " : ""}${b.no_ball ? "NB " : ""}${b.wicket ? "WICKET" : b.runs + " runs"}</span>
    </div>
    <div class="ball-comment" title="${b.commentary}">${b.commentary}</div>
    <div class="ball-runs">${b.runs}</div>
  `;
  if (prepend) list.prepend(div);
  else list.appendChild(div);
  setTimeout(() => div.classList.remove("new"), 1200);
}

function appendChat(msg) {
  const list = el("chat-messages");
  const div = document.createElement("div");
  div.className = "msg-item" + (msg.moderated ? " moderated" : "") + (msg.user_id === (JSON.parse(atob(token.split(".")[1])).userId || 0) ? " own" : "");
  div.innerHTML = `<div class="who">${msg.username}</div><div>${escapeHtml(msg.message)}</div>`;
  list.appendChild(div);
  list.scrollTop = list.scrollHeight;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// ---------- WebSocket ----------
function connectWS() {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const wsUrl = protocol + "//" + location.host;
  socket = io(wsUrl, { auth: { token }, transports: ["websocket", "polling"] });

  socket.on("connect", () => {
    socket.emit("join_match", DEMO_MATCH_ID);
  });

  socket.on("joined", () => {
    // joined room
  });

  socket.on("ball", (payload) => {
    appendBallItem(el("feed-list"), payload, true);
    loadMatch();
    if (currentSection !== "feed") {
      feedNewCount++;
      const btn = document.querySelector('.tbtn[data-section="feed"]');
      if (btn) btn.textContent = "Feed (" + feedNewCount + ")";
    }
    toast("New ball: " + payload.commentary);
  });

  socket.on("match_update", (payload) => {
    loadMatch();
  });

  socket.on("chat_message", (msg) => {
    if (msg.moderated) return;
    appendChat(msg);
    if (currentSection !== "chat") toast("New message: " + msg.username);
  });

  socket.on("innings_break", (p) => {
    toast(p.message);
    loadMatch();
  });

  socket.on("match_over", (p) => {
    toast(p.message);
    loadMatch();
  });

  socket.on("match_reset", (p) => {
    toast(p.message);
    loadMatch();
    loadFeed();
  });

  socket.on("disconnect", () => {
    setTimeout(connectWS, 2000);
  });
}

// ---------- Predictions ----------
async function loadPredictions() {
  try {
    const data = await api("/api/predictions?match_id=" + DEMO_MATCH_ID + "&user_id=" + meId());
    const list = el("my-preds");
    list.innerHTML = "";
    (data.predictions || []).slice(0, 10).forEach((p) => {
      const div = document.createElement("div");
      div.className = "pred-item";
      div.innerHTML = `<div><div class="t">${p.type}</div><div class="v">${p.value}</div></div><div>${p.settled ? p.points + " pts" : "pending"}</div>`;
      list.appendChild(div);
    });
  } catch (e) {
    console.warn("loadPredictions", e);
  }
}

function meId() {
  try { return JSON.parse(atob(token.split(".")[1])).userId; } catch (e) { return 0; }
}

// ---------- Leaderboard ----------
async function loadLeaderboard() {
  try {
    const data = await api("/api/leaderboard");
    const list = el("leaderboard-list");
    list.innerHTML = "";
    (data.leaderboard || []).forEach((u, i) => {
      const div = document.createElement("div");
      div.className = "lb-item";
      div.innerHTML = `<div class="pos">#${i + 1}</div><div class="user">${escapeHtml(u.username)}</div><div class="pts">${u.points} pts</div>`;
      list.appendChild(div);
    });
  } catch (e) {
    console.warn("loadLeaderboard", e);
  }
}

bindAuth();
