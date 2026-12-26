import { useEffect, useRef, useState, Fragment } from "react";
import { Icon, Dialog, time } from "./shared";
import { base } from "./hooks";

export function Predictions({ data, session, open, toast }) {
  const { auth, api, picks, refresh } = session;
  const [selection, setSelection] = useState(null);
  const [busy, setBusy] = useState(false);
  const n = data?.nextPrediction,
    game = n?.game ?? data?.score.game;
  const key = [game, n?.innings, n?.over].join("/");
  const choice = selection?.key === key ? selection.bucket : null;
  const done =
    n &&
    picks.find(
      (p) => p.game === game && p.innings === n.innings && p.over === n.over,
    );
  const last = picks.find((p) => p.points != null);
  async function lock() {
    if (!auth) return open("account");
    if (!choice) return toast("Select a run range first.");
    setBusy(true);
    try {
      await api(base + "/predictions", { game, ...n, bucket: choice });
      toast("Prediction locked for over " + n.over);
    } catch (err) {
      toast(err.message);
    } finally {
      await refresh();
      setBusy(false);
    }
  }
  return (
    <section className="panel prediction">
      <div className="panelhead">
        <h2>
          <Icon name="target" />
          Predict the over
        </h2>
        <button
          className="icon"
          id="rules"
          title="How points work"
          aria-label="How points work"
          data-open="scoring"
          onClick={() => open("scoring")}
        >
          <Icon name="circle-help" />
        </button>
      </div>
      <p id="question">
        {n ? (
          <>
            How many runs in <strong>over {n.over}</strong>
            {game !== data.score.game
              ? " of the next match"
              : n.innings !== data.score.innings
                ? " for India"
                : ""}
            ?
          </>
        ) : (
          "Waiting for the next over…"
        )}
      </p>
      <div id="buckets" aria-label="Runs in the next over">
        {["0-5", "6-10", "11+"].map((bucket) => (
          <button
            key={bucket}
            data-bucket={bucket}
            disabled={!n || !!done || busy}
            aria-pressed={(done?.bucket || choice) === bucket}
            onClick={() => setSelection({ key, bucket })}
          >
            {bucket.replace("-", "–")}
          </button>
        ))}
      </div>
      <button
        id="predict"
        className="primary"
        onClick={lock}
        disabled={!n || !!done || busy}
      >
        {done ? (
          <>
            <Icon name="check" />
            Prediction locked
          </>
        ) : busy ? (
          "Saving…"
        ) : (
          "Lock prediction"
        )}
      </button>
      {last && (
        <div id="myPoints">
          Last pick · Over {last.over} · {last.actual} runs · +{last.points} pts
        </div>
      )}
    </section>
  );
}
export function Chat({ chat, status, session, apply, toast, open }) {
  const [text, setText] = useState(""),
    [busy, setBusy] = useState(false);
  const messages = useRef(null),
    atEnd = useRef(true);
  useEffect(() => {
    if (atEnd.current)
      messages.current.scrollTop = messages.current.scrollHeight;
  }, [chat]);
  async function send(e) {
    e.preventDefault();
    if (!session.auth) return open("account");
    if (busy || !text.trim()) return;
    setBusy(true);
    try {
      const message = await session.api(base + "/chat", { text: text.trim() });
      atEnd.current = true;
      apply(message);
      setText("");
    } catch (err) {
      toast(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel chat">
      <div className="panelhead">
        <h2>
          <Icon name="message-circle" />
          Fan chat
        </h2>
        <span id="chatStatus">{status}</span>
      </div>
      <div
        id="messages"
        role="log"
        aria-live="polite"
        ref={messages}
        onScroll={(e) => {
          const el = e.currentTarget;
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 45;
        }}
      >
        {chat?.length ? (
          chat.map((m) => (
            <div key={m.id} className="message">
              <span className="avatar">{m.name[0]?.toUpperCase()}</span>
              <div>
                <b>{m.name}</b>
                <small>{time(m.timestamp)}</small>
                <p>{m.text}</p>
              </div>
            </div>
          ))
        ) : (
          <div className="empty">No messages yet. Start the conversation.</div>
        )}
      </div>
      <form id="chatForm" onSubmit={send}>
        <input
          id="chatText"
          aria-label="Message"
          placeholder="Say something…"
          required
          maxLength={300}
          autoComplete="off"
          value={text}
          readOnly={busy}
          onChange={(e) => setText(e.target.value)}
        />
        <button disabled={busy} className="icon red" aria-label="Send message">
          <Icon name="send-horizontal" />
        </button>
      </form>
    </section>
  );
}
export function Account({ session, close, toast }) {
  const [signup, setSignup] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const { auth, api, picks, setAuth } = session;
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const body = Object.fromEntries(new FormData(e.currentTarget));
      setAuth(await api("/api/auth/" + (signup ? "signup" : "login"), body));
      close();
      toast("Signed in. You can now post and predict.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    try {
      await api("/api/auth/logout", {});
    } catch {
      toast("Signed out on this device. Server session could not be revoked.");
    }
    setAuth(null);
    close();
  }
  async function next() {
    try {
      await api(base + "/simulate", {});
      close();
    } catch (err) {
      setError(err.message);
    }
  }
  return (
    <Dialog
      title={auth?.user.name || (signup ? "Create your account" : "Sign in")}
      close={close}
    >
      {auth ? (
        <>
          <p>
            {auth.user.email} · {auth.user.role}
          </p>
          {auth.user.role === "admin" && (
            <button id="next" className="secondary" onClick={next}>
              Simulate one delivery
            </button>
          )}
          <h3>Recent predictions</h3>
          {picks.length ? (
            picks.slice(0, 5).map((p) => (
              <div
                className="pickrow"
                key={[p.game, p.innings, p.over].join("/")}
              >
                <span>
                  Match {p.game} · {p.innings === 1 ? "AUS" : "IND"} {p.over}
                </span>
                {p.bucket}
                <b>{p.points == null ? "Pending" : "+" + p.points + " pts"}</b>
              </div>
            ))
          ) : (
            <p>No predictions yet.</p>
          )}
          <button id="logout" className="link" onClick={logout}>
            <Icon name="log-out" />
            Sign out
          </button>
        </>
      ) : (
        <>
          <p>Join fan chat and predict the next over.</p>
          <form id="login" onSubmit={submit}>
            {signup && (
              <label>
                Display name
                <input
                  required
                  name="name"
                  maxLength={40}
                  autoComplete="nickname"
                />
              </label>
            )}
            <label>
              Email
              <input name="email" type="email" required autoComplete="email" />
            </label>
            <label>
              Password
              <input
                type="password"
                name="password"
                required
                minLength={6}
                maxLength={160}
                placeholder="At least 6 characters"
                autoComplete={signup ? "new-password" : "current-password"}
              />
            </label>
            <button className="primary" disabled={busy}>
              {signup ? "Create account" : "Sign in"}
            </button>
          </form>
          <button
            id="switch"
            className="link"
            disabled={busy}
            onClick={() => {
              setSignup(!signup);
              setError("");
            }}
          >
            {signup
              ? "Already registered? Sign in"
              : "New here? Create an account"}
          </button>
        </>
      )}
      {error && (
        <p className="error" role="alert" id="authError">
          {error}
        </p>
      )}
    </Dialog>
  );
}
export function Leaders({ leaders, auth, close }) {
  return (
    <Dialog
      close={close}
      title={
        <>
          <Icon name="trophy" />
          Leaderboard
        </>
      }
    >
      <p>Prediction points across all demo matches.</p>
      {leaders?.length ? (
        leaders.map((l) => (
          <div className="pickrow" key={l.userId}>
            <b>#{l.rank}</b>
            <span>
              {l.name}
              {auth?.user.id === l.userId ? " (you)" : ""}
            </span>
            <small>{l.correct} exact</small>
            <b>{l.points} pts</b>
          </div>
        ))
      ) : (
        <p className="empty">No predictions yet. Make the first pick!</p>
      )}
    </Dialog>
  );
}
export function Scoring({ close, open }) {
  return (
    <Dialog title="How predictions work" close={close}>
      <p>
        Pick a run range before the first delivery of the next over. A wide or
        no-ball locks it too. Each fan gets one pick per over.
      </p>
      <p>
        <b>10 points</b> for the right range, <b>3</b> for the adjacent range,
        and <b>0</b> otherwise. Extras count. A shortened final over uses the
        runs actually scored.
      </p>
      <button className="primary" id="showRank" onClick={() => open("leaders")}>
        View leaderboard
      </button>
    </Dialog>
  );
}
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
export function Ask({ api, close, questions, setQuestions }) {
  const [text, setText] = useState(""),
    [listening, setListening] = useState(false),
    [hint, setHint] = useState("Ask a question…");
  const history = useRef(null),
    mic = useRef(null);
  const busy = !!questions.at(-1)?.pending;
  useEffect(() => {
    const el = history.current;
    el.scrollTop = el.scrollHeight;
  }, [questions]);
  useEffect(
    () => () => {
      if (mic.current) {
        mic.current.onresult = null;
        mic.current.abort();
      }
    },
    [],
  );
  async function ask(q) {
    const question = q.trim();
    if (!question || busy) return;
    const entry = {
      question,
      pending: true,
      answer: "Checking the scorecard…",
    };
    setQuestions((prev) => [...prev, entry]);
    setText("");
    let result;
    try {
      result = await api(base + "/ask", { question });
    } catch (err) {
      result = { answer: err.message };
    }
    setQuestions((prev) =>
      prev.map((r) => (r === entry ? { question, ...result } : r)),
    );
  }
  function listen() {
    if (mic.current) {
      mic.current.stop();
      return;
    }
    const r = (mic.current = new Speech());
    r.lang = "en-IN";
    r.onresult = (e) => ask(e.results[0][0].transcript);
    r.onerror = () => setHint("Mic unavailable. Type here…");
    r.onend = () => {
      mic.current = null;
      setListening(false);
    };
    try {
      r.start();
      setListening(true);
    } catch {
      mic.current = null;
      setHint("Mic unavailable. Type here…");
    }
  }
  return (
    <Dialog
      close={close}
      title={
        <>
          <Icon name="sparkles" />
          Ask the match
        </>
      }
    >
      <p>Answers use recorded deliveries in this match.</p>
      <div id="answers" ref={history} aria-live="polite">
        {questions.map(({ question, answer, seq, source }, i) => (
          <Fragment key={i}>
            <b>{question}</b>
            <p>
              {answer}
              {seq && (
                <small>
                  Through delivery #{seq} ·{" "}
                  {source === "model" ? "AI + scorecard" : "Scorecard"}
                </small>
              )}
            </p>
          </Fragment>
        ))}
      </div>
      <div id="suggestions">
        {[
          "Who is the top scorer?",
          "What is the score?",
          "How many sixes?",
          "Current run rate?",
        ].map((q) => (
          <button
            className="secondary"
            key={q}
            disabled={busy}
            onClick={() => ask(q)}
          >
            {q}
          </button>
        ))}
      </div>
      <form
        id="askForm"
        className="qa"
        onSubmit={(e) => {
          e.preventDefault();
          ask(text);
        }}
      >
        <input
          id="query"
          placeholder={hint}
          aria-label="Ask a question"
          required
          maxLength={320}
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {Speech && (
          <button
            type="button"
            className="icon"
            title="Voice question"
            aria-label="Voice question"
            id="mic"
            onClick={listen}
          >
            <Icon name={listening ? "mic-off" : "mic"} />
          </button>
        )}
        <button className="icon red" aria-label="Ask" disabled={busy}>
          <Icon name="send-horizontal" />
        </button>
      </form>
    </Dialog>
  );
}
