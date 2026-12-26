"use strict";
// A delivery number can repeat after a wide. Every replay reference uses seq.
function buildRecap(balls, settled = []) {
  if (
    !balls.length ||
    balls.some((b, i) => i && b.seq !== balls[i - 1].seq + 1)
  )
    throw Error("Incomplete delivery history.");
  const segments = [],
    candidates = [];
  let group;
  for (const [index, b] of balls.entries()) {
    if (!group || group.game !== b.game || group.innings !== b.innings) {
      group = {
        team: b.team,
        game: b.game,
        innings: b.innings,
        start: b.totalRuns - b.runs,
        down: b.wickets - Number(b.wicket),
        legal: b.legalBalls - Number(b.legal),
        runs: 0,
        wickets: 0,
        deliveries: 0,
        boundaries: 0,
        target: b.target,
      };
      segments.push(group);
    }
    group.runs += b.runs;
    group.wickets += Number(b.wicket);
    group.deliveries++;
    if (["4", "6"].includes(b.outcome)) group.boundaries++;
    group.end = b;
    // A result or innings end is decisive. Wickets outrank sixes, then fours.
    // Ties favour the more recent delivery.
    const weight = b.result
      ? 100
      : b.ended
        ? 90
        : b.wicket
          ? 80
          : b.outcome === "6"
            ? 70
            : b.outcome === "4"
              ? 60
              : b.overComplete
                ? 50
                : !b.legal
                  ? 40
                  : b.runs
                    ? 20 + b.runs
                    : 10;
    candidates.push({ index, weight, b });
  }
  const moments = candidates
    .sort((a, b) => b.weight - a.weight || b.index - a.index)
    .slice(0, 3)
    .sort((a, b) => a.index - b.index);
  for (const g of segments) {
    if (!g.target || g.end.ended) continue;
    const before = (6 * (g.target - g.start)) / (120 - g.legal);
    const after = (6 * (g.target - g.end.totalRuns)) / (120 - g.end.legalBalls);
    g.required = { before: before.toFixed(2), after: after.toFixed(2) };
  }
  const last = balls.at(-1);
  const points = settled.reduce((sum, p) => sum + p.points, 0);
  return { segments, moments, points, last, settled };
}
function pressure(b, hi = false) {
  if (b.result) {
    if (!hi) return b.result;
    if (b.result === "Match tied") return "मैच टाई हुआ।";
    return b.totalRuns >= b.target
      ? "भारत " + (10 - b.wickets) + " विकेट से जीता।"
      : "ऑस्ट्रेलिया " + (b.target - 1 - b.totalRuns) + " रन से जीता।";
  }
  if (b.ended)
    return hi
      ? "भारत का लक्ष्य " + (b.totalRuns + 1) + " रन।"
      : "India’s target is " + (b.totalRuns + 1) + ".";
  const left = 120 - b.legalBalls;
  if (b.target) {
    const need = b.target - b.totalRuns;
    return hi
      ? "भारत को " + left + " गेंदों में " + need + " रन चाहिए।"
      : "India need " +
          need +
          " from " +
          left +
          " ball" +
          (left === 1 ? "" : "s") +
          ".";
  }
  return hi
    ? "ऑस्ट्रेलिया के पास " + left + " गेंदें बाकी हैं।"
    : "Australia have " + left + " ball" + (left === 1 ? "" : "s") + " left.";
}
function narration(recap, hi = false) {
  const body = recap.segments
    .map((g) => {
      const team = hi
        ? g.team === "IND"
          ? "भारत"
          : "ऑस्ट्रेलिया"
        : g.team === "IND"
          ? "India"
          : "Australia";
      const w = g.wickets;
      return hi
        ? team +
            " ने " +
            g.runs +
            (g.runs === 1 ? " रन बनाया" : " रन बनाए") +
            (w === 0
              ? " और कोई विकेट नहीं खोया।"
              : w === 1
                ? " और एक विकेट खोया।"
                : " और " + w + " विकेट खोए।")
        : team +
            " added " +
            g.runs +
            " run" +
            (g.runs === 1 ? "" : "s") +
            " and lost " +
            (w || "no") +
            " wicket" +
            (w === 1 ? "" : "s") +
            ".";
    })
    .join(" ");
  return (
    body +
    " " +
    pressure(recap.last, hi) +
    (recap.settled.length
      ? hi
        ? " आपके अनुमान से " + recap.points + " अंक मिले।"
        : " You earned " + recap.points + " prediction points."
      : "")
  );
}
if (typeof module !== "undefined")
  module.exports = { buildRecap, pressure, narration };
