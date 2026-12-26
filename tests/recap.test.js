const test = require("node:test");
const assert = require("node:assert/strict");
const { buildRecap, narration, pressure } = require("../web/recap.js");
const b = (seq, outcome, props = {}) => ({
  seq,
  outcome,
  runs: Number(outcome) || 0,
  wicket: outcome === "W",
  team: "IND",
  game: 1,
  innings: 2,
  target: 165,
  legal: true,
  totalRuns: 100,
  wickets: 2,
  legalBalls: 70,
  ...props,
});
test("Wides use a sequence even when the ball label repeats", () => {
  const r = buildRecap([
    b(10, "Wd", { runs: 1, legal: false, label: "11.5" }),
    b(11, "6", { totalRuns: 106, legalBalls: 71, label: "11.5" }),
  ]);
  assert.equal(r.segments[0].start, 99);
  assert.deepEqual(r.segments[0].required, { before: "7.92", after: "7.22" });
  assert.equal(r.segments[0].runs, 7);
  assert.equal(r.segments[0].boundaries, 1);
  assert.match(narration(r), /59 from 49 balls/);
  assert.match(narration(r, true), /49 गेंदों में 59 रन/);
});
test("Wickets, sixes and result beat routine runs and retain their original order", () => {
  const r = buildRecap(
    [
      b(1, "4"),
      b(2, "W"),
      b(3, "1"),
      b(4, "6"),
      b(5, "2", {
        result: "India won by 8 wickets",
        ended: true,
        totalRuns: 166,
      }),
    ],
    [{ points: 10 }, { points: 3 }],
  );
  assert.deepEqual(
    r.moments.map((m) => m.b.seq),
    [2, 4, 5],
  );
  assert.equal(r.points, 13);
  assert.match(narration(r), /13 prediction points/);
  assert.equal(r.segments[0].wickets, 1);
  assert.match(pressure(r.last, true), /8 विकेट/);
});
test("Innings changes and match restarts keep totals separate", () => {
  const r = buildRecap([
    b(8, "W", { ended: true }),
    b(9, "4", {
      game: 2,
      innings: 1,
      team: "AUS",
      target: null,
      totalRuns: 4,
      legalBalls: 1,
      wickets: 0,
    }),
  ]);
  assert.equal(r.segments.length, 2);
  assert.equal(r.segments[0].down, 1);
  assert.equal(r.segments[1].start, 0);
  assert.match(narration(r), /119 balls left/);
});
test("Never manufacture an interval from an incomplete history", () => {
  assert.throws(() => buildRecap([]));
  assert.throws(() => buildRecap([b(1, "0"), b(3, "1")]));
});
