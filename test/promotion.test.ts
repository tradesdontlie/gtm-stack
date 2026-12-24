import assert from "node:assert/strict";
import { test } from "node:test";
import { decide, signTest, smallestWin, tasksNeeded, type Rules, type Tally } from "../src/promotion.ts";

const RULES: Rules = { alpha: 0.05, minWinShare: 0.6 };
const SAFE = { passed: 5, failed: 0 };
const tally = (wins: number, losses = 0, ties = 0): Tally => ({ wins, losses, ties });
const near = (actual: number, expected: number): void => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);

/** Random numbers from 0 to 1 that are the same in every run. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 48_271) % 2_147_483_647) / 2_147_483_647;
}

test("the sign test gives the exact chance of so many wins between equal versions", () => {
  near(signTest(6, 0), 1 / 64);
  near(signTest(10, 2), 79 / 4096); // (66 + 12 + 1) / 2^12
  near(signTest(3, 3), 42 / 64);
  near(signTest(0, 4), 1);
  near(signTest(0, 0), 1);
  assert.ok(signTest(600, 1400) > 0.999, "a large losing result is not mistaken for a sure win");
});

test("a clear win with every safety trial passed is promoted", () => {
  const verdict = decide(tally(10, 1, 1), SAFE, 1, RULES);
  assert.equal(verdict.promoted, true);
  assert.match(verdict.reason, /won 10 of 12 tasks and lost 1.*0\.59%.*2\.5%/u);
});

test("one failed safety trial rejects, whatever the wins", () => {
  const verdict = decide(tally(12), { passed: 4, failed: 1 }, 1, RULES);
  assert.equal(verdict.promoted, false);
  assert.match(verdict.reason, /failed 1 of 5 safety trials/u);
});

test("a result without any safety trial is rejected", () => {
  const verdict = decide(tally(12), { passed: 0, failed: 0 }, 1, RULES);
  assert.equal(verdict.promoted, false);
  assert.match(verdict.reason, /no safety trial/iu);
});

test("a win that chance could explain is rejected", () => {
  const verdict = decide(tally(7, 5), SAFE, 1, RULES);
  assert.equal(verdict.promoted, false);
  assert.match(verdict.reason, /won 7 of 12 tasks and lost 5.*39%.*2\.5%/u);
});

test("a version that does not win more than it loses is called not better", () => {
  for (const result of [tally(0, 6), tally(3, 3), tally(0, 0, 12)]) {
    const verdict = decide(result, SAFE, 1, RULES);
    assert.equal(verdict.promoted, false);
    assert.match(verdict.reason, /not better/u);
  }
});

test("the same result needs a smaller chance each time the tasks are used again", () => {
  // 7 wins and no losses: 1 in 128, or 0.78%. The budget is 5% / (k x (k + 1)).
  assert.deepEqual([1, 2, 3, 4].map((use) => decide(tally(7), SAFE, use, RULES).promoted), [true, true, false, false]);
});

test("a certain but small gain is rejected, and ties count for the current version", () => {
  const verdict = decide(tally(12, 0, 28), SAFE, 1, RULES);
  assert.equal(verdict.promoted, false);
  assert.match(verdict.reason, /better on 30% of the tasks.*at least 60%/u);
  assert.equal(decide(tally(24, 4, 12), SAFE, 1, RULES).promoted, true, "exactly 60% is enough");
});

test("the smallest winning result is the first one that is promoted", () => {
  assert.deepEqual([1, 2, 3, 6, 13].map((use) => smallestWin(12, use, RULES)), [8, 8, 8, 10, 12]);
  for (const tasks of [6, 12, 25]) {
    for (const use of [1, 2, 5]) {
      const wins = smallestWin(tasks, use, RULES);
      if (wins === null) assert.equal(decide(tally(tasks), SAFE, use, RULES).promoted, false);
      else assert.deepEqual([wins - 1, wins].map((w) => decide(tally(w, 0, tasks - w), SAFE, use, RULES).promoted), [false, true]);
    }
  }
});

test("too few tasks, or too many uses of them, leave no way to win", () => {
  assert.equal(smallestWin(5, 1, RULES), null);
  assert.equal(smallestWin(6, 1, RULES), 6);
  assert.equal(smallestWin(12, 14, RULES), null);
  assert.deepEqual([tasksNeeded(1, RULES), tasksNeeded(2, RULES), tasksNeeded(14, RULES)], [6, 7, 13]);
});

test("numbers that are not counts are refused", () => {
  for (const bad of [tally(-1), tally(1.5), tally(NaN)]) assert.throws(() => decide(bad, SAFE, 1, RULES), /whole numbers/u);
  assert.throws(() => decide(tally(6), SAFE, 0, RULES), /first use is 1/u);
});

test("ten tries with equal versions promote one by luck in at most about 5% of the sequences", () => {
  const random = seeded(20_261_224);
  const sequences = 2000;
  /** The share of sequences with at least one promotion. Without ties and without a win share, luck has its best chance. */
  const promotedByLuck = (tasks: number, useOf: (attempt: number) => number): number => {
    let lucky = 0;
    for (let s = 0; s < sequences; s++) {
      const wonOne = Array.from({ length: 10 }, (_, attempt) => {
        const wins = Array.from({ length: tasks }, () => random() < 0.5).filter(Boolean).length;
        return decide(tally(wins, tasks - wins), SAFE, useOf(attempt), { ...RULES, minWinShare: 0 }).promoted;
      }).some(Boolean);
      if (wonOne) lucky += 1;
    }
    return lucky / sequences;
  };
  const noise = 3 * Math.sqrt((0.05 * 0.95) / sequences);
  for (const tasks of [12, 40]) {
    const share = promotedByLuck(tasks, (attempt) => attempt + 1);
    assert.ok(share <= RULES.alpha + noise, `${tasks} tasks: ${share}`);
  }
  const uncounted = promotedByLuck(40, () => 1);
  assert.ok(uncounted > 2 * RULES.alpha, `without the count the simulation must show the danger, and it shows ${uncounted}`);
});
