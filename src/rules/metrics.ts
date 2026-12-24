import type { Bet, BetInput, Range } from "../types.ts";
import { nearlySame } from "../score.ts";
import { BET_INPUTS, NO_DENOMINATOR, UNKNOWN } from "../types.ts";
import { isRealDay } from "./days.ts";
import type { Facts, Found, Rule } from "./facts.ts";

/** Longer than this, it is a set of rules and no name, and nobody can read the table in the brief. */
const LONGEST_NAME = 80;

export const metricComplete: Rule = ({ pkg }) => {
  const metrics = pkg.metrics?.metrics ?? [];
  const found: Found[] = metrics.some((metric) => metric.role === "success") ? []
    : [{ where: "metrics.json", message: "No metric measures success. Add at least one success metric before any asset is made." }];
  for (const metric of metrics) {
    const at = (message: string): void => void found.push({ where: `metric:${metric.id}`, message });
    const { name, unit, denominator, baseline, direction, kill, target, decideOn } = metric;
    if (name.length > LONGEST_NAME) at(`The name has ${name.length} characters. Name the metric in at most ${LONGEST_NAME}. What is counted belongs into the numerator and the denominator, and what happens at a limit into the learning layer and the plan by day.`);
    if (unit === "share") {
      if (denominator === NO_DENOMINATOR) at("A share is a part of something. Say of what in the denominator, or use the unit \"count\" for a total.");
      const outside = [baseline, target, kill].find((level) => level !== UNKNOWN && (level < 0 || level > 1));
      if (outside !== undefined) at(`A share lies between 0 and 1, so its level cannot be ${outside}. Write 40% as 0.4, or use the unit "count" for a number of people or things.`);
    }
    if (direction === "up" ? kill >= target : kill <= target) {
      at(`The kill level ${kill} must be ${direction === "up" ? "below" : "above"} the target ${target}, because this metric should go ${direction}.`);
    }
    if (!isRealDay(decideOn)) at(`The decision date ${decideOn} is not a real day. Correct it.`);
    else if (decideOn <= pkg.meta.created) at(`The decision date ${decideOn} is not after ${pkg.meta.created}, when the package was made. Choose a later day.`);
  }
  return found;
};

const PROBABILITIES: readonly BetInput[] = ["probability", "riskProbability"];
const NEVER_NEGATIVE: readonly BetInput[] = ["compute", "media", "weeklyDelayLoss", "weeks", "riskLoss"];

function rangeMistake(input: BetInput, { low, likely, high }: Range): string | null {
  if (low > likely || likely > high) return `The low, likely and high values ${low}, ${likely} and ${high} are not in order. Correct them.`;
  if (PROBABILITIES.includes(input) && (low < 0 || high > 1)) return "A probability must lie between 0 and 1. Correct the range.";
  if (input === "reuse" && (low < 1 || high > 3)) return "Reuse must lie between 1 and 3. Correct the range.";
  if (NEVER_NEGATIVE.includes(input) && low < 0) return "A cost, a loss or a time cannot be below zero. Correct the range.";
  // Nothing is a known amount, and so is using something once.
  const exact = low === high && (low === 0 || (input === "reuse" && low === 1));
  if (nearlySame(low, high) && !exact) return `The range from ${low} to ${high} is as good as a single number. Give a low and a high value that show how sure you are.`;
  return null;
}

/** Reuse multiplies the whole score. So it counts only what somebody has seen. */
const unseenReuse = ({ pkg }: Facts, { high, claims }: Range): boolean =>
  high > 1 && claims.every((id) => (pkg.claims.get(id)?.class ?? "hypothesized") === "hypothesized");

const betMistakes = (facts: Facts, bet: Bet): Found[] => {
  const { pkg } = facts;
  const { compute, media } = bet.inputs;
  const free = compute !== "unknown" && media !== "unknown" && compute.low + media.low <= 0;
  return [
    ...(free ? [{ where: `bet:${bet.id}`, message: "Compute and media together can cost nothing. Give at least one of them a low value above zero." }] : []),
    ...BET_INPUTS.flatMap((input) => {
      const range = bet.inputs[input];
      if (range === "unknown") return [];
      const where = `bet:${bet.id}.${input}`;
      const mistake = rangeMistake(input, range);
      return [
        ...(mistake ? [{ where, message: mistake }] : []),
        ...(input === "reuse" && unseenReuse(facts, range)
          ? [{ where, message: "Reuse above 1 rests on a guess here. Cite a claim that shows such reuse, or write 1 as the low, likely and high value." }] : []),
        ...range.claims.filter((id) => !pkg.claims.has(id)).map((id) => ({ where, message: `This range cites "${id}", which does not exist. Add that claim or cite another one.` })),
      ];
    }),
  ];
};

export const scoreRanges: Rule = (facts) => (facts.pkg.bets?.bets ?? []).flatMap((bet) => betMistakes(facts, bet));
