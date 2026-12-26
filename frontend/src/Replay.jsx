import { Fragment, useState, useRef, useEffect } from "react";
import { buildRecap, narration, pressure } from "../../web/recap.js";
import { base } from "./hooks";
import { Chip, Icon, Dialog } from "./shared";

export function sharedClip() {
  const match = location.hash.match(/^#replay=(\d{1,12})-(\d{1,12})$/);
  if (match && +match[2] > +match[1] && +match[2] - match[1] <= 60)
    return { since: +match[1], until: +match[2] };
  return null;
}
function Segment({ g }) {
  return (
    <>
      <div className="teamChange">
        <span>{g.team}</span>
        <div>
          {g.start}/{g.down}
          <span aria-label=" to "> → </span>
          <b>
            {g.end.totalRuns}/{g.end.wickets}
          </b>
        </div>
        <small>
          Match {g.game} · {g.end.overs} ov
        </small>
      </div>
      {g.required && (
        <div className="required">
          Required run rate{" "}
          <b>
            {g.required.before} → {g.required.after}
          </b>
        </div>
      )}
    </>
  );
}
function Playback({ clip, hi, setHi, notify }) {
  const { rows, recap, offline } = clip;
  const [idx, setIdx] = useState(rows.length - 1),
    [playing, setPlaying] = useState(false),
    [speaking, setSpeaking] = useState(false);
  const voice = useRef(null);
  const b = rows[idx],
    body = narration(recap, hi);
  const hasSpeech =
    "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
  useEffect(() => {
    if (!playing) return;
    if (idx >= rows.length - 1) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => setIdx(idx + 1), 1000);
    return () => clearTimeout(timer);
  }, [idx, playing, rows.length]);
  function stopVoice() {
    if (voice.current) {
      voice.current = null;
      speechSynthesis.cancel();
    }
    setSpeaking(false);
  }
  useEffect(
    () => () => {
      if (voice.current) {
        voice.current = null;
        speechSynthesis.cancel();
      }
    },
    [],
  );
  function seek(index) {
    stopVoice();
    setPlaying(false);
    setIdx(index);
  }
  function toggle() {
    stopVoice();
    if (!playing && idx === rows.length - 1) setIdx(0);
    setPlaying(!playing);
  }
  function speak() {
    setPlaying(false);
    if (speaking) return stopVoice();
    const list = speechSynthesis.getVoices(),
      lang = hi ? "hi" : "en";
    const match =
      list.find((v) => v.lang === lang + "-IN") ||
      list.find((v) => v.lang.startsWith(lang));
    if (!match && list.length)
      return notify(
        "No " +
          (hi ? "Hindi" : "English") +
          " voice is installed. The text recap is still available.",
      );
    const u = (voice.current = new SpeechSynthesisUtterance(body));
    u.lang = lang + "-IN";
    if (match) u.voice = match;
    u.onerror = u.onend = (e) => {
      if (u !== voice.current) return;
      voice.current = null;
      setSpeaking(false);
      if (e.type === "error")
        notify("Voice playback unavailable on this device.");
    };
    setSpeaking(true);
    notify("");
    speechSynthesis.speak(u);
  }
  return (
    <>
      <div className="recapScore">
        {recap.segments.map((g) => (
          <Segment g={g} key={g.end.seq} />
        ))}
        <div id="storyLine" lang={hi ? "hi-IN" : "en-IN"}>
          {body}
        </div>
        <div className="voiceRow">
          {hasSpeech && (
            <button id="listen" onClick={speak}>
              <Icon name={speaking ? "pause" : "audio"} />
              {speaking ? "Stop" : "Listen"}
            </button>
          )}
          <button
            id="language"
            aria-label="Change recap language"
            onClick={() => {
              stopVoice();
              setPlaying(false);
              setHi(!hi);
              notify("");
            }}
          >
            {hi ? "English" : "हिन्दी"}
          </button>
        </div>
      </div>
      {recap.settled.length > 0 && (
        <div className="rewards">
          <Icon name="trophy" />
          <b>+{recap.points} pts</b>
          <span>
            {recap.settled.map((p, i) => (
              <Fragment key={p.seq}>
                {i > 0 && <br />}
                {p.team} over {p.over} · Picked {p.bucket} · Scored {p.actual}
              </Fragment>
            ))}
          </span>
        </div>
      )}
      {offline && (
        <small className="offlineClip">
          Saved replay · Personal picks unavailable
        </small>
      )}
      <div className="clipHead">
        <h3>Key moments</h3>
        <span>
          {rows.length} {rows.length === 1 ? "delivery" : "deliveries"}
        </span>
      </div>
      <div id="moments">
        {recap.moments.map(({ index, b }) => (
          <button
            key={b.seq}
            data-index={index}
            aria-pressed={idx === index}
            onClick={() => seek(index)}
          >
            <b>{b.label}</b>
            <Chip value={b.outcome} />
            <span>{b.commentary}</span>
            <Icon name="chevron-right" />
          </button>
        ))}
      </div>
      <div id="playback">
        <div className="scrubHead">
          <button
            className="icon"
            id="play"
            aria-label={playing ? "Pause replay" : "Play replay"}
            onClick={toggle}
            disabled={rows.length === 1}
          >
            <Icon name={playing ? "pause" : "play"} />
          </button>
          <span id="frame">
            Ball {idx + 1} of {rows.length} · {b.label}
          </span>
          <strong id="frameScore">
            {b.team} {b.totalRuns}/{b.wickets}
          </strong>
        </div>
        <div className="track">
          <div className="bars" aria-hidden="true">
            {rows.map((e, i) => (
              <i
                key={e.seq}
                data-outcome={e.outcome}
                className={i === idx ? "now" : i > idx ? "future" : ""}
                style={{
                  height:
                    (e.wicket ? 98 : Math.min(98, 14 + e.runs * 14)) + "%",
                }}
              />
            ))}
          </div>
          <input
            aria-label="Replay delivery"
            id="scrub"
            type="range"
            min="0"
            max={rows.length - 1}
            step="1"
            value={idx}
            disabled={rows.length === 1}
            aria-valuetext={
              "Delivery " +
              (idx + 1) +
              " of " +
              rows.length +
              ", " +
              b.commentary
            }
            onChange={(e) => seek(+e.target.value)}
          />
        </div>
        <div id="playText">
          <b>
            {b.bowler} to {b.batter}
          </b>
          <br />
          {b.commentary} {pressure(b)}
        </div>
      </div>
    </>
  );
}
export function Replay({ view, api, close, online, seq, setMissed }) {
  const [mode, setMode] = useState(
    view.shared ? "shared" : view.missed ? "missed" : "12",
  );
  const [pageEnd, setPageEnd] = useState(null);
  const [hi, setHi] = useState(false);
  const [message, notify] = useState(""),
    [link, setLink] = useState("");
  const [clip, setClip] = useState(null);
  const range = view[mode] || {
    since: Math.max(0, view.anchor - Number(mode)),
    until: view.anchor,
  };
  const end = pageEnd ?? range.until,
    start = Math.max(range.since, end - 60);
  const id = start + "-" + end;
  const modes = [
    ["12", "Last 12"],
    ["30", "Last 30"],
    ["60", "Last 60"],
  ];
  if (view.missed) modes.unshift(["missed", "While away"]);
  if (view.shared) modes.unshift(["shared", "Shared replay"]);
  const delta = Math.max(0, seq - view.anchor);
  useEffect(() => {
    let current = true;
    async function load() {
      notify("");
      setLink("");
      setClip(null);
      let rows,
        settled = [],
        offline = false;
      try {
        if (!view.online) throw Error("Cached");
        const r = await api(base + "/replay?since=" + start + "&until=" + end);
        rows = r.balls;
        settled = r.settled;
      } catch {
        offline = true;
        rows = view.balls.filter((b) => b.seq > start && b.seq <= end);
      }
      if (!current) return;
      try {
        if (rows.length !== end - start) throw Error("Incomplete");
        const recap = buildRecap(rows, settled);
        setClip({ id, rows, recap, offline });
        if (mode === "missed" && start === range.since)
          setMissed((prev) => (prev?.until === range.until ? null : prev));
      } catch {
        setClip({ id, error: true });
      }
    }
    load();
    return () => {
      current = false;
    };
  }, [start, end, mode, view, api, setMissed]);
  async function copy() {
    const url = location.origin + "/#replay=" + id;
    try {
      await navigator.clipboard.writeText(url);
      notify("Replay link copied. Your predictions stay private.");
    } catch {
      setLink(url);
    }
  }
  return (
    <Dialog
      title={
        <>
          <Icon name="rewind" />
          Catch me up
        </>
      }
      close={close}
      replay
    >
      <div id="windows" aria-label="Replay window">
        {modes.map(([key, label]) => (
          <button
            key={key}
            data-window={key}
            aria-pressed={mode === key}
            onClick={() => {
              setPageEnd(null);
              setMode(key);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div id="story">
        {range.until - range.since > 60 && (
          <div id="clipPages">
            <button
              id="older"
              disabled={start <= range.since}
              onClick={() => setPageEnd(start)}
            >
              ← Earlier
            </button>
            <small>
              {start - range.since + 1}–{end - range.since} of{" "}
              {range.until - range.since}
            </small>
            <button
              id="newer"
              disabled={end >= range.until}
              onClick={() => setPageEnd(Math.min(end + 60, range.until))}
            >
              Later →
            </button>
          </div>
        )}
        {clip?.id !== id ? (
          <p className="empty">Finding the key moments…</p>
        ) : clip.error ? (
          <p className="empty">
            These deliveries are unavailable. Check your connection or try a
            recent replay.
          </p>
        ) : (
          <Playback
            key={id}
            clip={clip}
            hi={hi}
            setHi={setHi}
            notify={notify}
          />
        )}
      </div>
      <div className="replayFoot">
        <button
          id="shareReplay"
          disabled={!clip?.rows || clip.id !== id}
          onClick={copy}
        >
          <Icon name="link" />
          Copy replay link
        </button>
        <button id="backLive" className="dark" onClick={close}>
          {online
            ? "Back to live" + (delta ? " · +" + delta : "")
            : "Back to score"}
        </button>
      </div>
      <div id="replayStatus" role="status">
        {link ? (
          <input
            readOnly
            autoFocus
            onFocus={(e) => e.target.select()}
            aria-label="Replay link"
            value={link}
          />
        ) : (
          message
        )}
      </div>
    </Dialog>
  );
}
