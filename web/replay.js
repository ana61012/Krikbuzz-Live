"use strict";
(() => {
  const panel = $("replay");
  let missed = null,
    away = null,
    anchor,
    view,
    active,
    idx = 0,
    timer,
    generation = 0,
    voice,
    hi = false,
    mode,
    incoming;
  const key = "krikbuzz:away";
  const plural = (n) => (n === 1 ? "delivery" : "deliveries");
  try {
    away = Number(sessionStorage.getItem(key)) || null;
  } catch {}
  function leave() {
    if (data && away == null) away = data.seq;
    try {
      if (away != null) sessionStorage.setItem(key, String(away));
    } catch {}
  }
  function remember(from, to) {
    if (!from || from >= to || document.hidden) return;
    // A new, separate absence must not count deliveries already watched.
    missed = {
      since:
        missed && from <= missed.until ? Math.min(from, missed.since) : from,
      until: to,
    };
    const n = missed.until - missed.since;
    $("missedCount").textContent = n;
    $("missedCount").hidden = false;
    $("missedLabel").textContent =
      "You missed " + n + " " + plural(n) + ". See what changed";
    $("welcomeBack").hidden = false;
  }
  function clearMissed() {
    missed = null;
    $("welcomeBack").hidden = true;
    $("missedCount").hidden = true;
  }
  function returned() {
    if (!data || document.hidden) return;
    if (away != null && online) {
      remember(away, data.seq);
      away = null;
      try {
        sessionStorage.removeItem(key);
      } catch {}
    }
  }
  function changed() {
    if (!data) return;
    $("rewind").disabled = false;
    if (document.hidden) leave();
    if (!panel.open || !active) return;
    const n = Math.max(0, data.seq - anchor);
    $("backLive").textContent = online
      ? "Back to live" + (n ? " · +" + n : "")
      : "Back to score";
  }
  document.addEventListener("visibilitychange", () =>
    document.hidden ? leave() : returned(),
  );
  window.addEventListener("pagehide", leave);
  window.addEventListener("pageshow", returned);
  window.addEventListener("caught-up", ({ detail: { old, seq } }) => {
    if (document.hidden) {
      if (away == null) away = old || seq;
    } else {
      remember(old, seq);
      returned();
    }
    changed();
    if (incoming) {
      const clip = incoming;
      incoming = null;
      open("shared", clip);
    }
  });
  window.addEventListener("score-advanced", changed);
  window.addEventListener("offline", changed);
  function parseLink() {
    const m = location.hash.match(/^#replay=(\d{1,12})-(\d{1,12})$/);
    if (m && +m[2] > +m[1] && +m[2] - m[1] <= 60)
      return { since: +m[1], until: +m[2] };
  }
  incoming = parseLink();
  window.addEventListener("hashchange", () => {
    const clip = parseLink();
    if (clip && data) open("shared", clip);
  });
  $("dismissGap").onclick = clearMissed;
  $("openMissed").onclick = () => open("missed", missed);
  $("rewind").onclick = () => (missed ? open("missed", missed) : open("12"));
  function open(kind, windowRange) {
    if (!data) return;
    anchor = data.seq;
    view = {
      missed: missed && { ...missed },
      shared: kind === "shared" ? windowRange : null,
    };
    if (!panel.open) panel.showModal();
    select(kind, windowRange?.until);
  }
  function ranges() {
    const entries = [
      ["12", "Last 12"],
      ["30", "Last 30"],
      ["60", "Last 60"],
    ];
    if (view.missed) entries.unshift(["missed", "While away"]);
    if (view.shared) entries.unshift(["shared", "Shared replay"]);
    const focus = $("windows").contains(document.activeElement);
    $("windows").innerHTML = entries
      .map(
        ([v, name]) =>
          '<button aria-pressed="' +
          (v === mode) +
          '" data-window="' +
          v +
          '">' +
          name +
          "</button>",
      )
      .join("");
    if (focus) $("windows").querySelector("[aria-pressed=true]")?.focus();
  }
  $("windows").onclick = (e) => {
    const v = e.target.closest("button")?.dataset.window;
    if (v) select(v);
  };
  async function select(kind, until) {
    stop();
    mode = kind;
    const id = ++generation,
      range = view[kind] || {
        since: Math.max(0, anchor - Number(kind)),
        until: anchor,
      };
    const end = until || range.until;
    const start = Math.max(range.since, end - 60);
    active = { since: start, until: end };
    changed();
    ranges();
    $("replayStatus").textContent = "";
    $("shareReplay").disabled = true;
    $("story").innerHTML = '<p class="empty">Finding the key moments…</p>';
    const cached = data.balls.filter((b) => b.seq > start && b.seq <= end);
    let rows = cached,
      settled = [],
      offline = false;
    try {
      if (!online) throw Error("Offline");
      const result = await api(
        base + "/replay?since=" + start + "&until=" + end,
      );
      rows = result.balls;
      settled = result.settled;
    } catch {
      offline = true;
    }
    if (id !== generation || !panel.open) return;
    if (rows.length !== end - start || !rows.length) {
      $("story").innerHTML =
        '<p class="empty">These deliveries are unavailable. Check your connection or try a recent replay.</p>';
      return;
    }
    const recap = buildRecap(rows, settled);
    active = { since: start, until: end, rows, recap };
    $("shareReplay").disabled = false;
    if (
      mode === "missed" &&
      missed?.until === range.until &&
      start === range.since
    )
      clearMissed();
    const older = start > range.since,
      newer = end < range.until;
    const pager =
      older || newer
        ? '<div id="clipPages"><button id="older" ' +
          (!older ? "disabled" : "") +
          ">← Earlier</button><small>" +
          (start - range.since + 1) +
          "–" +
          (end - range.since) +
          " of " +
          (range.until - range.since) +
          '</small><button id="newer" ' +
          (!newer ? "disabled" : "") +
          ">Later →</button></div>"
        : "";
    $("story").innerHTML =
      pager +
      '<div class="recapScore">' +
      recap.segments.map(segment).join("") +
      '<div id="storyLine"></div><div class="voiceRow"><button id="listen">' +
      icon("audio") +
      'Listen</button><button id="language" aria-label="Change recap language"></button></div></div>' +
      (settled.length
        ? '<div class="rewards">' +
          icon("trophy") +
          "<b>+" +
          recap.points +
          " pts</b><span>" +
          settled
            .map(
              (p) =>
                p.team +
                " over " +
                p.over +
                " · Picked " +
                p.bucket +
                " · Scored " +
                p.actual,
            )
            .join("<br>") +
          "</span></div>"
        : "") +
      (offline
        ? '<small class="offlineClip">Saved replay · Personal picks unavailable</small>'
        : "") +
      '<div class="clipHead"><h3>Key moments</h3><span>' +
      rows.length +
      " " +
      plural(rows.length) +
      "</span></div>" +
      '<div id="moments">' +
      recap.moments
        .map(
          ({ index, b }) =>
            '<button data-index="' +
            index +
            '"><b>' +
            b.label +
            "</b>" +
            chip(b.outcome) +
            "<span>" +
            esc(b.commentary) +
            "</span>" +
            icon("chevron-right") +
            "</button>",
        )
        .join("") +
      "</div>" +
      '<div id="playback"><div class="scrubHead"><button class="icon" id="play"></button><span id="frame"></span><strong id="frameScore"></strong></div>' +
      '<div class="track"><div class="bars" aria-hidden="true">' +
      rows
        .map(
          (b, i) =>
            '<i data-outcome="' +
            b.outcome +
            '" style="height:' +
            (b.wicket ? 98 : Math.min(98, 14 + b.runs * 14)) +
            '%"></i>',
        )
        .join("") +
      "</div>" +
      '<input aria-label="Replay delivery" id="scrub" type="range" min="0" max="' +
      (rows.length - 1) +
      '" step="1"></div><div id="playText"></div></div>';
    if ($("older")) $("older").onclick = () => select(kind, start);
    if ($("newer"))
      $("newer").onclick = () => select(kind, Math.min(end + 60, range.until));
    $("moments").onclick = (e) => {
      const btn = e.target.closest("button");
      if (btn) {
        stop();
        showFrame(Number(btn.dataset.index));
      }
    };
    $("scrub").oninput = (e) => {
      stop();
      showFrame(+e.target.value);
    };
    $("play").onclick = play;
    $("language").onclick = () => {
      stop();
      hi = !hi;
      drawLanguage();
    };
    $("listen").onclick = speak;
    $("listen").hidden = !(
      "speechSynthesis" in window && "SpeechSynthesisUtterance" in window
    );
    drawLanguage();
    showFrame(rows.length - 1);
    drawPlay();
    if (rows.length === 1) {
      $("play").disabled = true;
      $("scrub").disabled = true;
    }
  }
  function segment(g) {
    const e = g.end;
    return (
      '<div class="teamChange"><span>' +
      g.team +
      "</span><div>" +
      g.start +
      "/" +
      g.down +
      '<span aria-label=" to "> → </span><b>' +
      e.totalRuns +
      "/" +
      e.wickets +
      "</b></div><small>Match " +
      g.game +
      " · " +
      e.overs +
      " ov</small></div>" +
      (g.required
        ? '<div class="required">Required run rate <b>' +
          g.required.before +
          " → " +
          g.required.after +
          "</b></div>"
        : "")
    );
  }
  function drawLanguage() {
    $("language").textContent = hi ? "English" : "हिन्दी";
    $("storyLine").lang = hi ? "hi-IN" : "en-IN";
    $("storyLine").textContent = narration(active.recap, hi);
  }
  function showFrame(i) {
    idx = i;
    const e = active.rows[idx];
    $("scrub").value = idx;
    $("scrub").setAttribute(
      "aria-valuetext",
      "Delivery " +
        (idx + 1) +
        " of " +
        active.rows.length +
        ", " +
        e.commentary,
    );
    $("frame").textContent =
      "Ball " + (idx + 1) + " of " + active.rows.length + " · " + e.label;
    $("frameScore").textContent = e.team + " " + e.totalRuns + "/" + e.wickets;
    $("playText").innerHTML =
      "<b>" +
      esc(e.bowler) +
      " to " +
      esc(e.batter) +
      "</b><br>" +
      esc(e.commentary) +
      " " +
      esc(pressure(e));
    all("#moments button").forEach((b) =>
      b.setAttribute("aria-pressed", +b.dataset.index === idx),
    );
    all(".bars i").forEach((bar, j) => {
      bar.classList.toggle("future", j > idx);
      bar.classList.toggle("now", j === idx);
    });
  }
  function drawPlay() {
    if (!$("play")) return;
    $("play").innerHTML = icon(timer ? "pause" : "play");
    $("play").setAttribute(
      "aria-label",
      timer ? "Pause replay" : "Play replay",
    );
  }
  function stop() {
    clearInterval(timer);
    timer = null;
    drawPlay();
    if (voice) {
      voice = null;
      speechSynthesis.cancel();
    }
    if ($("listen")) $("listen").innerHTML = icon("audio") + "Listen";
  }
  function play() {
    const running = !!timer;
    stop();
    if (running) return;
    if (idx === active.rows.length - 1) showFrame(0);
    timer = setInterval(() => {
      showFrame(idx + 1);
      if (idx === active.rows.length - 1) stop();
    }, 1000);
    drawPlay();
  }
  function speak() {
    const speaking = !!voice;
    stop();
    if (speaking) return;
    const list = speechSynthesis.getVoices();
    const lang = hi ? "hi" : "en";
    const match =
      list.find((v) => v.lang === lang + "-IN") ||
      list.find((v) => v.lang.startsWith(lang));
    if (!match && list.length) {
      $("replayStatus").textContent =
        "No " +
        (hi ? "Hindi" : "English") +
        " voice is installed. The text recap is still available.";
      return;
    }
    const u = (voice = new SpeechSynthesisUtterance(
      $("storyLine").textContent,
    ));
    u.lang = lang + "-IN";
    if (match) u.voice = match;
    $("replayStatus").textContent = "";
    $("listen").innerHTML = icon("pause") + "Stop";
    u.onend = u.onerror = (event) => {
      if (u !== voice) return;
      voice = null;
      if (event.type === "error")
        $("replayStatus").textContent =
          "Voice playback unavailable on this device.";
      if ($("listen")) $("listen").innerHTML = icon("audio") + "Listen";
    };
    speechSynthesis.speak(u);
  }
  $("shareReplay").onclick = async () => {
    const link =
      location.origin + "/#replay=" + active.since + "-" + active.until;
    try {
      await navigator.clipboard.writeText(link);
      $("replayStatus").textContent =
        "Replay link copied. Your predictions stay private.";
    } catch {
      $("replayStatus").innerHTML = '<input aria-label="Replay link" readonly>';
      const input = $("replayStatus").firstElementChild;
      input.value = link;
      input.select();
    }
  };
  $("closeReplay").onclick = $("backLive").onclick = () => panel.close();
  panel.addEventListener("close", () => {
    generation++;
    stop();
    active = null;
    if (parseLink())
      history.replaceState(null, "", location.pathname + location.search);
    $("story").replaceChildren();
  });
  changed();
  if (document.hidden) leave();
  if (incoming && online) {
    const clip = incoming;
    incoming = null;
    open("shared", clip);
  }
})();
