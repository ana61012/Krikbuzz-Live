import { useCallback, useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import { useLiveMatch, useSession, useNotifications } from "./hooks";
import { Scoreboard, MatchCentre } from "./Match";
import { Icon, time } from "./shared";
import { Predictions, Chat, Ask, Account, Leaders, Scoring } from "./Fans";
import { Replay, sharedClip } from "./Replay";

function Header({ auth, open, alerts, bell, home }) {
  return (
    <header>
      <div className="wrap bar">
        <a className="brand" href="/" aria-label="Krikbuzz Live home">
          <img src="/logo.svg" alt="" width="38" height="38" />
          Krikbuzz<span>Live</span>
        </a>
        <nav aria-label="Main">
          <button
            id="home"
            className="active"
            aria-current="page"
            onClick={home}
          >
            <Icon name="radio" />
            Match centre
          </button>
          <button data-open="leaders" onClick={() => open("leaders")}>
            <Icon name="trophy" />
            Leaderboard
          </button>
          <button data-open="ask" onClick={() => open("ask")}>
            <Icon name="sparkles" />
            Ask the match
          </button>
        </nav>
        <div className="actions">
          <button
            className="icon"
            id="bell"
            aria-label="Wicket alerts"
            title="Wicket alerts"
            aria-pressed={!!alerts}
            onClick={bell}
          >
            <Icon name={alerts ? "bell-ring" : "bell"} />
          </button>
          <button className="dark" id="account" onClick={() => open("account")}>
            <Icon name="user-round" />
            {auth ? auth.user.name.split(" ")[0].slice(0, 10) : "Sign in"}
          </button>
        </div>
      </div>
    </header>
  );
}

function App() {
  const [tab, setTab] = useState("feed"),
    [modal, open] = useState(null),
    [questions, setQuestions] = useState([]);
  const [notice, setNotice] = useState(""),
    timer = useRef();
  const toast = useCallback((text) => {
    clearTimeout(timer.current);
    setNotice(text);
    timer.current = setTimeout(() => setNotice(""), 4000);
  }, []);
  const session = useSession();
  const { alerts, toggle, onWicket } = useNotifications(session.api, toast);
  const { data, status, missed, setMissed, apply } = useLiveMatch(
    session.refresh,
    onWicket,
  );
  const online = status === "Live";
  const [incoming, setIncoming] = useState(sharedClip);
  const [view, setView] = useState(null);
  function showReplay(shared = null) {
    if (!data) return;
    setView({ anchor: data.seq, balls: data.balls, missed, online, shared });
    open("replay");
  }
  function close() {
    if (modal === "replay") {
      if (sharedClip())
        history.replaceState(null, "", location.pathname + location.search);
      setView(null);
    }
    open(null);
  }
  useEffect(() => {
    const mq = matchMedia("(max-width:820px)");
    const resize = () => {
      if (!mq.matches) setTab((t) => (t === "fans" ? "feed" : t));
    };
    const hash = () => setIncoming(sharedClip());
    mq.addEventListener("change", resize);
    window.addEventListener("hashchange", hash);
    return () => {
      clearTimeout(timer.current);
      mq.removeEventListener("change", resize);
      window.removeEventListener("hashchange", hash);
    };
  }, []);
  useEffect(() => {
    if (
      incoming &&
      data &&
      status !== "Connecting" &&
      (online || !navigator.onLine)
    ) {
      showReplay(incoming);
      setIncoming(null);
    }
  }, [incoming, online, status, data]);
  return (
    <>
      <a className="skip" href="#main">
        Skip to match
      </a>
      <Header
        auth={session.auth}
        open={open}
        alerts={alerts}
        bell={() => toggle(data?.pushKey)}
        home={() => {
          setTab("feed");
          scrollTo(0, 0);
        }}
      />
      <main className="wrap" id="main">
        {status === "Offline" && (
          <p id="connection" role="status">
            {data
              ? "Offline · Last saved score from " +
                time(data.balls.at(-1).timestamp) +
                ". Reconnecting…"
              : "Unable to load this match. Retrying…"}
          </p>
        )}
        <Scoreboard
          data={data}
          status={status}
          missed={missed}
          openReplay={() => showReplay()}
        />
        {missed && (
          <div id="welcomeBack">
            <button id="openMissed" onClick={() => showReplay()}>
              <Icon name="rewind" />
              <span id="missedLabel">
                You missed {missed.until - missed.since}{" "}
                {missed.until - missed.since === 1 ? "delivery" : "deliveries"}.
                See what changed
              </span>
              <Icon name="chevron-right" />
            </button>
            <button
              className="icon"
              id="dismissGap"
              aria-label="Dismiss recap"
              onClick={() => setMissed(null)}
            >
              <Icon name="x" />
            </button>
          </div>
        )}
        <div className={"layout" + (tab === "fans" ? " fanzone" : "")}>
          <MatchCentre data={data} tab={tab} setTab={setTab} />
          <aside id="fans">
            <Predictions
              data={data}
              session={session}
              open={open}
              toast={toast}
            />
            <Chat
              chat={data?.chat}
              status={status}
              session={session}
              open={open}
              apply={apply}
              toast={toast}
            />
          </aside>
        </div>
        <footer>
          Krikbuzz Live <span>Simulated T20 match</span>
          <button data-open="ask" onClick={() => open("ask")}>
            <Icon name="sparkles" />
            Ask the match
          </button>
        </footer>
      </main>
      {modal === "account" && (
        <Account session={session} close={close} toast={toast} />
      )}
      {modal === "ask" && (
        <Ask
          api={session.api}
          questions={questions}
          setQuestions={setQuestions}
          close={close}
        />
      )}
      {modal === "scoring" && <Scoring open={open} close={close} />}
      {modal === "leaders" && (
        <Leaders
          leaders={data?.leaderboard}
          auth={session.auth}
          close={close}
        />
      )}
      {modal === "replay" && view && (
        <Replay
          key={view.shared?.until}
          view={view}
          api={session.api}
          close={close}
          online={online}
          seq={data.seq}
          setMissed={setMissed}
        />
      )}
      <div id="toast" role="status" hidden={!notice}>
        {notice}
      </div>
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
