import { test } from "node:test";
import assert from "node:assert/strict";
import { reduceMatch, mergeGap } from "../src/match.mjs";
const state = {
  seq: 8,
  score: { game: 1 },
  chat: [],
  balls: [{ seq: 8, commentary: "first" }],
};
const ball = { type: "ball", seq: 9, state: { game: 1, innings: 1 }, over: 2 };
test("One row per sequence and no silent gaps", () => {
  const latest = reduceMatch(state, ball);
  assert.equal(latest.balls.length, 2);
  assert.equal(state.balls.length, 1);
  assert.equal(reduceMatch(latest, ball), latest);
  assert.throws(() => reduceMatch(state, { ...ball, seq: 11 }));
  assert.throws(() => reduceMatch(state, { ...ball, state: null }));
});
test("A delayed AI edit updates the original row without moving the cursor", () => {
  const latest = reduceMatch(state, ball);
  const edited = reduceMatch(latest, {
    type: "commentary",
    seq: 8,
    commentary: "later",
    source: "model",
  });
  assert.equal(edited.balls[0].commentary, "later");
  assert.equal(edited.balls[1], latest.balls[1]);
  assert.equal(edited.seq, 9);
  assert.equal(state.balls[0].commentary, "first");
});
test("Replay snapshots are stable as matches restart", () => {
  const next = reduceMatch(state, { ...ball, state: { game: 2, innings: 1 } });
  assert.equal(next.balls.length, 1);
  assert.equal(next.balls[0].seq, 9);
  assert.equal(state.balls[0].seq, 8);
});
test("Duplicate chat frames from HTTP and WebSocket show only once", () => {
  const msg = { type: "chat", id: 4, text: "Hello" };
  const first = reduceMatch(state, msg);
  assert.equal(reduceMatch(first, msg), first);
  const second = reduceMatch(first, { ...msg, id: 3 });
  assert.deepEqual(
    second.chat.map((x) => x.id),
    [3, 4],
  );
});
test("Overlapping missed windows merge and separate absences reset", () => {
  const old = mergeGap(null, 10, 15);
  assert.deepEqual(mergeGap(old, 14, 18), { since: 10, until: 18 });
  assert.deepEqual(mergeGap(old, 21, 23), { since: 21, until: 23 });
  assert.equal(mergeGap(null, 8, 8), null);
});
