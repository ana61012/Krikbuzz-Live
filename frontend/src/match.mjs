// All events are immutable. Only a delivery moves the recovery cursor.
export function reduceMatch(state, event) {
  switch (event.type) {
    case "snapshot":
      return event.value;
    case "ball": {
      if (event.seq <= state.seq) return state;
      if (event.seq !== state.seq + 1 || !event.state)
        throw Error("Snapshot required");
      const { state: score, nextPrediction, ...ball } = event;
      const history = score.game === state.score.game ? state.balls : [];
      return {
        ...state,
        score,
        seq: ball.seq,
        innings: score.innings,
        over: ball.over,
        nextPrediction,
        balls: [...history, ball],
      };
    }
    case "chat":
      if (state.chat.some((m) => m.id === event.id)) return state;
      return {
        ...state,
        chat: [...state.chat, event].sort((a, b) => a.id - b.id).slice(-60),
      };
    case "commentary":
      return {
        ...state,
        balls: state.balls.map((b) =>
          b.seq === event.seq
            ? { ...b, commentary: event.commentary, source: event.source }
            : b,
        ),
      };
    case "leaderboard":
      return { ...state, leaderboard: event.leaderboard };
    case "summary":
      return state.summary?.seq > event.seq
        ? state
        : { ...state, summary: event };
    default:
      return state;
  }
}
export function mergeGap(previous, since, until) {
  if (!since || since >= until) return previous;
  return {
    since:
      previous && since <= previous.until
        ? Math.min(since, previous.since)
        : since,
    until,
  };
}
