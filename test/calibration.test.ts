import assert from "node:assert/strict";
import { test } from "node:test";
import { calibrate, type Calibration, type Forecast } from "../src/calibration.ts";

/** `count` forecasts of the same probability, of which `happened` came true. */
const group = (probability: number, count: number, happened: number): Forecast[] =>
  Array.from({ length: count }, (_, i) => ({ id: `f-${probability}-${i}`, probability, outcome: i < happened }));
const scored = (forecasts: Forecast[]): Extract<Calibration, { status: "scored" }> => {
  const result = calibrate(forecasts);
  assert.ok(result.status === "scored", result.status);
  return result;
};
const near = (actual: number, expected: number): void => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);

test("perfect forecasts have no error and beat the base rate", () => {
  const result = scored([...group(1, 10, 10), ...group(0, 10, 0)]);
  assert.equal(result.settled, 20);
  assert.equal(result.brier, 0);
  assert.equal(result.baselineBrier, 0.25);
  assert.deepEqual(result.bins, [
    { from: 0, to: 0.2, count: 10, forecast: 0, happened: 0 },
    { from: 0.8, to: 1, count: 10, forecast: 1, happened: 1 },
  ]);
  assert.match(result.verdict, /^The forecasts beat always guessing the average rate \(50%\)/);
});

test("overconfident forecasts do worse than the base rate, and the bins show the gap", () => {
  // Said 95%, happened 60%. Said 5%, happened 40%. Error: 0.6 x 0.05^2 + 0.4 x 0.95^2 = 0.3625 for both.
  const result = scored([...group(0.95, 50, 30), ...group(0.05, 50, 20)]);
  near(result.brier, 0.3625);
  near(result.baselineBrier, 0.25);
  assert.deepEqual(result.bins.map((b) => [b.count, Number(b.forecast.toFixed(9)), b.happened]), [[50, 0.05, 0.4], [50, 0.95, 0.6]]);
  assert.match(result.verdict, /^The forecasts did worse than always guessing the average rate \(50%\)/);
});

test("a better error that luck could explain is not called skill", () => {
  const result = scored([...group(0.6, 10, 7), ...group(0.4, 10, 4)]);
  assert.ok(result.brier < result.baselineBrier);
  assert.match(result.verdict, /^The forecasts have not been shown to beat.*may be luck/);
});

test("always forecasting the base rate is not skill", () => {
  const result = scored(group(0.3, 20, 6));
  near(result.brier, result.baselineBrier);
  assert.match(result.verdict, /^The forecasts have not been shown to beat/);
});

test("forecasts that know nothing are called skilled in fewer than 1 set in 100", () => {
  let state = 1;
  const random = (): number => (state = (state * 48_271) % 2_147_483_647) / 2_147_483_647;
  const sets = Array.from({ length: 2000 }, () => calibrate(
    Array.from({ length: 24 }, (_, i) => ({ id: `f-${i}`, probability: 0.3 + 0.2 * random(), outcome: random() < 0.4 })),
  ));
  const skilled = sets.filter((result) => result.status === "scored" && result.verdict.startsWith("The forecasts beat"));
  assert.ok(skilled.length < 20, `${skilled.length} of ${sets.length}`);
});

test("too few settled outcomes gives no score, and open forecasts do not count", () => {
  const open = Array.from({ length: 30 }, (_, i): Forecast => ({ id: `open-${i}`, probability: 0.5, outcome: "open" }));
  assert.deepEqual(calibrate([...group(0.5, 19, 9), ...open]), { status: "not enough outcomes", settled: 19, needed: 20 });
  assert.equal(calibrate([...group(0.5, 20, 9), ...open]).status, "scored");
  assert.deepEqual(calibrate([]), { status: "not enough outcomes", settled: 0, needed: 20 });
});

test("outcomes that all went the same way need at least one more", () => {
  assert.deepEqual(calibrate(group(0.9, 25, 25)), { status: "not enough outcomes", settled: 25, needed: 26 });
  assert.deepEqual(calibrate(group(0.1, 25, 0)), { status: "not enough outcomes", settled: 25, needed: 26 });
});

test("a probability outside 0 to 1 is refused in plain words", () => {
  assert.throws(() => calibrate([{ id: "f-forum", probability: 30, outcome: true }]), /"f-forum" has a probability of 30.*from 0 to 1/);
  assert.throws(() => calibrate([{ id: "f-forum", probability: NaN, outcome: "open" }]), /"f-forum"/);
});
