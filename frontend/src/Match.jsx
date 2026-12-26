import { useState, Fragment, memo } from "react";
import { Chip, Icon, names, time } from "./shared";

function Team({ team, score }) {
  const current = score.team === team;
  const t = current ? score : score.first;
  return (
    <div className="side">
      <img alt="" src={team === "IND" ? "/in.svg" : "/au.svg"} />
      <div>
        <b>
          {names[team]}
          {current && !score.ended && (
            <svg
              className="bat"
              role="img"
              aria-label="Batting"
              viewBox="0 0 24 24"
            >
              <path d="M3 16L14 5l5 5L8 21Q6 22 3 19T3 16M16 5l5-5 3 3-5 5Z" />
            </svg>
          )}
        </b>
        <div className={"fig" + (t ? "" : " idle")}>
          <strong>{t ? t.runs + "/" + t.wickets : "Yet to bat"}</strong>
          <small>{t ? "(" + t.overs + ")" : ""}</small>
        </div>
      </div>
    </div>
  );
}
function equation(s) {
  if (s.result) return s.result;
  const left = 120 - s.legalBalls,
    need = s.target - s.runs;
  if (s.first)
    return (
      "India need " +
      need +
      " run" +
      (need === 1 ? "" : "s") +
      " from " +
      left +
      " ball" +
      (left === 1 ? "" : "s")
    );
  return s.ended
    ? "India need " + (s.runs + 1) + " runs to win"
    : "Australia batting first · " + left + " balls remaining";
}
export function Scoreboard({ data, status, missed, openReplay }) {
  const s = data?.score;
  const legal = s?.recent.filter((x) => !["Nb", "Wd"].includes(x)).length || 0;
  return (
    <section className="hero" aria-label="Live scoreboard">
      <div className="photo">
        <div className="meta">
          <span id="live" className={status === "Live" ? "" : "off"}>
            {status}
          </span>
          <span>T20 International</span>
          <span className="dot">·</span>Demo match
          <span className="venue">
            <Icon name="map-pin" />
            M. Chinnaswamy Stadium, Bengaluru
          </span>
        </div>
        <div id="scores">
          {s ? (
            <>
              <Team team="IND" score={s} />
              <span className="vs">VS</span>
              <Team team="AUS" score={s} />
            </>
          ) : (
            <p>Loading scorecard…</p>
          )}
        </div>
        <h1 id="equation" aria-live="polite">
          {s && equation(s)}
        </h1>
      </div>
      <div className="strip">
        <div id="rates">
          {s && (
            <>
              <span className="label">CRR</span>
              <b>{s.runRate.toFixed(2)}</b>
              <em />
              {s.first && !s.ended ? (
                <>
                  <span className="label">RRR</span>
                  <b>
                    {((6 * (s.target - s.runs)) / (120 - s.legalBalls)).toFixed(
                      2,
                    )}
                  </b>
                </>
              ) : (
                <>
                  <span className="label">Overs</span>
                  <b>{s.overs} / 20</b>
                </>
              )}
            </>
          )}
        </div>
        <div id="over">
          <span className="label">This over</span>
          {s?.recent.map((x, i) => (
            <Chip value={x} key={i} />
          ))}
          {Array.from({ length: 6 - legal }, (_, i) => (
            <Chip key={"empty" + i} />
          ))}
        </div>
        <button
          id="rewind"
          disabled={!s}
          aria-haspopup="dialog"
          onClick={openReplay}
        >
          <Icon name="rewind" />
          Catch me up
          {missed && (
            <span id="missedCount">{missed.until - missed.since}</span>
          )}
        </button>
      </div>
    </section>
  );
}
const Delivery = memo(function Delivery({ ball: b, highlights }) {
  return (
    <>
      {b.overComplete && !highlights && (
        <div className="endover">
          <b>End of over {b.over}</b>
          <span>
            {b.overRuns} runs · {b.team} {b.totalRuns}/{b.wickets}
          </span>
        </div>
      )}
      <article className="delivery" data-seq={b.seq}>
        <strong>{b.label}</strong>
        <Chip value={b.outcome} />
        <div>
          <div className="rowtop">
            <span>
              {b.bowler} to {b.batter}
            </span>
            <small>{time(b.timestamp)}</small>
          </div>
          <p>{b.commentary}</p>
        </div>
      </article>
    </>
  );
});
function Feed({ data, hidden }) {
  const [limit, setLimit] = useState(18);
  const [only, setOnly] = useState(false);
  const [innings, setInnings] = useState("current");
  const current = Number(innings) || data.score.innings;
  const rows = data.balls
    .filter(
      (b) =>
        b.innings === current && (!only || ["4", "6", "W"].includes(b.outcome)),
    )
    .reverse();
  return (
    <div id="feed" hidden={hidden}>
      <div className="panelhead">
        <h2>Ball by ball</h2>
        <div className="options">
          <button
            id="highlights"
            aria-pressed={only}
            onClick={() => {
              setOnly(!only);
              setLimit(18);
            }}
          >
            <Icon name="zap" />
            Highlights only
          </button>
          <label className="select">
            <select
              id="innings"
              aria-label="Commentary innings"
              value={innings}
              onChange={(e) => {
                setInnings(e.target.value);
                setLimit(18);
              }}
            >
              <option value="current">Current innings</option>
              <option value="1">Australia</option>
              {data.score.first && <option value="2">India</option>}
            </select>
            <Icon name="chevron-down" />
          </label>
        </div>
      </div>
      <div id="rows">
        {rows.length ? (
          rows
            .slice(0, limit)
            .map((b) => <Delivery key={b.seq} ball={b} highlights={only} />)
        ) : (
          <p className="empty">
            No {only ? "boundaries or wickets" : "deliveries"} yet.
          </p>
        )}
      </div>
      {rows.length > limit && (
        <button
          className="more"
          id="more"
          onClick={() => setLimit((n) => n + 24)}
        >
          Show earlier deliveries
        </button>
      )}
    </div>
  );
}
function Table({ head, children }) {
  return (
    <table>
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h} scope="col">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}
function Innings({ score: s }) {
  return (
    <>
      <h2>
        {names[s.team]} · {s.runs}/{s.wickets} ({s.overs})
      </h2>
      <Table head={["Batting", "R", "B", "4s", "6s", "SR"]}>
        {Object.entries(s.batting).map(([n, v]) => (
          <tr key={n}>
            <td>
              {n}
              <small>{v.out ? "Out" : "Not out"}</small>
            </td>
            <td>{v.runs}</td>
            <td>{v.balls}</td>
            <td>{v.fours}</td>
            <td>{v.sixes}</td>
            <td>{v.balls ? ((v.runs * 100) / v.balls).toFixed(1) : "–"}</td>
          </tr>
        ))}
      </Table>
      <p>
        Extras <b>{s.extras}</b>
      </p>
      <Table head={["Bowling", "O", "R", "W", "Econ"]}>
        {Object.entries(s.bowling).map(([n, v]) => (
          <tr key={n}>
            <td>{n}</td>
            <td>
              {Math.floor(v.balls / 6)}.{v.balls % 6}
            </td>
            <td>{v.runs}</td>
            <td>{v.wickets}</td>
            <td>{v.balls ? ((v.runs * 6) / v.balls).toFixed(2) : "–"}</td>
          </tr>
        ))}
      </Table>
    </>
  );
}
function Stats({ score, summary }) {
  return (
    <div id="stats">
      <h2>Scoring trend</h2>
      {[score, score.first].filter(Boolean).map((t) => (
        <Fragment key={t.team}>
          <h3>{names[t.team]} · Runs per over</h3>
          <div className="chart">
            {Array.from({ length: 20 }, (_, i) => (
              <div
                className="column"
                key={i}
                aria-label={
                  "Over " + (i + 1) + ", " + (t.overRuns[i] ?? "pending")
                }
              >
                {t.overRuns[i] ?? ""}
                <div
                  style={{
                    height:
                      ((t.overRuns[i] || 0) * 70) / Math.max(1, ...t.overRuns) +
                      "%",
                  }}
                />
                {i + 1}
              </div>
            ))}
          </div>
        </Fragment>
      ))}
      {summary && (
        <>
          <h3>
            <Icon name="sparkles" /> {names[summary.team]} innings recap · Match{" "}
            {summary.game}
          </h3>
          <ul>
            {summary.highlights.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
export function MatchCentre({ data, tab, setTab }) {
  return (
    <section className="panel centre">
      <div className="tabs" aria-label="Match views">
        {Object.entries({
          feed: "Live feed",
          card: "Scorecard",
          stats: "Stats",
          fans: "Fan zone",
        }).map(([id, label]) => (
          <button
            key={id}
            data-tab={id}
            aria-pressed={tab === id}
            className={tab === id ? "active" : ""}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {!data ? (
        <p className="empty">Waiting for the match…</p>
      ) : (
        <>
          <Feed key={data.score.game} data={data} hidden={tab !== "feed"} />
          {tab === "card" && (
            <div id="card">
              <Innings score={data.score} />
              {data.score.first && (
                <details>
                  <summary>First innings · Australia</summary>
                  <Innings score={data.score.first} />
                </details>
              )}
            </div>
          )}
          {tab === "stats" && (
            <Stats score={data.score} summary={data.summary} />
          )}
        </>
      )}
    </section>
  );
}
