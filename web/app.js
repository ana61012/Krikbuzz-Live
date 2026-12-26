"use strict";
const $ = (id) => document.getElementById(id),
  all = (s) => document.querySelectorAll(s);
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const icon = (name) =>
  '<svg aria-hidden="true"><use href="/icons.svg#' + name + '"></use></svg>';
all("i[data-icon]").forEach((el) => (el.outerHTML = icon(el.dataset.icon)));
const bat =
  '<svg class="bat" viewBox="0 0 24 24" aria-label="Batting"><path d="M3 16L14 5l5 5L8 21Q6 22 3 19T3 16M16 5l5-5 3 3-5 5Z"/></svg>';
const base = "/api/matches/demo";
const get = (k) => {
  try {
    return JSON.parse(localStorage.getItem(k));
  } catch {
    return null;
  }
};
function save(k, v) {
  try {
    v == null
      ? localStorage.removeItem(k)
      : localStorage.setItem(k, JSON.stringify(v));
  } catch {}
}
let auth = get("account"),
  data,
  online = false,
  ws,
  retry,
  tab = "feed",
  only = false,
  limit = 18,
  picks = [],
  choice = "",
  pickKey = "",
  modal = "",
  signup = false,
  prevToast,
  alerts = get("alerts"),
  registration;
const names = { IND: "India", AUS: "Australia" };
const time = (t) =>
  new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
function toast(text) {
  $("toast").textContent = text;
  $("toast").hidden = false;
  clearTimeout(prevToast);
  prevToast = setTimeout(() => ($("toast").hidden = true), 4000);
}
async function api(path, body) {
  const headers = { "Content-Type": "application/json" };
  if (auth) headers.Authorization = "Bearer " + auth.token;
  let r;
  try {
    r = await fetch(path, {
      method: body ? "POST" : "GET",
      body: body ? JSON.stringify(body) : undefined,
      headers,
      signal: AbortSignal.timeout(11000),
    });
  } catch {
    throw Error("Connection interrupted. Please try again.");
  }
  const result = await r.json();
  if (!r.ok) {
    if (r.status === 401 && auth && path != "/api/auth/login") setAccount(null);
    throw Error(
      typeof result.detail === "string"
        ? result.detail
        : "Please check your input and try again.",
    );
  }
  return result;
}
function status(connected) {
  online = connected;
  $("connection").hidden = connected;
  $("connection").textContent = data
    ? "Offline · Last saved score from " +
      time(data.balls.at(-1).timestamp) +
      ". Reconnecting…"
    : "Unable to load this match. Retrying…";
  $("live").textContent = connected ? "Live" : "Offline";
  $("live").classList.toggle("off", !online);
  $("chatStatus").textContent = connected ? "Live" : "Offline";
}
function install(snapshot) {
  data = snapshot;
  save("lastGame", { ...snapshot, chat: [], leaderboard: [] });
  render();
  refreshPicks();
  messages();
}
async function connect() {
  clearTimeout(retry);
  const old = data?.seq;
  try {
    const fresh = await api(base);
    // Replay from the last rendered cursor first. A fresh snapshot carries all scorecard fields.
    if (!old || old > fresh.seq) install(fresh);
    const cursor = old && old <= fresh.seq ? old : fresh.seq;
    const socket = (ws = new WebSocket(
      (location.protocol === "https:" ? "wss://" : "ws://") +
        location.host +
        "/ws?matchId=demo&since=" +
        cursor,
    ));
    let seq = cursor,
      ready = false;
    function caughtUp() {
      if (!ready && seq === fresh.seq) {
        ready = true;
        if (old) install(fresh);
        status(true);
        window.dispatchEvent(new CustomEvent("caught-up",{detail:{old,seq}}));
        renderPick();
      }
    }
    socket.onopen = caughtUp;
    socket.onmessage = ({ data: frame }) => {
      if (ws !== socket) return;
      const e = JSON.parse(frame);
      if (e.type === "ball") {
        if (e.seq <= seq) return;
        if (e.seq !== seq + 1) {
          socket.close();
          return;
        }
        seq = e.seq;
        if (!ready) {
          caughtUp();
          return;
        }
        if (!e.state) {
          socket.close();
          return;
        }
        const { state, nextPrediction, ...ball } = e;
        if (data.score.game !== e.game) {
          data.balls = [];
          $("innings").value = "current";
          limit = 18;
        }
        data.score = state;
        data.seq = seq;
        data.innings = e.innings;
        data.over = e.over;
        data.nextPrediction = nextPrediction;
        data.balls.push(ball);
        window.dispatchEvent(new Event("score-advanced"));
        save("lastGame", { ...data, chat: [], leaderboard: [] });
        if (e.wicket && alerts === "local") wicket(e);
        render();
        if (e.overComplete || e.ended) refreshPicks();
      } else if (e.type === "commentary") {
        const b = data.balls.find((b) => b.seq === e.seq);
        if (b) {
          b.commentary = e.commentary;
          b.source = e.source;
          renderRows();
        }
      } else if (e.type === "chat") {
        addMessage(e);
      } else if (e.type === "leaderboard") {
        data.leaderboard = e.leaderboard;
        if (modal === "leaders") leaders();
      } else if (e.type === "summary") {
        data.summary = e;
        if (tab === "stats") stats();
      }
    };
    socket.onclose = () => {
      if (socket === ws) {
        status(false);
        retry = setTimeout(connect, 1100);
      }
    };
    socket.onerror = () => socket.close();
  } catch (err) {
    status(false);
    retry = setTimeout(connect, 1900);
  }
}
window.addEventListener("offline", () => {
  ws?.close();
  status(false);
});
window.addEventListener("online", () => {
  if (ws?.readyState !== 1) connect();
});
function chip(x) {
  const c = { 4: "four", 6: "six", W: "out", Wd: "extra", Nb: "extra" }[x];
  return (
    '<span class="chip ' +
    (c ? "special " + c : x == null ? "pending" : "") +
    '">' +
    (x ?? "") +
    "</span>"
  );
}
function side(team, s) {
  const active = s.team === team && !s.ended;
  const t = s.team === team ? s : s.first;
  return (
    '<div class="side"><img alt="" src="/' +
    (team === "IND" ? "in" : "au") +
    '.svg"><div><b>' +
    names[team] +
    (active ? bat : "") +
    '</b><div class="fig ' +
    (t ? "" : "idle") +
    '"><strong>' +
    (t ? t.runs + "/" + t.wickets : "Yet to bat") +
    "</strong><small>" +
    (t ? "(" + t.overs + ")" : "") +
    "</small></div></div></div>"
  );
}
function render() {
  const s = data.score,
    left = 120 - s.legalBalls,
    need = s.target - s.runs;
  $("scores").innerHTML =
    side("IND", s) + '<span class="vs">VS</span>' + side("AUS", s);
  $("equation").textContent =
    s.result ||
    (s.first
      ? "India need " +
        need +
        " run" +
        (need === 1 ? "" : "s") +
        " from " +
        left +
        " ball" +
        (left === 1 ? "" : "s")
      : s.ended
        ? "India need " + (s.runs + 1) + " runs to win"
        : "Australia batting first · " + left + " balls remaining");
  $("rates").innerHTML =
    '<span class="label">CRR</span><b>' +
    s.runRate.toFixed(2) +
    "</b><em></em>" +
    (s.first && !s.ended
      ? '<span class="label">RRR</span><b>' +
        ((6 * need) / left).toFixed(2) +
        "</b>"
      : '<span class="label">Overs</span><b>' + s.overs + " / 20</b>");
  const legal = s.recent.filter((x) => !["Nb", "Wd"].includes(x)).length;
  $("over").innerHTML =
    '<span class="label">This over</span>' +
    s.recent.map(chip).join("") +
    chip(null).repeat(6 - legal);
  if ($("innings").options.length !== s.innings + 1) {
    const previous = $("innings").value;
    $("innings").innerHTML =
      '<option value="current">Current innings</option><option value="1">Australia</option>' +
      (s.first ? '<option value="2">India</option>' : "");
    $("innings").value = previous === "2" && !s.first ? "current" : previous;
  }
  renderRows();
  if (tab === "card") card();
  if (tab === "stats") stats();
  renderPick();
}
function renderRows() {
  if (!data || tab !== "feed") return;
  const inn = Number($("innings").value) || data.score.innings;
  const balls = data.balls
    .filter(
      (e) =>
        e.innings === inn && (!only || ["4", "6", "W"].includes(e.outcome)),
    )
    .reverse();
  let html = "";
  for (const e of balls.slice(0, limit)) {
    if (!only && e.overComplete)
      html +=
        '<div class="endover"><b>End of over ' +
        e.over +
        "</b><span>" +
        e.overRuns +
        " runs &nbsp; · &nbsp; " +
        e.team +
        " " +
        e.totalRuns +
        "/" +
        e.wickets +
        "</span></div>";
    html +=
      '<article class="delivery"><strong>' +
      e.label +
      "</strong>" +
      chip(e.outcome) +
      '<div><div class="rowtop"><span>' +
      esc(e.bowler) +
      " to " +
      esc(e.batter) +
      "</span><small>" +
      time(e.timestamp) +
      "</small></div><p>" +
      esc(e.commentary) +
      "</p></div></article>";
  }
  $("rows").innerHTML =
    html ||
    '<p class="empty">No ' +
      (only ? "boundaries or wickets" : "deliveries") +
      " yet.</p>";
  $("more").hidden = balls.length <= limit;
}
function table(head, rows) {
  return (
    "<table><thead><tr>" +
    head.map((x) => "<th>" + x + "</th>").join("") +
    "</tr></thead><tbody>" +
    rows
      .map(
        (row) =>
          "<tr>" + row.map((x) => "<td>" + x + "</td>").join("") + "</tr>",
      )
      .join("") +
    "</tbody></table>"
  );
}
function card() {
  const open = $("card").querySelector("details")?.open;
  function innings(t) {
    return (
      "<h2>" +
      names[t.team] +
      " · " +
      t.runs +
      "/" +
      t.wickets +
      " (" +
      t.overs +
      ")</h2>" +
      table(
        ["Batting", "R", "B", "4s", "6s", "SR"],
        Object.entries(t.batting).map(([n, v]) => [
          n + "<small>" + (v.out ? "Out" : "Not out") + "</small>",
          v.runs,
          v.balls,
          v.fours,
          v.sixes,
          v.balls ? ((v.runs * 100) / v.balls).toFixed(1) : "–",
        ]),
      ) +
      "<p>Extras <b>" +
      t.extras +
      "</b></p>" +
      table(
        ["Bowling", "O", "R", "W", "Econ"],
        Object.entries(t.bowling).map(([n, v]) => [
          n,
          Math.floor(v.balls / 6) + "." + (v.balls % 6),
          v.runs,
          v.wickets,
          v.balls ? ((v.runs * 6) / v.balls).toFixed(2) : "–",
        ]),
      )
    );
  }
  const s = data.score;
  $("card").innerHTML =
    innings(s) +
    (s.first
      ? "<details " +
        (open ? "open" : "") +
        "><summary>First innings · Australia</summary>" +
        innings(s.first) +
        "</details>"
      : "");
}
function stats() {
  const s = data.score,
    h = data.summary;
  function graph(t) {
    const max = Math.max(1, ...t.overRuns);
    return (
      "<h3>" +
      names[t.team] +
      ' · Runs per over</h3><div class="chart">' +
      Array.from(
        { length: 20 },
        (_, i) =>
          '<div class="column">' +
          (t.overRuns[i] ?? "") +
          '<div style="height:' +
          ((t.overRuns[i] || 0) * 70) / max +
          '%"></div>' +
          (i + 1) +
          "</div>",
      ).join("") +
      "</div>"
    );
  }
  $("stats").innerHTML =
    "<h2>Scoring trend</h2>" +
    graph(s) +
    (s.first ? graph(s.first) : "") +
    (h
      ? "<h3>" +
        icon("sparkles") +
        " " +
        names[h.team] +
        " innings recap · Match " +
        h.game +
        "</h3><ul>" +
        h.highlights.map((t) => "<li>" + esc(t) + "</li>").join("") +
        "</ul>"
      : "");
}
function selectTab(t) {
  tab = t;
  for (const b of all("[data-tab]")) {
    const active = b.dataset.tab === tab;
    b.classList.toggle("active", active);
    b.setAttribute("aria-pressed", active);
    $(b.dataset.tab).hidden = !active && b.dataset.tab !== "fans";
  }
  document.querySelector(".layout").classList.toggle("fanzone", tab === "fans");
  if (data) render();
}
all("[data-tab]").forEach((b) => (b.onclick = () => selectTab(b.dataset.tab)));
matchMedia("(max-width:820px)").onchange = (e) => {
  if (!e.matches && tab === "fans") selectTab("feed");
};
$("home").onclick = () => {
  selectTab("feed");
  scrollTo(0, 0);
};
$("highlights").onclick = () => {
  only = !only;
  $("highlights").setAttribute("aria-pressed", only);
  limit = 18;
  renderRows();
};
$("innings").onchange = () => {
  limit = 18;
  renderRows();
};
$("more").onclick = () => {
  limit += 24;
  renderRows();
};
async function refreshPicks() {
  const who = auth?.user.id;
  if (!who) return;
  try {
    const result = await api(base + "/predictions");
    if (who === auth?.user.id) {
      picks = result.predictions;
      renderPick();
    }
  } catch {}
}
function renderPick() {
  if (!data) return;
  const n = data.nextPrediction,
    g = n?.game ?? data.score.game,
    key = JSON.stringify([g, n]);
  if (pickKey !== key) {
    choice = "";
    pickKey = key;
  }
  const done =
    n &&
    picks.find(
      (p) => p.game === g && p.innings === n.innings && p.over === n.over,
    );
  $("question").innerHTML = n
    ? "How many runs in <strong>over " +
      n.over +
      "</strong>" +
      (g !== data.score.game
        ? " of the next match"
        : n.innings !== data.score.innings
          ? " for India"
          : "") +
      "?"
    : "Predictions reopen in the next match.";
  for (const b of all("[data-bucket]")) {
    b.disabled = !!done || !n;
    b.setAttribute(
      "aria-pressed",
      b.dataset.bucket === (done?.bucket || choice),
    );
  }
  $("predict").disabled = !!done || !n;
  $("predict").innerHTML = done
    ? icon("check") + "Prediction locked"
    : !n
      ? "Over locked"
      : "Lock prediction";
  const last = picks.find((p) => p.points != null);
  $("myPoints").hidden = !last;
  if (last)
    $("myPoints").textContent =
      "Last pick · Over " +
      last.over +
      " · " +
      last.actual +
      " runs · +" +
      last.points +
      " pts";
}
all("[data-bucket]").forEach(
  (b) =>
    (b.onclick = () => {
      choice = b.dataset.bucket;
      renderPick();
    }),
);
$("predict").onclick = async () => {
  if (!auth) return openDialog("account");
  if (!choice) return toast("Select a run range first.");
  const pick = {
    game: data.score.game,
    ...data.nextPrediction,
    bucket: choice,
  };
  $("predict").disabled = true;
  try {
    await api(base + "/predictions", pick);
    toast("Prediction locked for over " + pick.over);
  } catch (e) {
    toast(e.message);
  }
  await refreshPicks();
  renderPick();
};
function messages() {
  if (!data) return;
  const el = $("messages"),
    bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 45;
  el.innerHTML =
    data.chat
      .map(
        (m) =>
          '<div class="message"><span class="avatar">' +
          esc(m.name[0].toUpperCase()) +
          "</span><div><b>" +
          esc(m.name) +
          "</b><small>" +
          time(m.timestamp) +
          "</small><p>" +
          esc(m.text) +
          "</p></div></div>",
      )
      .join("") ||
    '<div class="empty">No messages yet. Start the conversation.</div>';
  if (bottom) el.scrollTop = el.scrollHeight;
}
function addMessage(m) {
  if (!data.chat.some((t) => t.id === m.id)) {
    data.chat = [...data.chat, m].sort((a, b) => a.id - b.id).slice(-60);
    messages();
  }
}
$("chatForm").onsubmit = async (ev) => {
  ev.preventDefault();
  if (!auth) return openDialog("account");
  const input = $("chatText"),
    text = input.value.trim();
  if (!text || input.disabled) return;
  input.disabled = true;
  try {
    addMessage(await api(base + "/chat", { text }));
    input.value = "";
  } catch (e) {
    toast(e.message);
  } finally {
    input.disabled = false;
    input.focus();
  }
};
function setAccount(value) {
  auth = value;
  save("account", auth);
  picks = [];
  $("account").innerHTML =
    icon("user-round") +
    (auth ? esc(auth.user.name.split(" ")[0].slice(0, 10)) : "Sign in");
  renderPick();
  refreshPicks();
}
function account() {
  if (auth) {
    $("title").textContent = auth.user.name;
    $("content").innerHTML =
      "<p>" +
      esc(auth.user.email) +
      " · " +
      esc(auth.user.role) +
      "</p>" +
      (auth.user.role === "admin"
        ? '<button id="next" class="secondary">Simulate one delivery</button>'
        : "") +
      "<h3>Recent predictions</h3>" +
      (picks
        .slice(0, 5)
        .map(
          (p) =>
            '<div class="pickrow"><span>Match ' +
            p.game +
            " · " +
            (p.innings === 1 ? "AUS" : "IND") +
            " " +
            p.over +
            "</span>" +
            p.bucket +
            "<b>" +
            (p.points == null ? "Pending" : "+" + p.points + " pts") +
            "</b></div>",
        )
        .join("") || "<p>No predictions yet.</p>") +
      '<button id="logout" class="link">' +
      icon("log-out") +
      " Sign out</button>";
    if ($("next"))
      $("next").onclick = async () => {
        try {
          await api(base + "/simulate", {});
          closeDialog();
        } catch (e) {
          $("content").append(e.message);
        }
      };
    $("logout").onclick = async () => {
      try {
        await api("/api/auth/logout", {});
      } catch {}
      setAccount(null);
      closeDialog();
    };
    return;
  }
  $("title").textContent = signup ? "Create your account" : "Sign in";
  $("content").innerHTML =
    '<p>Join fan chat and predict the next over.</p><form id="login">' +
    (signup
      ? '<label>Display name<input required name="name" maxlength="40" autocomplete="nickname"></label>'
      : "") +
    '<label>Email<input name="email" type="email" required autocomplete="email"></label><label>Password<input type="password" name="password" required minlength="6" maxlength="160" placeholder="At least 6 characters" autocomplete="' +
    (signup ? "new" : "current") +
    '-password"></label><p class="error" role="alert" id="authError"></p><button class="primary">' +
    (signup ? "Create account" : "Sign in") +
    '</button></form><button class="link" id="switch">' +
    (signup ? "Already registered? Sign in" : "New here? Create an account") +
    "</button>";
  $("switch").onclick = () => {
    signup = !signup;
    account();
  };
  $("login").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.currentTarget,
      btn = f.querySelector("button");
    btn.disabled = true;
    try {
      setAccount(
        await api(
          "/api/auth/" + (signup ? "signup" : "login"),
          Object.fromEntries(new FormData(f)),
        ),
      );
      closeDialog();
      toast("Signed in. You can now post and predict.");
    } catch (err) {
      if ($("authError")) $("authError").textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  };
}
function leaders() {
  $("title").innerHTML = icon("trophy") + "Leaderboard";
  $("content").innerHTML =
    "<p>Prediction points across all demo matches.</p>" +
    ((data?.leaderboard || [])
      .map(
        (l) =>
          '<div class="pickrow"><b>#' +
          l.rank +
          "</b><span>" +
          esc(l.name) +
          (auth?.user.id === l.userId ? " (you)" : "") +
          "</span><small>" +
          l.correct +
          " exact</small><b>" +
          l.points +
          " pts</b></div>",
      )
      .join("") ||
      '<p class="empty">No predictions yet. Make the first pick!</p>');
}
let questions = [],
  recognition;
function ask() {
  $("title").innerHTML = icon("sparkles") + "Ask the match";
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  $("content").innerHTML =
    '<p>Answers use recorded deliveries in this match.</p><div id="answers"></div><div id="suggestions">' +
    [
      "Who is the top scorer?",
      "What is the score?",
      "How many sixes?",
      "Current run rate?",
    ]
      .map((q) => '<button class="secondary">' + q + "</button>")
      .join("") +
    '</div><form id="askForm" class="qa"><input id="query" placeholder="Ask a question…" aria-label="Ask a question" required maxlength="320" autocomplete="off">' +
    (Speech
      ? '<button type="button" class="icon" title="Voice question" aria-label="Voice question" id="mic">' +
        icon("mic") +
        "</button>"
      : "") +
    '<button class="icon red" aria-label="Ask">' +
    icon("send-horizontal") +
    "</button></form>";
  function draw() {
    const el = $("answers");
    if (!el) return;
    el.innerHTML = questions
      .map(
        ({ q, a, seq, source }) =>
          "<b>" +
          esc(q) +
          "</b><p>" +
          esc(a) +
          (seq
            ? "<small>Through delivery #" +
              seq +
              " · " +
              (source === "model" ? "AI + scorecard" : "Scorecard") +
              "</small>"
            : "") +
          "</p>",
      )
      .join("");
    el.scrollTop = el.scrollHeight;
  }
  draw();
  let busy = false;
  $("askForm").onsubmit = async (e) => {
    e.preventDefault();
    const question = $("query").value.trim();
    if (!question || busy) return;
    busy = true;
    const entry = { q: question, a: "Checking the scorecard…" };
    questions.push(entry);
    $("query").value = "";
    draw();
    try {
      const r = await api(base + "/ask", { question });
      Object.assign(entry, { a: r.answer, seq: r.seq, source: r.source });
    } catch (err) {
      entry.a = err.message;
    }
    busy = false;
    draw();
  };
  all("#suggestions button").forEach(
    (b) =>
      (b.onclick = () => {
        $("query").value = b.textContent;
        $("askForm").requestSubmit();
      }),
  );
  if (Speech)
    $("mic").onclick = () => {
      if (recognition) {
        recognition.stop();
        return;
      }
      const r = (recognition = new Speech());
      r.lang = "en-IN";
      $("mic").innerHTML = icon("mic-off");
      r.onresult = (e) => {
        if ($("query")) {
          $("query").value = e.results[0][0].transcript;
          $("askForm").requestSubmit();
        }
      };
      r.onerror = () => {
        if ($("query")) $("query").placeholder = "Mic unavailable. Type here…";
      };
      r.onend = () => {
        recognition = null;
        if ($("mic")) $("mic").innerHTML = icon("mic");
      };
      r.start();
    };
}
function closeDialog() {
  $("dialog").close();
}
function openDialog(kind) {
  modal = kind;
  if (kind === "account") {
    signup = false;
    account();
  }
  if (kind === "ask") ask();
  if (kind === "leaders") leaders();
  if (kind === "scoring") {
    $("title").textContent = "How predictions work";
    $("content").innerHTML =
      '<p>Pick a run range before the first delivery of the next over. A wide or no-ball locks it too. Each fan gets one pick per over.</p><p><b>10 points</b> for the right range, <b>3</b> for the adjacent range, and <b>0</b> otherwise. Extras count. A shortened final over uses the runs actually scored.</p><button class="primary" id="showRank">View leaderboard</button>';
    $("showRank").onclick = () => openDialog("leaders");
  }
  if (!$("dialog").open) $("dialog").showModal();
}
$("dialog").onclose = () => {
  modal = "";
  recognition?.abort();
};
$("close").onclick = closeDialog;
$("account").onclick = () => openDialog("account");
all("[data-open]").forEach(
  (el) => (el.onclick = () => openDialog(el.dataset.open)),
);
function showBell() {
  $("bell").innerHTML = icon(alerts ? "bell-ring" : "bell");
  $("bell").setAttribute("aria-pressed", !!alerts);
}
async function wicket(b) {
  const body =
    b.bowler +
    " removes " +
    b.batter +
    " · " +
    b.team +
    " " +
    b.totalRuns +
    "/" +
    b.wickets;
  try {
    await registration.showNotification("Wicket!", {
      body,
      tag: "ball-" + b.seq,
      icon: "/192.png",
    });
  } catch {
    toast(body);
  }
}
$("bell").onclick = async () => {
  if (alerts) {
    try {
      await (await registration?.pushManager?.getSubscription())?.unsubscribe();
    } catch {}
    alerts = null;
    toast("Wicket alerts off");
  } else {
    if (!("Notification" in window) || !registration)
      return toast(
        "Wicket alerts require HTTPS and browser notification support.",
      );
    if ((await Notification.requestPermission()) !== "granted")
      return toast("Notifications are blocked in this browser.");
    alerts = "local";
    if (data?.pushKey && registration.pushManager) {
      try {
        const key = data.pushKey.replace(/-/g, "+").replace(/_/g, "/");
        const applicationServerKey = Uint8Array.from(atob(key), (c) =>
          c.charCodeAt(0),
        );
        const sub = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey,
        });
        await api(base + "/subscribe", sub.toJSON());
        alerts = "remote";
      } catch {
        alerts = "local";
      }
    }
    toast(
      alerts === "remote"
        ? "Wicket push notifications enabled"
        : "Wicket alerts enabled while this page is open",
    );
  }
  save("alerts", alerts);
  showBell();
};
if ("serviceWorker" in navigator)
  navigator.serviceWorker
    .register("/sw.js")
    .then(() => navigator.serviceWorker.ready)
    .then((r) => (registration = r))
    .catch(() => {});
showBell();
setAccount(auth);
const cached = get("lastGame");
if (cached) {
  install(cached);
  status(false);
}
connect();
