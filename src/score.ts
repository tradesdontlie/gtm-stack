import { sha256 } from "./canonical.ts";
import { BET_INPUTS, UNKNOWN, type Bet, type BetInput, type Bets, type Range } from "./types.ts";

export type Scored = {
  id: string;
  name: string;
  /** 10th, 50th and 90th percentile. */
  score: { low: number; middle: number; high: number };
  /** Middle of gross profit times probability. */
  expectedGrossProfitUsd: number;
  /** All four costs, which the score divides by. */
  costUsd: { low: number; middle: number; high: number };
  /** Work and media only. This is what the budget pays. */
  spendUsd: { low: number; middle: number; high: number };
  /** How often this bet scores best. A warning light, never the ranking: splitting a bet into variants changes it. */
  bestShare: number;
  funded: boolean;
  /** Why it got or did not get budget. */
  why: string;
};
export type Ranking = {
  ranked: Scored[];
  /** Bets with unknown inputs. They are never scored. */
  findOutFirst: { id: string; name: string; missing: BetInput[] }[];
  vetoed: { id: string; name: string; vetoes: string[] }[];
  /** What a reader of the order should know: options with the same numbers, and a leader that only its high values put first. */
  notes: string[];
  /** Set when the first two bets often change places. `between` and `learn.bet` are bet IDs, leader first. */
  closeCall: null | {
    between: [string, string];
    /** `share` is how much of the difference between the two this input explains alone, from 0 to 1. */
    learn: { bet: string; input: BetInput; share: number; costToLearn?: number };
    message: string;
  };
};

const LABELS: Readonly<Record<BetInput, string>> = {
  grossProfit: "gross profit",
  probability: "chance of success",
  reuse: "reuse",
  compute: "compute cost",
  media: "media cost",
  weeklyDelayLoss: "profit lost per week of delay",
  weeks: "number of weeks until the result",
  riskProbability: "chance that the risk happens",
  riskLoss: "loss if the risk happens",
};

type Ranges = Record<BetInput, Range>;
type Draws = { score: Float64Array; profit: Float64Array; cost: Float64Array; spend: Float64Array };
/** An option in the ranking. `luck` names its own random numbers, for comparing it with the others. */
type Entrant = { bet: Bet; luck: number; score: Float64Array };

/** Set here and not by the author of the options, who could try seeds until the order suits. */
const DRAWS = 20_000;
/** Every option is scored with the same random numbers. So its place depends on its ranges, and not on its name or on chance. */
const SHARED = 0;

const missingInputs = (bet: Bet): BetInput[] => BET_INPUTS.filter((input) => bet.inputs[input] === UNKNOWN);

/** The bet's ranges, or an error when they could give a score that is infinite or not a number. */
function scorable({ name, inputs }: Bet): Ranges {
  const ranges = inputs as Ranges;
  for (const input of BET_INPUTS) {
    const { low, likely, high } = ranges[input];
    if (!(low <= likely && likely <= high)) {
      throw new Error(`The ${LABELS[input]} of "${name}" is out of order. Put the low value first, then the likely value, then the high value.`);
    }
    if (low < 0 && input !== "grossProfit") throw new Error(`The ${LABELS[input]} of "${name}" is below zero. Use zero or more.`);
  }
  const costAt = (end: "low" | "high"): number =>
    ranges.compute[end] + ranges.media[end] + ranges.weeklyDelayLoss[end] * ranges.weeks[end] + ranges.riskProbability[end] * ranges.riskLoss[end];
  if (costAt("low") <= 0) throw new Error(`"${name}" could cost nothing, so its score would have no limit. Give it a low cost above zero. Your time counts as a cost.`);
  const profit = Math.abs(ranges.grossProfit.low) + Math.abs(ranges.grossProfit.high);
  const limits = [costAt("high"), (profit * ranges.probability.high * ranges.reuse.high) / costAt("low")];
  if (!limits.every(Number.isFinite)) throw new Error(`"${name}" has numbers that are too large to score. Check their units.`);
  return ranges;
}

/** Random numbers from 0 to 1 (sfc32), always the same ones for the same input and `luck`. */
function stream(luck: number, input: BetInput): Float64Array {
  const hash = sha256(JSON.stringify([luck, input]));
  let [a, b, c, d] = [0, 8, 16, 24].map((at) => parseInt(hash.slice(at, at + 8), 16) | 0) as [number, number, number, number];
  const out = new Float64Array(DRAWS);
  for (let i = 0; i < DRAWS; i++) {
    const next = (a + b + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (((c << 21) | (c >>> 11)) + next) | 0;
    out[i] = (next >>> 0) / 2 ** 32;
  }
  return out;
}

/** The value below which a share `u` of the triangle lies. */
function triangle({ low, likely, high }: Range, u: number): number {
  const width = high - low;
  if (width === 0) return low;
  const peak = (likely - low) / width;
  return u < peak ? low + width * Math.sqrt(u * peak) : high - width * Math.sqrt((1 - u) * (1 - peak));
}

function simulate(ranges: Ranges, luck: number): Draws {
  const v = Object.fromEntries(
    BET_INPUTS.map((input) => [input, stream(luck, input).map((u) => triangle(ranges[input], u))]),
  ) as Record<BetInput, Float64Array>;
  const profit = v.grossProfit.map((value, i) => value * v.probability[i]!);
  const spend = v.compute.map((value, i) => value + v.media[i]!);
  const cost = spend.map((value, i) => value + v.weeklyDelayLoss[i]! * v.weeks[i]! + v.riskProbability[i]! * v.riskLoss[i]!);
  return { profit, cost, spend, score: profit.map((value, i) => (value * v.reuse[i]!) / cost[i]!) };
}

function percentiles(values: Float64Array): { low: number; middle: number; high: number } {
  const sorted = values.toSorted();
  const at = (share: number): number => sorted[Math.round(share * (sorted.length - 1))]!;
  return { low: at(0.1), middle: at(0.5), high: at(0.9) };
}

/** How often each bet has the best score. Bets that tie share the win. */
function bestShares(scores: readonly Float64Array[]): number[] {
  const wins = scores.map(() => 0);
  for (let i = 0; i < DRAWS; i++) {
    const row = scores.map((score) => score[i]!);
    const best = Math.max(...row);
    const tied = row.filter((score) => score === best).length;
    row.forEach((score, b) => { if (score === best) wins[b]! += 1 / tied; });
  }
  return wins.map((count) => count / DRAWS);
}

const cents = (usd: number): number => Math.round(usd * 100);
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", trailingZeroDisplay: "stripIfInteger" }).format;

/**
 * Goes down the ranking and funds each bet that earns enough and fits the budget left. Waiting and risk lower the score,
 * but nobody pays them out of the budget. Compares whole cents, because the reason shows cents.
 */
function fund(ranked: readonly Omit<Scored, "funded" | "why">[], budgetUsd: number, minimumUsd: number): Scored[] {
  let left = budgetUsd;
  return ranked.map((bet) => {
    const earns = bet.expectedGrossProfitUsd;
    const cost = cents(bet.spendUsd.middle) / 100;
    if (cents(earns) < cents(minimumUsd)) {
      return { ...bet, funded: false, why: `Not funded: it should earn about ${dollars(earns)} in gross profit, which is below the ${dollars(minimumUsd)} minimum.` };
    }
    if (cents(cost) > cents(left)) {
      return { ...bet, funded: false, why: `Not funded: its work and media cost about ${dollars(cost)}, and only ${dollars(left)} of the budget is left.` };
    }
    const why = `Funded: its work and media cost about ${dollars(cost)}, and ${dollars(left)} of the budget was left.`;
    left = Math.max(0, left - cost);
    return { ...bet, funded: true, why };
  });
}

/** The position of each value when sorted. */
function ranks(values: Float64Array): Float64Array {
  const out = new Float64Array(values.length);
  Uint32Array.from(values.keys()).sort((a, b) => values[a]! - values[b]!).forEach((at, position) => { out[at] = position; });
  return out;
}

function correlation(x: Float64Array, y: Float64Array): number {
  const mean = (values: Float64Array): number => values.reduce((sum, value) => sum + value, 0) / values.length;
  const [mx, my] = [mean(x), mean(y)];
  let [xy, xx, yy] = [0, 0, 0];
  for (let i = 0; i < x.length; i++) {
    const [dx, dy] = [x[i]! - mx, y[i]! - my];
    xy += dx * dy;
    xx += dx * dx;
    yy += dy * dy;
  }
  return xy / Math.sqrt(xx * yy);
}

/** Two bets are a close call when the second scores higher than the first in at least this share of draws. */
const CLOSE_CALL = 1 / 3;
const percent = (share: number): string => `${Math.round(share * 100)}%`;

function closeCall(leader: Entrant, second: Entrant, leaderSpendUsd: number): Ranking["closeCall"] {
  const difference = leader.score.map((score, i) => score - second.score[i]!);
  const secondWins = difference.filter((gap) => gap < 0).length / DRAWS;
  if (secondWins < CLOSE_CALL) return null;

  // Squared rank correlation. A stream value is its own percentile in the triangle, so it already ranks the input.
  const order = ranks(difference);
  const uncertain = [leader, second].flatMap(({ bet, luck }) => BET_INPUTS.flatMap((input) => {
    const { low, high, costToLearn } = bet.inputs[input] as Range;
    if (low === high) return [];
    const share = correlation(stream(luck, input), order) ** 2;
    return [{ bet, input, share, costToLearn, label: `The ${LABELS[input]} of "${bet.name}"` }];
  })).sort((x, y) => y.share - x.share);
  const largest = uncertain[0]!;

  // An input that explains under 1% is left out: a cheap answer that changes nothing is no bargain.
  const relevant = uncertain.filter((item) => item.share >= 0.01);
  // One missing price stops the comparison of prices. Otherwise leaving it out would take the input off the list.
  const comparable = relevant.length > 0 && relevant.every((item) => item.costToLearn !== undefined);
  // Share per dollar, compared by cross-multiplying so that a free answer does not divide by zero.
  const learn = comparable ? relevant.toSorted((x, y) => y.share * x.costToLearn! - x.share * y.costToLearn! || y.share - x.share)[0]! : largest;
  const { label, share, costToLearn } = learn;

  const advice = (): string[] => {
    const explains = `about ${percent(share)} of the difference`;
    if (costToLearn === undefined) return [`${label} is worth learning first: it explains ${explains}. Nobody has said what it costs to learn.`];
    if (costToLearn > leaderSpendUsd) {
      return [`${label} explains ${explains}, but it costs ${dollars(costToLearn)} to learn, and trying "${leader.bet.name}" costs about ${dollars(leaderSpendUsd)}. Try that instead of learning first.`];
    }
    return [
      `${label} is worth learning first: ${comparable ? "it tells you the most per dollar. It" : "it"} explains ${explains} and costs ${dollars(costToLearn)} to learn.`,
      ...(largest.label === label ? [] : [`${largest.label} explains more, about ${percent(largest.share)}, but it costs ${dollars(largest.costToLearn!)} to learn.`]),
    ];
  };
  return {
    between: [leader.bet.id, second.bet.id],
    learn: { bet: learn.bet.id, input: learn.input, share, ...(costToLearn !== undefined && { costToLearn }) },
    message: [`"${leader.bet.name}" and "${second.bet.name}" are a close call: "${second.bet.name}" comes out ahead in ${percent(secondWins)} of the simulations.`, ...advice()].join(" "),
  };
}

/** Two values that differ by less than 1% of the larger one. Nobody knows a number of a plan that well. */
export const nearlySame = (a: number, b: number): boolean => Math.abs(a - b) <= 0.01 * Math.max(Math.abs(a), Math.abs(b));
const sameNumbers = (a: Bet, b: Bet): boolean => BET_INPUTS.every((input) => {
  const [one, other] = [a.inputs[input] as Range, b.inputs[input] as Range];
  return (["low", "likely", "high"] as const).every((end) => nearlySame(one[end], other[end]));
});

function likelyScore({ inputs }: Bet): number {
  const at = (input: BetInput): number => (inputs[input] as Range).likely;
  return (at("grossProfit") * at("probability") * at("reuse")) / (at("compute") + at("media") + at("weeklyDelayLoss") * at("weeks") + at("riskProbability") * at("riskLoss"));
}

/** With honest ranges, the middle of the simulated scores stays near the score of the likely values. */
const STRETCHED = 3;

/** `ranked` is in the order of the ranking. `middle` is the score of the first one. */
function notes(ranked: readonly Bet[], middle: number): string[] {
  const groups = ranked.map((bet) => ranked.filter((other) => sameNumbers(bet, other))).filter((group, i) => group.length > 1 && group[0] === ranked[i]);
  const [first] = ranked;
  const likely = ranked.toSorted((a, b) => likelyScore(b) - likelyScore(a))[0];
  const stretched = first && likely && likelyScore(likely) > likelyScore(first) && !nearlySame(likelyScore(likely), likelyScore(first));
  const times = first ? middle / likelyScore(first) : 1;
  return [
    ...(!stretched && times > STRETCHED ? [`The score of "${first!.name}" is ${times.toFixed(0)} times what its likely values give, because its high ends are so far away. Check what the high values rest on.`] : []),
    ...(stretched ? [`"${first.name}" comes first only through the high ends of its ranges. By the likely values, "${likely.name}" would. Check what the high values rest on.`] : []),
    ...groups.map((group) => `${group.map(({ name }) => `"${name}"`).join(" and ")} have the same numbers, so their order means nothing. If they are one option, keep one. If not, say in the numbers how they differ.`),
  ];
}

/** Scores every bet whose inputs are all known, best middle score first. */
export function rank({ bets, budgetUsd, minExpectedGrossProfitUsd }: Bets): Ranking {
  const twice = bets.find((bet, i) => bets.findIndex((other) => other.id === bet.id) !== i);
  if (twice) throw new Error(`Two bets have the ID "${twice.id}". Give each bet its own ID.`);

  const vetoed = bets.filter((bet) => bet.vetoes.length > 0);
  const allowed = bets.filter((bet) => bet.vetoes.length === 0);
  const known = allowed.filter((bet) => missingInputs(bet).length === 0);

  const scored = known.map((bet) => {
    const ranges = scorable(bet);
    const { score, cost, spend, profit } = simulate(ranges, SHARED);
    return { bet, ranges, score: percentiles(score), costUsd: percentiles(cost), spendUsd: percentiles(spend), expectedGrossProfitUsd: percentiles(profit).middle };
  }).sort((a, b) => b.score.middle - a.score.middle || (a.bet.id < b.bet.id ? -1 : 1));
  // Two options do not have good luck on the same day, so each gets its own random numbers to be compared with.
  const entrants = scored.map(({ bet, ranges }, i): Entrant => ({ bet, luck: i + 1, score: simulate(ranges, i + 1).score }));
  const shares = bestShares(entrants.map(({ score }) => score));

  const [leader] = entrants;
  const second = entrants.find(({ bet }) => leader && !sameNumbers(leader.bet, bet));
  return {
    ranked: fund(scored.map(({ bet: { id, name }, ranges: _, ...numbers }, i) => ({ id, name, ...numbers, bestShare: shares[i]! })), budgetUsd, minExpectedGrossProfitUsd),
    findOutFirst: allowed.filter((bet) => !known.includes(bet)).map((bet) => ({ id: bet.id, name: bet.name, missing: missingInputs(bet) })),
    vetoed: vetoed.map(({ id, name, vetoes }) => ({ id, name, vetoes })),
    notes: notes(scored.map(({ bet }) => bet), scored[0]?.score.middle ?? 0),
    closeCall: leader && second ? closeCall(leader, second, scored[0]!.spendUsd.middle) : null,
  };
}
