import { normalize } from "./text.ts";
import type { Day } from "./types.ts";

type Reading = { value: number; unit: string };
export type Figure = {
  /** The words in the text, with the unit. */
  shown: string;
  /** What it can mean. In `10 or 20%` the 10 may be a percentage or a plain count. */
  readings: Reading[];
  kind: "digits" | "words" | "date";
  /** How often a price is due, when the words right after it say so. */
  due?: string;
};

// --- Units ----------------------------------------------------------------------

const YEAR = "calendar year";
/** A plain number may stand for one of these, and one of these for a plain number. Shares, money and multiples must match. */
const LOOSE = new Set(["", "second", "minute", "hour", "day", "week", "month", "year", YEAR]);
/** `12/24/2026` can prove December 24. A date never proves a count. */
const IN_DATES = new Set(["month of the year", "day of the month", "time"]);

const CURRENCIES: Record<string, string> = {
  US$: "$", USD: "$", DOLLAR: "$", DOLLARS: "$", EUR: "€", EURO: "€", EUROS: "€", GBP: "£", JPY: "¥", YEN: "¥", INR: "₹",
  C$: "CAD", CA$: "CAD", CAD: "CAD", A$: "AUD", AU$: "AUD", AUD: "AUD", CHF: "CHF",
};
const currency = (text: string): string => CURRENCIES[text.trim().toUpperCase()] ?? text.trim();
const CURRENCY_CODE = "USD|EUR|GBP|JPY|INR|CAD|AUD|CHF|NZD|SGD|HKD|MXN|CNY|BRL|ZAR|SEK|NOK|DKK|PLN|KRW";
const CURRENCY_WORD = `${CURRENCY_CODE}|dollars?|euros?|yen`;
const NOT_IN_WORD = String.raw`(?![\p{L}\p{N}])`;

/** What may stand right after a number, up to the unit it names. */
const UNITS: readonly [unit: string | null, source: string][] = [
  ["%", String.raw`%|(?:percent|per\scent|pct)${NOT_IN_WORD}`],
  ["x", String.raw`x(?![\p{L}\p{N}]|\s?\d)|times(?=\s(?:more|less|as|the|\p{L}{3,}er)\b)`],
  [null, String.raw`\p{Sc}(?!\s?\d)|(?:${CURRENCY_WORD})${NOT_IN_WORD}`],
  ...["second|sec", "minute|min", "hour|hr", "day", "week|wk", "month", "year|yr"].map((names): [string, string] =>
    [names.split("|")[0]!, `(?:${names})s?${NOT_IN_WORD}`]),
];
const UNIT = String.raw`\+?[\s-]?(?:${UNITS.map(([, source]) => source).join("|")})`;
const AFTER = UNITS.map(([unit, source]) => ({ unit, pattern: new RegExp(String.raw`^\+?[\s-]?(${source})`, "iu") }));

function unitAfter(text: string): { unit: string; length: number; isMoney: boolean } {
  for (const { unit, pattern } of AFTER) {
    const [whole, name] = pattern.exec(text) ?? [];
    if (whole !== undefined) return { unit: unit ?? currency(name!), length: whole.length, isMoney: unit === null };
  }
  return { unit: "", length: 0, isMoney: false };
}

const SCALE = "k|K|M|B|bn|mn|thousand|million|billion";
/** What makes the digits before it a quantity, and not a year, a day or the name of a part. */
const QUANTITY = String.raw`${UNIT}|\s?(?:${SCALE})\b`;

// --- Periods of a price -------------------------------------------------------------

const DUE = { d: "per day", w: "per week", m: "per month", q: "per quarter", y: "per year", a: "per year" };
const SPAN = "(?:day|week|wk|month|mo|quarter|year|yr|annum)";
/**
 * Only words that can belong to nothing but the price count. `$19, and fire twice a week`, `$19 a year ago`, `$19 weekly planner` and
 * `$19 once you sign up` name no period. What may stand in between: `per seat`, `less`, `billed`, `(`.
 */
const PERIOD = new RegExp(
  String.raw`^(?:\s(?:per|for\s(?:each|every))\s(?!${SPAN}\b)\p{L}+|\/(?!${SPAN}\b)\p{L}+|\s(?:less|more|off|cheaper)\b|[\s,(]+(?:billed|paid|charged|as\san?)\b)*[\s(-]*`
  + String.raw`(?:(?:(?:once\s)?(?:per|an?|each|every)[\s-]|\/\s?)(${SPAN})\b(?!\s(?:ago|earlier|later)\b)|(month)-to-month\b`
  + String.raw`|(?:(daily|weekly|monthly|quarterly|yearly|annual(?:ly)?)|once|one[\s-](?:time|off))(?=\s?(?:$|[^\s\p{L}]|(?:plan|price|fee|payment|subscription|membership|for|and|or|plus|with)\b))`
  + String.raw`|for\slife\b|(?:for\s)?lifetime\b)`, "iu");

function periodAfter(text: string): { due?: string; length: number } {
  const [whole, ...names] = PERIOD.exec(text) ?? [];
  if (whole === undefined) return { length: 0 };
  const name = names.find(Boolean)?.[0]!.toLowerCase() as keyof typeof DUE | undefined;
  return { due: name ? DUE[name] : "once", length: whole.length };
}

// --- Numbers ----------------------------------------------------------------------

const SCALES: Record<string, number> = { k: 1e3, K: 1e3, thousand: 1e3, M: 1e6, mn: 1e6, m: 1e6, million: 1e6, B: 1e9, bn: 1e9, billion: 1e9 };
const DIGITS = new RegExp(
  String.raw`((?:(?<!\p{L})\p{Lu}{1,3})?\p{Sc}\s?|(?<!\p{L})(?:${CURRENCY_CODE})\s?)?(\d{1,3}(?:,\d{3})+(?!\d)(?:\.\d+)?|\d+(?:\.\d+)?)`
  + String.raw`(?:\s?(${SCALE})\b|(?<=\p{Sc}\s?[\d.,]+)(m)\b)?`, "gu");

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const TEENS = ["ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const WORD_VALUES = new Map([...[...ONES, ...TEENS].map((word, i) => [word, i] as const), ...TENS.map((word, i) => [word, 20 + 10 * i] as const)]);
const MULTIPLIERS = new Map([["hundred", 100], ["dozen", 12]]);
const SMALL = String.raw`(?:(?:${TENS.join("|")})(?:[\s-](?:${ONES.slice(1).join("|")}))?|${[...TEENS, ...ONES].join("|")})${NOT_IN_WORD}`;
const MIDDLE = String.raw`(?:(?:${SMALL}[\s-])?(?:hundred|dozen)${NOT_IN_WORD}(?:\s(?:and\s)?${SMALL})?|${SMALL})`;
const BIG = String.raw`(?:thousand|million|billion)${NOT_IN_WORD}`;
const WORDS = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:(?:${MIDDLE}[\s-])?${BIG}(?:\s(?:and\s)?${MIDDLE})?|${MIDDLE})`, "giu");

function wordValue(words: string): number {
  let [total, part] = [0, 0];
  for (const word of words.toLowerCase().split(/[\s-]/u)) {
    if (MULTIPLIERS.has(word)) part = (part || 1) * MULTIPLIERS.get(word)!;
    else if (word in SCALES) [total, part] = [total + (part || 1) * SCALES[word]!, 0];
    else part += WORD_VALUES.get(word) ?? 0;
  }
  return total + part;
}

// --- Dates ------------------------------------------------------------------------

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTH = String.raw`(?<![\p{L}\p{N}])(${[...MONTHS, "Sept", ...MONTHS.map((name) => name.slice(0, 3))].flatMap((name) => [name, name.toUpperCase()]).join("|")})${NOT_IN_WORD}\.?`;
const DAYS = String.raw`(?<!\d)(\d{1,2})(?:st|nd|rd|th)?(?:\s?(?:-|to|and)\s?(\d{1,2})(?:st|nd|rd|th)?)?${NOT_IN_WORD}`;
const FULL_YEAR = String.raw`((?:19|20)\d{2})(?!\d)`;
/** Several things, as in `12 studios`. */
const THINGS = String.raw`\s(?:\p{Ll}{3,}s|people|men|women|children)\b`;
const DATES: readonly [pattern: RegExp, order: readonly ("year" | "month" | "day")[]][] = [
  [/(?<![\d-])(\d{4})-(\d{2})-(\d{2})(?:T[\d:.]+Z?)?(?!\d)/gu, ["year", "month", "day"]],
  [new RegExp(String.raw`${DAYS}\s(?:of\s)?${MONTH}(?:,?\s${FULL_YEAR})?`, "gu"), ["day", "day", "month", "year"]],
  [new RegExp(String.raw`${MONTH}\s${DAYS}(?:,?\s${FULL_YEAR}|(?!${THINGS}|${QUANTITY}))`, "gu"), ["month", "day", "day", "year"]],
  [new RegExp(String.raw`${MONTH},?\s${FULL_YEAR}`, "gu"), ["month", "year"]],
];
const DATE_UNITS = { year: YEAR, month: "month of the year", day: "day of the month" } as const;
const HALF = String.raw`\s?([ap])(?:m|\.m\.?)(?![\p{L}\p{N}])`;
/** `7:30`, `7 PM`, and the 7 in `7 to 9 p.m.` */
const TIME = new RegExp(
  String.raw`(?<![\d:.,\p{Sc}])(\d{1,2})(?::(\d{2})(?::\d{2})?(?![\d:])|(?=${HALF}|\s?(?:-|to|and)\s?\d{1,2}(?::\d{2})?${HALF}))(?:${HALF})?`, "giu");
/** On a clock of 24 hours. `7:30` alone can be in either half of the day. */
function timesOf(hour: number, minutes: number, half: string | undefined): Reading[] {
  const hours = hour < 1 || hour > 12 ? [hour] : [hour % 12, (hour % 12) + 12].filter((_, i) => !half || i === "ap".indexOf(half.toLowerCase()));
  return hours.map((h) => ({ value: h * 100 + minutes, unit: "time" }));
}
/** `2000 studios` is a count. `in 2000`, `2027 fair` and `our 2026 prices` are years. */
const LONE_YEAR = new RegExp(
  String.raw`(?<![\p{L}\d.,]|(?:\p{Sc}|${CURRENCY_CODE})\s?)(?:(?<=\b(?:in|since|by|until|before|after|during|early|late|mid|from)[\s-])|(?=20[1-3])|(?!\d{4}${THINGS}))${FULL_YEAR}(?!,\d{3}|\.\d|${QUANTITY})`, "giu");

// --- Digits that count nothing ------------------------------------------------------

const PARTS = "plan|step|stage|phase|part|chapter|section|lesson|module|level|tier|option|version|layer|rule|page|line|item|question|table|article|episode";
const PART_NUMBER = String.raw`\s\d{1,3}(?:\.\d+)*(?!\d|,\d{3}|${QUANTITY})`;
const NOT_COUNTS: readonly RegExp[] = [
  // `B2B`, `MP3` and `v1.0` are names. `USD19` and `x3` are numbers.
  new RegExp(String.raw`(?<![\p{L}\p{N}])(?!(?:${CURRENCY_CODE}|x)\d)\p{L}+\d[\p{L}\d]*(?:\.\d+)*`, "giu"),
  // `Plan 2` is a name. `At this stage 12 studios` is not.
  new RegExp(String.raw`(?<!\p{L})(?<!\b(?:this|that|the|each|every|a|an|our|your|any|one|per|no)\s)(?:${PARTS})${PART_NUMBER}`, "giu"),
  new RegExp(String.raw`(?<!\p{L})(?:${PARTS.replace(/\b\p{Ll}/gu, (letter) => letter.toUpperCase())})${PART_NUMBER}`, "gu"),
  /(?<!\d)24\/7(?:\/365)?(?!\d)/gu,
  // How an instruction or a list is laid out: "Cancel in two clicks", "5 ways to sort glazes".
  new RegExp(String.raw`(?<![\p{L}\p{N}\p{Sc}.,-])(?:\d{1,2}|${[...ONES, ...TEENS].join("|")})[\s-](?:steps?|clicks?|taps?|ways|things|reasons|questions)${NOT_IN_WORD}`, "giu"),
  /\d+(?:st|nd|rd|th)\b/giu,
  new RegExp(String.raw`(?<!\p{L})(?:${TENS.join("|")})-(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)\b`, "giu"),
];

/** Where the numbers of a list stand, such as `1. Kilns 2. Glazes`. One number alone is no list. */
function listNumbers(text: string): RegExpExecArray[] {
  let last = 0;
  const points = [...text.matchAll(/(?<![\p{L}\p{N}\p{Sc}.,-])\d{1,2}(?=[.)]\s)/gu)].filter(([n]) => {
    if (Number(n) !== 1 && Number(n) !== last + 1) return false;
    last = Number(n);
    return true;
  });
  return points.length > 1 ? points : [];
}

// --- Reading a text -----------------------------------------------------------------

type Placed = Figure & { at: number; end: number; raw?: number; scale?: number };

/** Every number in a text with its size and unit, and what is left of the text without them. */
function read(text: string): { figures: Placed[]; rest: string } {
  const plain = normalize(text);
  let rest = plain;
  const found: Placed[] = [];
  const drop = (at: number, end: number): void => { rest = rest.slice(0, at) + "_".repeat(end - at) + rest.slice(end); };
  const keep = (kind: Figure["kind"], at: number, end: number, readings: Reading[], more: Partial<Placed> = {}): void => {
    drop(at, end);
    found.push({ kind, at, end, shown: plain.slice(at, end).trim(), readings, ...more });
  };
  const priced = (at: number, end: number): Partial<Placed> => {
    const { due, length } = periodAfter(plain.slice(end));
    return due ? { due, shown: plain.slice(at, end + length).trim() } : {};
  };

  for (const [pattern, order] of DATES) {
    for (const match of rest.matchAll(pattern)) {
      for (const [i, part] of order.entries()) {
        const given = match[i + 1];
        if (given === undefined) continue;
        const value = /\d/u.test(given) ? Number(given) : MONTHS.findIndex((name) => name.slice(0, 3).toLowerCase() === given.slice(0, 3).toLowerCase()) + 1;
        keep("date", match.index, match.index + match[0].length, [{ value, unit: DATE_UNITS[part] }]);
      }
    }
  }
  for (const match of listNumbers(rest)) drop(match.index, match.index + match[0].length);
  for (const pattern of NOT_COUNTS) for (const match of rest.matchAll(pattern)) drop(match.index, match.index + match[0].length);
  for (const match of rest.matchAll(TIME)) {
    keep("date", match.index, match.index + match[0].length, timesOf(Number(match[1]), Number(match[2] ?? 0), match.at(-1)));
  }
  for (const match of rest.matchAll(LONE_YEAR)) keep("date", match.index, match.index + match[0].length, [{ value: Number(match[1]), unit: YEAR }]);

  for (const match of rest.matchAll(DIGITS)) {
    const [whole, before, digits, word, glued] = match;
    const end = match.index + whole.length;
    const after = unitAfter(rest.slice(end));
    // In `$29 month-to-month` the number is money. `$29 CAD` names its currency better.
    const unit = before && !after.isMoney ? currency(before) : after.unit;
    const [raw, scale] = [Number(digits!.replaceAll(",", "")), SCALES[word ?? glued ?? ""] ?? 1];
    const isMoney = before !== undefined || after.isMoney;
    keep("digits", match.index, end + after.length, [{ value: raw * scale, unit }], { raw, scale, ...(isMoney && priced(match.index, after.isMoney ? end + after.length : end)) });
  }
  for (const match of rest.matchAll(WORDS)) {
    const end = match.index + match[0].length;
    const after = unitAfter(rest.slice(end));
    const value = wordValue(match[0]);
    // "One artist", "one month" and "start from zero" count nothing that a reader would check.
    if (value <= 1 && LOOSE.has(after.unit)) continue;
    keep("words", match.index, end + after.length, [{ value, unit: after.unit }], { raw: value, scale: 1, ...(after.isMoney && priced(match.index, end + after.length)) });
  }
  const figures = found.sort((a, b) => a.at - b.at);
  shareUnits(figures, plain);
  return { figures, rest };
}

/** In `20-30%`, `$20-30` and `3 to 5 million` one unit or size stands for both ends. */
function shareUnits(figures: Placed[], text: string): void {
  for (const [i, second] of figures.entries()) {
    const first = figures[i - 1];
    if (first?.raw === undefined || second.raw === undefined) continue;
    const between = text.slice(first.end, second.at);
    const joint = /^\s?(-|to|or|and)\s?$/iu.exec(between)?.[1]?.toLowerCase();
    if (!joint) continue;
    const isRange = joint === "-" || joint === "to";
    const [a, b] = [first.readings[0]!, second.readings[0]!];
    // In `$10 to $50k` each end is complete.
    const value = first.scale === 1 && first.raw < second.raw && !(a.unit && b.unit) ? first.raw * second.scale! : a.value;
    const low = { value, unit: a.unit || b.unit };
    first.readings = isRange ? [low] : [a, low];
    // The dash in `$19 - 29 studios use it` may also separate two thoughts.
    if (isRange && !b.unit) second.readings = [...(between === " - " ? [b] : []), { value: b.value, unit: a.unit }];
  }
}

export const figures = (text: string): Figure[] => read(text).figures;

// --- Evidence ------------------------------------------------------------------------

/** `12 studios` and `90 templates` count the thing they name. `19 per studio` and `19 monthly` still wait for their unit. */
const NAMES_ITS_THING = /^\s(?!(?:per|each|every|an?|the|for|from|in|on|to|by|of|and|or|is|are|was|\p{Ll}+ly)\b)\p{Ll}/u;
const UNIT_NAMES = new RegExp(String.raw`(?<!\p{L})(?:(percent(?:age)?|pct)|${CURRENCY_WORD})(?!\p{L})|(%)|\p{Sc}`, "giu");

/**
 * What one source or one claim proves, from all its texts. A price that names its period in one of them has that period in the others too,
 * so a bare `$19` in the quote does not turn "$19 per month" into any price of $19.
 */
export function evidence(...texts: string[]): Figure[] {
  const found = texts.flatMap(shownBy);
  const priced = found.filter(({ due }) => due).flatMap(({ readings }) => readings);
  return found.map((figure) => (figure.due ? figure : { ...figure, readings: figure.readings.filter((bare) => !priced.some((price) => proves(price, bare))) }));
}

/** It also reads other ways to group digits, rows of a table, and a unit that stands in the head of a column. */
function shownBy(text: string): Figure[] {
  const plain = normalize(text);
  const grouped = plain.replace(/(?<![\d.,])\d{1,3}(?:(?:[ ']\d{3})+|(?:\.\d{3}){2,}|\.\d{3}(?=\s?(?:€|EUR)))(?![\d.,']?\d)/gu, (digits) => digits.replace(/[ .']/gu, ","));
  const isRow = /,(?!\d{3}(?!\d))\S/u.test(plain);
  return [...new Set([plain, grouped, isRow ? plain.replaceAll(",", ", ") : plain])].flatMap((form) => {
    const { figures: found, rest } = read(form);
    const units = [...rest.matchAll(UNIT_NAMES)].map(([name, word, sign]) => (word || sign ? "%" : currency(name)));
    return found.map((figure) => ({
      ...figure, readings: figure.readings.flatMap((reading) =>
        [reading, ...(reading.unit || NAMES_ITS_THING.test(rest.slice(figure.end)) ? [] : units.map((unit) => ({ ...reading, unit })))]),
    }));
  });
}

/** What the day of a claim proves: its year, month and day, and never a count. */
export const dayEvidence = (day: Day): Figure[] => figures(day);

const isSameSize = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a));
const proves = (known: Reading, said: Reading): boolean => (isSameSize(known.value, said.value) && (
  known.unit === said.unit
  || (known.unit === "" && (LOOSE.has(said.unit) || IN_DATES.has(said.unit)))
  || (said.unit === "" && LOOSE.has(known.unit))))
  // "From 7 to 9 in the evening" shows 7 PM.
  || (known.unit === "" && said.unit === "time" && known.value <= 12 && (known.value * 100) % 1200 === said.value % 1200);
const isSameAmount = (known: Figure, said: Figure): boolean => known.readings.some((a) => said.readings.some((b) => proves(a, b)));

/**
 * The figures that nothing in the evidence shows with the same size and unit, as they stand in the text. A price is also unproven
 * when everything that shows it names another period.
 */
export const unproven = (said: readonly Figure[], known: readonly Figure[]): string[] => [...new Set(said.flatMap((figure) => {
  const facts = known.filter((fact) => isSameAmount(fact, figure));
  if (facts.some(({ due }) => !due || !figure.due || due === figure.due)) return [];
  const periods = [...new Set(facts.map(({ due }) => due))];
  return `${figure.shown}${periods.length ? ` (the source says ${periods.join(" and ")})` : ""}`;
}))];

/** "Two reasons" and "three weeks" are how people write. "Two percent" and "2 studios" are facts. */
const isPassingCount = ({ kind, readings: [first] }: Figure): boolean => kind === "words" && first!.value <= 12 && LOOSE.has(first!.unit);
/** The numbers in a plan or a conclusion that need a claim. Days and times are its own. */
export const statedFigures = (text: string): Figure[] => figures(text).filter((figure) => figure.kind !== "date" && !isPassingCount(figure));
export const isMoney = ({ kind, readings }: Figure): boolean => kind !== "date" && readings.some(({ unit }) => !LOOSE.has(unit) && unit !== "%" && unit !== "x");
/** Shares, multiples and money. An instruction may count posts and hours, but one of these is a statement. */
export const strongFigures = (text: string): Figure[] => statedFigures(text).filter(({ readings }) => readings.some(({ unit }) => !LOOSE.has(unit)));
/** Counts below a hundred, as in "Ask 5 of them". An instruction may choose one, but a larger count says something about the world. */
export const smallCounts = (text: string): Figure[] => statedFigures(text).filter(({ readings }) => readings.every(({ unit, value }) => LOOSE.has(unit) && value < 100));
