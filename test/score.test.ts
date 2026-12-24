import assert from "node:assert/strict";
import { test } from "node:test";
import { rank, type Scored } from "../src/score.ts";
import type { Bet, BetInput, Bets, Range } from "../src/types.ts";

const range = (low: number, likely: number, high: number): Range => ({ low, likely, high, claims: ["c-price"] });
const fixed = (value: number): Range => range(value, value, value);

/** Costs exactly $100 and earns $1,000 half of the time, unless a test says otherwise. */
const bet = (id: string, inputs: Partial<Bet["inputs"]> = {}): Bet => ({
  id, name: `Bet ${id}`, vetoes: [],
  inputs: {
    grossProfit: fixed(1000), probability: fixed(0.5), reuse: fixed(1), compute: fixed(100), media: fixed(0),
    weeklyDelayLoss: fixed(0), weeks: fixed(0), riskProbability: fixed(0), riskLoss: fixed(0), ...inputs,
  },
});
const plan = (bets: Bet[], changes: Partial<Bets> = {}): Bets => ({
  budgetUsd: 10_000, minExpectedGrossProfitUsd: 0, bets, ...changes,
});
const only = (one: Bet, changes: Partial<Bets> = {}): Scored => rank(plan([one], changes)).ranked[0]!;
const order = (bets: Bets): string[] => rank(bets).ranked.map((b) => b.id);
const near = (actual: number, expected: number, within: number): void =>
  assert.ok(Math.abs(actual - expected) <= within * Math.abs(expected), `${actual} is not within ${within * 100}% of ${expected}`);

/** What a studio newsletter, a kiln-maker partnership and a sign-up page fix might look like. All ranges are wide. */
const NEWSLETTER = bet("newsletter", { grossProfit: range(500, 4000, 30_000), probability: range(0.05, 0.2, 0.5), reuse: range(1, 1.5, 2.5), compute: range(400, 700, 1500) });
const PARTNER = bet("partner", { grossProfit: range(1000, 6000, 15_000), probability: range(0.1, 0.25, 0.5), reuse: range(1, 1.3, 2), compute: range(300, 900, 2500) });
const SIGN_UP = bet("sign-up", { grossProfit: range(300, 900, 2000), probability: range(0.4, 0.6, 0.8), reuse: range(1, 1.2, 1.5), compute: range(60, 120, 300) });
const FORUM = bet("forum", { grossProfit: range(0, 1500, 9000), probability: range(0.1, 0.3, 0.6), reuse: range(1, 1.1, 1.3), compute: range(1200, 1500, 2200) });
const MIXED = [NEWSLETTER, PARTNER, SIGN_UP, FORUM];

test("fixed inputs give the answer worked out by hand", () => {
  const scored = only(bet("a", {
    grossProfit: fixed(2000), probability: fixed(0.25), reuse: fixed(1.5), compute: fixed(20), media: fixed(80),
    weeklyDelayLoss: fixed(10), weeks: fixed(4), riskProbability: fixed(0.1), riskLoss: fixed(600),
  }));
  // 2000 x 0.25 x 1.5 = 750. 20 + 80 + 10 x 4 + 0.1 x 600 = 200. 750 / 200 = 3.75.
  assert.deepEqual(scored.score, { low: 3.75, middle: 3.75, high: 3.75 });
  assert.deepEqual(scored.costUsd, { low: 200, middle: 200, high: 200 });
  assert.equal(scored.expectedGrossProfitUsd, 500);
  assert.equal(scored.bestShare, 1);
});

test("a range gives the 10th, 50th and 90th percentile of a triangle", () => {
  // Cost 100, chance 1, profit between 0 and 1,000 with the peak at 200, so the score runs from 0 to 10 with the peak at 2.
  const { score } = only(bet("a", { grossProfit: range(0, 200, 1000), probability: fixed(1) }));
  near(score.low, Math.sqrt(0.1 * 10 * 2), 0.03);
  near(score.middle, 10 - Math.sqrt(0.5 * 10 * 8), 0.02);
  near(score.high, 10 - Math.sqrt(0.1 * 10 * 8), 0.02);
});

test("the same options give the same result, and nothing but their ranges can change it", () => {
  assert.deepEqual(rank(plan(MIXED)), rank(plan(MIXED)));
  const numbers = (bets: Bet[]) => rank(plan(bets)).ranked.map(({ id: _, name: __, why: ___, ...rest }) => rest);
  const before = numbers(MIXED);
  assert.equal(before.length, 4);
  for (const suffix of ["-1", "-2", "-3"]) assert.deepEqual(numbers(MIXED.map((b) => ({ ...b, id: b.id + suffix, name: b.name + suffix }))), before);
});

test("the better of two options comes first under every name", () => {
  const inputs = { probability: range(0.2, 0.5, 0.8), reuse: range(1, 1.01, 1.02), compute: range(80, 100, 120) };
  for (let i = 0; i < 20; i++) {
    const better = bet(`better-${i}`, { ...inputs, grossProfit: range(200, 1010, 1820) });
    const worse = bet(`worse-${i}`, { ...inputs, grossProfit: range(200, 1000, 1800) });
    assert.deepEqual(order(plan([worse, better])), [better.id, worse.id]);
  }
});

test("adding a copy of a bet, or listing the bets in another order, changes no other bet's numbers", () => {
  const numbers = (bets: Bet[]) => rank(plan(bets)).ranked
    .filter((b) => b.id !== "sign-up-copy").map(({ id, score, costUsd, expectedGrossProfitUsd }) => ({ id, score, costUsd, expectedGrossProfitUsd }));
  const before = numbers(MIXED);
  assert.equal(before.length, 4);
  assert.deepEqual(numbers([{ ...SIGN_UP, id: "sign-up-copy" }, ...MIXED]), before);
  assert.deepEqual(numbers(MIXED.toReversed()), before);
  assert.deepEqual(numbers(MIXED.filter((b) => b !== FORUM)), before.filter((b) => b.id !== "forum"));
});

/** Almost the same option: one number is 2% higher. */
const TWIN: Bet = { ...SIGN_UP, id: "twin", name: "Bet twin", inputs: { ...SIGN_UP.inputs, grossProfit: range(300, 918, 2000) } };

test("two options of nearly the same worth each have their own luck, and are a close call", () => {
  const { ranked, closeCall } = rank(plan([SIGN_UP, TWIN]));
  assert.deepEqual(ranked.map((b) => b.id), ["twin", "sign-up"]);
  near(ranked[0]!.bestShare, 0.5, 0.05);
  assert.deepEqual(closeCall!.between, ["twin", "sign-up"]);
});

test("a copy of the leader is named, and does not hide the real second option", () => {
  const copy = (id: string): Bet => ({ ...TWIN, id, name: `Bet ${id}` });
  const { notes, closeCall } = rank(plan([TWIN, copy("clone"), SIGN_UP]));
  assert.equal(notes.length, 1);
  assert.match(notes[0]!, /"Bet clone" and "Bet twin" have the same numbers/);
  assert.deepEqual(closeCall!.between, ["clone", "sign-up"]);
  const nearly: Bet = { ...TWIN, id: "nearly", name: "Bet nearly", inputs: { ...TWIN.inputs, grossProfit: range(300, 918, 2001), compute: range(60, 120.5, 300) } };
  assert.match(rank(plan([TWIN, nearly])).notes.join(), /same numbers/, "a cent more is still a copy");
  assert.deepEqual(rank(plan([SIGN_UP, FORUM])).notes, []);
  assert.match(rank(plan([TWIN, copy("b"), copy("c")])).notes.join(), /^"Bet b" and "Bet c" and "Bet twin" have/);
});

test("a leader that only its high values put first is named", () => {
  const [note, ...rest] = rank(plan([NEWSLETTER, PARTNER])).notes;
  assert.match(note!, /"Bet newsletter" comes first only through the high ends of its ranges.*likely values.*"Bet partner"/);
  assert.deepEqual(rest, []);
  const stretched: Bet = { ...SIGN_UP, id: "stretched", name: "Bet stretched", inputs: { ...SIGN_UP.inputs, grossProfit: range(300, 800, 50_000) } };
  assert.match(rank(plan([SIGN_UP, stretched])).notes.join(), /"Bet stretched" comes first only/);
  assert.deepEqual(rank(plan([PARTNER, SIGN_UP])).notes, []);
  const { grossProfit } = SIGN_UP.inputs as { grossProfit: { low: number; likely: number } };
  const tail: Bet = { ...SIGN_UP, id: "tail", name: "Bet tail", inputs: { ...SIGN_UP.inputs, grossProfit: range(grossProfit.low, grossProfit.likely, 500_000) } };
  assert.match(rank(plan([SIGN_UP, tail])).notes.join(), /The score of "Bet tail" is \d+ times what its likely values give/u, "the likely values are equal, so no other option would come first");
});

test("equal scores are listed in the same order whichever comes first", () => {
  assert.deepEqual(order(plan([bet("b"), bet("a")])), ["a", "b"]);
  assert.deepEqual(rank(plan([bet("b"), bet("a")])).ranked.map((b) => b.bestShare), [0.5, 0.5]);
});

test("a longer delay lowers the score", () => {
  const after = (weeks: number): number => only({ ...SIGN_UP, inputs: { ...SIGN_UP.inputs, weeklyDelayLoss: range(50, 100, 150), weeks: fixed(weeks) } }).score.middle;
  const [now, oneWeek, tenWeeks] = [after(0), after(1), after(10)];
  assert.ok(now > oneWeek && oneWeek > tenWeeks, `${now}, ${oneWeek}, ${tenWeeks}`);
});

test("a skewed range can put a bet ahead that its likely values put behind", () => {
  const likelyOnly = (b: Bet): Bet => ({
    ...b, inputs: Object.fromEntries(Object.entries(b.inputs).map(([k, v]) => [k, fixed((v as Range).likely)])) as Bet["inputs"],
  });
  assert.deepEqual(order(plan([NEWSLETTER, PARTNER].map(likelyOnly))), ["partner", "newsletter"]);
  assert.deepEqual(order(plan([NEWSLETTER, PARTNER])), ["newsletter", "partner"]);
});

test("a bet with an unknown input is listed to find out first, and never scored", () => {
  const result = rank(plan([bet("a"), bet("b", { weeks: "unknown", grossProfit: "unknown" })]));
  assert.deepEqual(result.ranked.map((b) => b.id), ["a"]);
  assert.deepEqual(result.findOutFirst, [{ id: "b", name: "Bet b", missing: ["grossProfit", "weeks"] }]);
  assert.equal(result.ranked[0]!.bestShare, 1);
});

test("a vetoed bet is never scored, however profitable", () => {
  const rich = { ...bet("b", { grossProfit: fixed(1e9), media: "unknown" }), vetoes: ["Emails people who did not agree to it"] };
  const result = rank(plan([bet("a"), rich]));
  assert.deepEqual(result.ranked.map((b) => b.id), ["a"]);
  assert.deepEqual(result.findOutFirst, []);
  assert.deepEqual(result.vetoed, [{ id: "b", name: "Bet b", vetoes: ["Emails people who did not agree to it"] }]);
});

test("inputs that cannot be scored are refused in plain words", () => {
  const refused = (inputs: Partial<Bet["inputs"]>, message: RegExp): void => assert.throws(() => rank(plan([bet("a", inputs)])), message);
  refused({ compute: fixed(0) }, /"Bet a" could cost nothing.*above zero/);
  refused({ compute: range(0, 50, 100) }, /could cost nothing/);
  refused({ compute: range(-20, 50, 100), media: fixed(20) }, /compute cost of "Bet a" is below zero/);
  refused({ probability: range(0.5, 0.2, 0.9) }, /chance of success of "Bet a".*low.*likely.*high/);
  refused({ grossProfit: fixed(1e300), compute: fixed(1e-300) }, /"Bet a".*too large/);
  assert.throws(() => rank(plan([bet("a"), bet("a")])), /Two bets have the ID "a"/);
});

test("every number is finite, even at the edges", () => {
  const edges: Partial<Record<BetInput, Range>>[] = [
    { compute: range(0.01, 0.01, 0.02) }, { grossProfit: range(-500, 0, 0) }, { grossProfit: range(0, 0, 1000) },
    { grossProfit: range(0, 1000, 1000) }, { probability: fixed(0) }, { compute: fixed(0), media: range(5, 5, 9) },
    { grossProfit: range(0, 1e200, 1e200), weeks: range(0, 0, 1e9) },
  ];
  const walk = (value: unknown): void => {
    if (typeof value === "number") assert.ok(Number.isFinite(value), String(value));
    else if (value !== null && typeof value === "object") Object.values(value).forEach(walk);
  };
  const result = rank(plan(edges.map((inputs, i) => bet(`b-${i}`, inputs))));
  assert.equal(result.ranked.length, edges.length);
  walk(result);
});

test("no bets gives an empty ranking", () => {
  assert.deepEqual(rank(plan([])), { ranked: [], findOutFirst: [], vetoed: [], notes: [], closeCall: null });
});

/** A bet with a fixed cost, and a fixed gross profit times probability. Its score is profit / cost. */
const simple = (id: string, profit: number, cost: number): Bet => bet(id, { grossProfit: fixed(profit), probability: fixed(1), compute: fixed(cost) });
const funding = (bets: Bet[], changes: Partial<Bets>) => rank(plan(bets, changes)).ranked.map(({ id, funded, why }) => ({ id, funded, why }));

test("budget goes down the ranking, and a bet that does not fit is skipped for the next one that does", () => {
  const result = funding([simple("a", 5000, 100), simple("b", 12_000, 300), simple("c", 3000, 150), simple("d", 500, 50)], { budgetUsd: 300 });
  assert.deepEqual(result.map(({ id, funded }) => [id, funded]), [["a", true], ["b", false], ["c", true], ["d", true]]);
  assert.match(result[0]!.why, /^Funded.*\$100.*\$300/);
  assert.match(result[1]!.why, /^Not funded.*cost about \$300.*\$200 of the budget is left/);
  assert.match(result[3]!.why, /^Funded.*\$50.*\$50/, "a cost equal to the budget left still fits");
});

test("the budget pays for work and media, not for waiting or for a risk", () => {
  const slow = bet("slow", { grossProfit: fixed(5000), compute: fixed(8), media: fixed(2), weeklyDelayLoss: fixed(100), weeks: fixed(6), riskProbability: fixed(0.5), riskLoss: fixed(400) });
  const [first] = rank(plan([slow], { budgetUsd: 500 })).ranked;
  assert.equal(first!.costUsd.middle, 810, "the score still counts all four");
  assert.equal(first!.spendUsd.middle, 10);
  assert.equal(first!.funded, true);
  assert.match(first!.why, /^Funded.*work and media cost about \$10, and \$500/);
  const next = rank(plan([slow, simple("small", 100, 490)], { budgetUsd: 500 })).ranked;
  assert.deepEqual(next.map((b) => b.funded), [true, true], "only the $10 left the budget");
});

test("a bet that earns too little gets no budget, however good its score", () => {
  const result = funding([simple("a", 49, 1), simple("b", 50, 10)], { minExpectedGrossProfitUsd: 50 });
  assert.deepEqual(result.map(({ id, funded }) => [id, funded]), [["a", false], ["b", true]]);
  assert.match(result[0]!.why, /^Not funded.*earn about \$49.*\$50 minimum/);
});

test("the last cents of a budget are not lost to rounding", () => {
  const result = funding([simple("a", 3, 0.1), simple("b", 4, 0.2), simple("c", 3, 0.3)], { budgetUsd: 0.6 });
  assert.deepEqual(result.map((b) => b.funded), [true, true, true]);
});

test("funding is decided on the middle of the range, not on the likely value", () => {
  // Likely cost $100, but half of the draws cost more than about $346.
  const funded = (budgetUsd: number): boolean => only(bet("a", { compute: range(50, 100, 1000) }), { budgetUsd }).funded;
  assert.equal(funded(330), false);
  assert.equal(funded(360), true);
});

const learnable = (costToLearn: number, r: Range): Range => ({ ...r, costToLearn });
/** Its score is a triangle from 0 to 20 with the peak at 10, so it beats 12 in 32% of draws and 11.5 in 36%. */
const SWINGS = bet("swings", { grossProfit: range(0, 1000, 2000), probability: fixed(1) });

test("the leaders are a close call when the second beats the first in at least one draw in three", () => {
  assert.equal(rank(plan([simple("steady", 1200, 100), SWINGS])).closeCall, null);
  const { closeCall } = rank(plan([simple("steady", 1150, 100), SWINGS]));
  assert.deepEqual(closeCall!.between, ["steady", "swings"]);
  assert.match(closeCall!.message, /"Bet swings" comes out ahead in 36% of the simulations/);
});

test("a close call names the input that explains most of the difference, from either leader", () => {
  const { closeCall } = rank(plan([simple("steady", 1150, 100), SWINGS]));
  assert.equal(closeCall!.learn.bet, "swings");
  assert.equal(closeCall!.learn.input, "grossProfit");
  near(closeCall!.learn.share, 1, 0.001);
  assert.equal("costToLearn" in closeCall!.learn, false);
  assert.match(closeCall!.message, /gross profit of "Bet swings".*100% of the difference/);

  const unsure = bet("unsure", { grossProfit: range(1900, 2000, 2100), probability: range(0.1, 0.5, 0.9), weeks: range(1, 2, 30) });
  const { learn } = rank(plan([unsure, simple("steady", 980, 100)])).closeCall!;
  assert.deepEqual([learn.bet, learn.input], ["unsure", "probability"]);
  assert.ok(learn.share > 0.9 && learn.share < 1, String(learn.share));
});

test("when a cost to learn is given, the best value per dollar is named, and the message says so", () => {
  const unsure = (profitCost: number, chanceCost?: number): Bet => bet("unsure", {
    grossProfit: learnable(profitCost, range(1000, 2000, 3000)),
    probability: chanceCost === undefined ? range(0.1, 0.5, 0.9) : learnable(chanceCost, range(0.1, 0.5, 0.9)),
  });
  const call = (b: Bet) => rank(plan([b, simple("steady", 960, 100)])).closeCall!;

  const cheap = call(unsure(5, 90));
  assert.deepEqual([cheap.learn.input, cheap.learn.costToLearn], ["grossProfit", 5]);
  assert.match(cheap.message, /gross profit of "Bet unsure".*most per dollar.*\$5/);
  assert.match(cheap.message, /chance of success of "Bet unsure" explains more.*\$90/);

  assert.equal(call(unsure(10, 15)).learn.input, "probability", "the cheapest answer is not always the best value");
  assert.equal(call(unsure(1000, 1000)).learn.input, "probability");
  assert.doesNotMatch(call(unsure(1000, 1000)).message, /explains more/);

  const partlyPriced = call(unsure(10));
  assert.equal(partlyPriced.learn.input, "probability", "a price that is missing does not take an input off the list");
  assert.match(partlyPriced.message, /chance of success of "Bet unsure".*first.*Nobody has said what it costs to learn/);

  const free = call(unsure(0, 10));
  assert.deepEqual([free.learn.input, free.learn.costToLearn], ["grossProfit", 0]);
  assert.ok(Number.isFinite(free.learn.share));
});

test("an answer that costs more than trying the leader is not worth buying", () => {
  const dear = { ...SWINGS, inputs: { ...SWINGS.inputs, grossProfit: learnable(1_000_000, range(0, 1000, 2000)) } };
  const { message, learn } = rank(plan([dear, simple("steady", 1150, 100)])).closeCall!;
  assert.equal(learn.costToLearn, 1_000_000);
  assert.match(message, /costs \$1,000,000 to learn.*trying "Bet steady" costs about \$100.*Try/);
  assert.doesNotMatch(message, /worth learning first/);
});

test("a cheap answer that would change nothing is not worth learning", () => {
  // Nothing is lost per week, so the number of weeks cannot matter.
  const { learn } = rank(plan([{ ...SWINGS, inputs: { ...SWINGS.inputs, weeks: learnable(1, range(1, 2, 9)) } }, simple("steady", 1150, 100)])).closeCall!;
  assert.equal(learn.input, "grossProfit");
});

test("there is no close call without two uncertain leaders to compare", () => {
  assert.equal(rank(plan([SWINGS])).closeCall, null);
  assert.equal(rank(plan([simple("a", 100, 10), simple("b", 100, 10)])).closeCall, null, "an exact tie has nothing to learn");
  assert.equal(rank(plan([SWINGS, { ...SWINGS, id: "vetoed", vetoes: ["Breaks the forum rules"] }])).closeCall, null);
});
