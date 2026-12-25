import { evidence, figures, isMoney, type Figure } from "../../src/figures.ts";
import { normalize } from "../../src/text.ts";

/** Halves, hundredths, and the sizes of the units of time, length and volume. */
const CONSTANTS = [1, 2, 7, 10, 12, 24, 30, 52, 60, 100, 365, 1000];
const MOST_NUMBERS = 6;

/** Works out a sum of plain numbers with + - * / and brackets. Null when it is anything else. */
export function workOut(sum: string): { value: number; numbers: number[] } | null {
  const tokens = sum.replace(/\s+/gu, "").match(/\d+(?:\.\d+)?|[-+*/()]/gu) ?? [];
  if (!tokens.length || tokens.join("") !== sum.replace(/\s+/gu, "")) return null;
  const numbers: number[] = [];
  let at = 0;
  const one = (): number => {
    const token = tokens[at++];
    if (token === "(") {
      const inside = terms();
      return tokens[at++] === ")" ? inside : NaN;
    }
    const value = Number(token ?? NaN);
    numbers.push(value);
    return value;
  };
  const factors = (): number => {
    let value = one();
    while (tokens[at] === "*" || tokens[at] === "/") value = tokens[at++] === "*" ? value * one() : value / one();
    return value;
  };
  const terms = (): number => {
    let value = factors();
    while (tokens[at] === "+" || tokens[at] === "-") value = tokens[at++] === "+" ? value + factors() : value - factors();
    return value;
  };
  const value = terms();
  return at === tokens.length && Number.isFinite(value) ? { value, numbers } : null;
}

type Kind = "money" | "share" | "times" | "span" | "count" | "once";
/** What a number measures. A plain count has no unit, a span is a length of time, and `once` is the 1 in "a month". `unit` is the currency of a price. */
type Measure = { kind: Kind; unit?: string; due?: string };
const measureOf = (figure: Figure): Measure => {
  const units = figure.readings.map(({ unit }) => unit);
  const kind = isMoney(figure) ? "money" : units.includes("%") ? "share" : units.includes("x") ? "times" : units.every(Boolean) ? "span" : "count";
  return { kind, ...(kind === "money" && { unit: units.find(Boolean)! }), ...(figure.due !== undefined && { due: figure.due }) };
};
/** The numbers that some texts hold, each with everything that it measures there. */
export type Known = ReadonlyMap<number, readonly Measure[]>;
/** How often the shorter period of a price fits into the longer one. */
const PERIODS: Readonly<Record<string, number>> = { "per day per week": 7, "per day per month": 30, "per day per year": 365, "per week per year": 52, "per month per year": 12 };
/** "Once a month" and "in about an hour" hold a 1, from which a sum over a year starts. It counts nothing but time. */
const ONCE = /\b(?:once|(?:an?|each|every|per) (?:minute|hour|day|week|month|quarter|year))\b/iu;
const TIMES = new Set([1, 7, 12, 24, 30, 52, 60, 365]);
/** "One tablespoon" and "half a liter". */
const PARTS: readonly (readonly [RegExp, number])[] = [[/\bone\b/iu, 1], [/\btwice\b/iu, 2], [/\bhalf\b/iu, 2], [/\bthirds?\b/iu, 3], [/\bquarters?\b/iu, 4]];

/** Every number as the texts write it: the 6 of "6 a.m.", the 83 of "83%", and the 2 of "half a liter". */
export function numbersIn(texts: readonly string[]): Known {
  const known = new Map<number, Measure[]>();
  const add = (value: number, measure: Measure): void => void known.set(value, [...(known.get(value) ?? []), measure]);
  const digitsIn = (text: string): number[] => (text.replace(/(?<=\d),(?=\d{3})/gu, "").match(/\d+(?:\.\d+)?/gu) ?? []).map(Number);
  for (const text of texts) {
    const found = evidence(text);
    for (const figure of found) {
      if (figure.kind !== "date") for (const { value } of figure.readings) add(value, measureOf(figure));
      // A day or a year counts nothing. An hour of the day does.
      else if (figure.readings.every(({ unit }) => unit === "time")) for (const value of digitsIn(figure.shown)) add(value, { kind: "span" });
    }
    const rest = found.map(({ shown }) => shown).sort((a, b) => b.length - a.length).reduce((left, shown) => left.replaceAll(shown, "_"), normalize(text));
    for (const value of digitsIn(rest)) add(value, { kind: "count" });
    for (const [word, value] of PARTS) if (word.test(text)) add(value, { kind: "count" });
    if (ONCE.test(text)) add(1, { kind: "once" });
    // What is free costs 0. The judge reads for whom and for how long.
    if (/\b(?:free|no charge)\b/iu.test(text)) add(0, { kind: "money" });
  }
  return known;
}

/**
 * Whether a figure is the result of a sum that uses only known numbers. The sum may be a single one. At least one number has to come
 * from the material, and the right kind of it: dollars come from dollars, a share comes from a share or from one amount over another, and
 * 30 days or $30 give no "30 states". A price for a month becomes one for a year only when the sum says so.
 */
export function follows(shown: string, sum: string, known: Known): boolean {
  const result = workOut(sum);
  if (!result || result.numbers.length > MOST_NUMBERS || !result.numbers.every((number) => known.has(number) || CONSTANTS.includes(number))) return false;
  const given = result.numbers.flatMap((number) => known.get(number) ?? []);
  const uses = (...kinds: Kind[]): boolean => given.some(({ kind }) => kinds.includes(kind));
  const isRatio = sum.includes("/") && new Set(result.numbers.filter((number) => known.get(number)?.some(({ kind }) => kind !== "once"))).size >= 2;
  const isOften = uses("once") && result.value > 1 && result.numbers.every((number) => TIMES.has(number));
  return figures(shown).some((figure) => {
    const { kind, due, unit } = measureOf(figure);
    const prices = given.filter((measure) => measure.kind === "money" && (measure.unit === undefined || measure.unit === unit));
    const isInTime = !due || prices.some((price) => !price.due || price.due === due || [`${price.due} ${due}`, `${due} ${price.due}`].some((pair) => result.numbers.includes(PERIODS[pair] ?? NaN)));
    const rests = kind === "money" ? prices.length > 0 && isInTime : isRatio || (kind === "span" ? isOften || uses("span", "count") : uses(kind) || (kind === "count" && isOften));
    return rests && figure.readings.some(({ value }) => Math.abs(value - result.value) <= 0.005 * Math.max(1, Math.abs(value)));
  });
}
