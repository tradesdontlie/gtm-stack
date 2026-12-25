import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Forecast } from "./calibration.ts";
import { canonical, sha256, shortDigest } from "./canonical.ts";
import { announce, removed } from "./ledger.ts";
import { check, type Schema } from "./schema.ts";
import type { Sealer } from "./seal.ts";
import { signCommand, verifySignature } from "./signature.ts";
import { loadPackage, readInside, RESULTS_FOLDER } from "./store.ts";
import { contains, normalize, numbers, readable } from "./text.ts";
import { NO_DENOMINATOR, type Day, type Metric, type Package, type Sealed, type SourceLogEntry, type SourceRecord } from "./types.ts";

export const OUTCOMES_FILE = `${RESULTS_FOLDER}/outcomes.jsonl`;

/** Starts the note of every source that came out of a rehearsal. */
export const SIMULATION = "AutoGTM simulation";

export const EVIDENCE = ["market", "simulated", "synthetic"] as const;
/** `market` is what real buyers did, `simulated` comes from a rehearsal, `synthetic` was made up to test the tools. */
export type Evidence = (typeof EVIDENCE)[number];
/** Where the result stands: a file that `capture` or `supply` saved in the results folder, and the exact words in it. */
type Proof = { evidence: Evidence; source: { file: string; quote: string } };
export type MetricReading = Proof & {
  kind: "metric"; metric: string; day: Day;
  numerator: number;
  /** Left out for a total. */
  denominator?: number;
  /** The words of the quote that say what each number counts, so that "sales 20, refunds 21" cannot quietly become 20 of 21. */
  words: { numerator: string; denominator?: string };
};
export type BetResult = Proof & { kind: "bet"; bet: string; happened: boolean };
export type Outcome = MetricReading | BetResult;

const text: Schema = { type: "string", minLength: 1 };
const line = (kind: string, properties: Record<string, Schema>, optional: Record<string, Schema> = {}): Schema => {
  const source: Schema = { type: "object", properties: { file: text, quote: text }, required: ["file", "quote"], additionalProperties: false };
  const all = { kind: { const: kind }, ...properties, evidence: { enum: [...EVIDENCE] }, source };
  return { type: "object", properties: { ...all, ...optional }, required: Object.keys(all), additionalProperties: false };
};
export const OUTCOME: Schema = {
  anyOf: [
    line("metric", {
      metric: { $ref: "#/$defs/id" }, numerator: { type: "number", minimum: 0 }, day: { $ref: "#/$defs/day" },
      words: {
        type: "object", properties: { numerator: text, denominator: text }, required: ["numerator"], additionalProperties: false,
        description: "The words inside the quote that say what each number counts, such as \"Saved a recipe: 8\" or the heading of its column.",
      },
    }, { denominator: { type: "number", exclusiveMinimum: 0, description: "Left out when the metric is a total." } }),
    line("bet", { bet: { $ref: "#/$defs/id" }, happened: { type: "boolean" } }),
  ],
};

function named<T extends { id: string }>(kind: string, id: string, known: readonly T[]): T {
  const found = known.find((item) => item.id === id);
  if (!found) throw new Error(`The package has no ${kind} "${id}". Use one of these: ${known.map((item) => item.id).join(", ") || "none yet"}.`);
  return found;
}

function refuseImpossible(pkg: Package, reading: MetricReading, today: Day): void {
  const { numerator, denominator, day } = reading;
  const metric = named("metric", reading.metric, pkg.metrics?.metrics ?? []);
  if (metric.denominator === NO_DENOMINATOR) {
    if (denominator !== undefined) throw new Error(`"${metric.name}" is a total and is not divided by anything, so leave the denominator out.`);
  } else if (denominator === undefined) throw new Error(`"${metric.name}" needs a denominator: ${metric.denominator}.`);
  if (metric.unit === "share" && denominator !== undefined) {
    if (![numerator, denominator].every(Number.isInteger)) throw new Error(`${numerator} of ${denominator} cannot be right for "${metric.name}": a share counts people or things, so both numbers must be whole.`);
    if (numerator > denominator) throw new Error(`${numerator} of ${denominator} cannot be right for "${metric.name}": the numerator of a share cannot be more than its denominator. Check that both count the same people.`);
  }
  if (new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) !== day) throw new Error(`${day} is not a day in the calendar.`);
  if (day > today) throw new Error(`${day} is in the future. Give the day on which the numbers were read.`);
}

/** What the log of the results folder says was saved there. Check the seal before you trust an entry. */
export function resultSources(root: string): Sealed<SourceLogEntry>[] {
  const log = readInside(root, `${RESULTS_FOLDER}/sources/log.jsonl`);
  return log ? new TextDecoder().decode(log).split("\n").filter(Boolean).map((text) => JSON.parse(text) as Sealed<SourceLogEntry>) : [];
}

/** The record of the file behind a result. Throws when our program did not save it or when it changed since. */
export function sourceOf(root: string, { source: { file } }: Outcome, sealer: Sealer): SourceRecord {
  const record = resultSources(root).find((entry): entry is Sealed<SourceRecord> => entry.kind === "source" && entry.file === file && sealer.valid(entry));
  if (!record) throw new Error(`There is no saved source "${file}" for results. Save the export or page first, with "results" as its place.`);
  const bytes = readInside(root, `${RESULTS_FOLDER}/${file}`);
  if (!bytes || sha256(bytes) !== record.sha256) throw new Error(`The source "${file}" was changed or removed after it was saved. Save it again under a new name.`);
  return record;
}

/** The words are shown to the owner beside what the metric counts. So they have to be words, and they have to belong to the number. */
function refuseWrongWords({ source: { quote }, words, ...outcome }: MetricReading): void {
  if (outcome.denominator !== undefined && words.denominator === undefined) throw new Error("Give the words for the denominator too: the part of the quote that says what it counts.");
  for (const part of ["numerator", "denominator"] as const) {
    const [number, said] = [outcome[part], words[part]];
    if (number === undefined || said === undefined) continue;
    if (!contains(normalize(quote), said)) throw new Error(`"${said}" is not in the quote. Copy from the quote the words that say what ${number} counts.`);
    if (!/\p{L}/u.test(said)) throw new Error(`"${said}" does not say what the number counts. Add the words that stand with it, or the heading of its column.`);
    // In "7-day activated teams" and "Q1 revenue" the number is part of a name.
    const beside = numbers(said.replace(/\d+-\p{L}|\p{L}\d+/gu, ""));
    if (beside.length && !beside.includes(String(number))) throw new Error(`"${said}" stands beside another number than ${number}. Give the words that belong to ${number}.`);
  }
  if (words.denominator !== undefined && normalize(words.numerator) === normalize(words.denominator)) throw new Error("The numerator and the denominator have the same words, so nobody can see what each one counts. Give each number its own words.");
}

function refuseUnproven(root: string, outcome: Outcome, sealer: Sealer): void {
  const { file, quote } = outcome.source;
  const record = sourceOf(root, outcome, sealer);
  if (record.origin === "operator-supplied" && record.note.startsWith(SIMULATION) && outcome.evidence !== "simulated") {
    throw new Error(`${file} came out of a rehearsal, so its evidence is "simulated" and never "${outcome.evidence}".`);
  }
  if (!contains(readable(readFileSync(join(root, RESULTS_FOLDER, file))), quote)) throw new Error(`The quote "${quote}" is not in ${file}. Copy the words exactly as they stand there.`);
  if (outcome.kind !== "metric") return;
  const quoted = numbers(quote);
  const missing = [outcome.numerator, outcome.denominator].filter((number) => number !== undefined && !quoted.includes(String(number)));
  if (missing.length) throw new Error(`The quote does not show ${missing.join(" or ")}. Quote the passage that has every number. If the source only has single rows, ask the owner for the totals.`);
  refuseWrongWords(outcome);
}

const describe = (outcome: Outcome): string => (outcome.kind === "bet" ? `${outcome.bet} ${outcome.happened ? "came true" : "did not come true"}`
  : `${outcome.metric}: ${outcome.numerator}${outcome.denominator === undefined ? "" : ` of ${outcome.denominator}`}`);

/**
 * Adds one result to the log in the results folder. The approval does not sign that folder, so results can arrive later.
 * The decision log names the result first, so one that went badly cannot be removed unseen.
 */
export function recordOutcome(root: string, outcome: Outcome, { sealer, now }: { sealer: Sealer; now: () => Date }): Sealed<Outcome> {
  const mistakes = check(OUTCOME, outcome, "result");
  if (mistakes.length) throw new Error(`The result is not in the right form: ${mistakes.join("; ")}.`);
  const { pkg, problems } = loadPackage(root);
  if (!pkg) throw new Error(`The package cannot be read: ${problems.map((p) => `${p.where}: ${p.message}`).join("; ")}`);
  const earlier = recorded(pkg, sealer);

  if (outcome.kind === "metric") refuseImpossible(pkg, outcome, now().toISOString().slice(0, 10));
  else {
    const { id } = named("bet", outcome.bet, pkg.bets?.bets ?? []);
    const last = resultOf(earlier, id, outcome.evidence);
    if (last && canonical(last) === canonical(outcome)) throw new Error(`The bet "${id}" already has this ${outcome.evidence} result. Record another one only to correct it. The earlier one stays in the log.`);
  }
  refuseUnproven(root, outcome, sealer);

  const sealed = sealer.seal(outcome);
  announce(root, sealed.seal, {
    at: now().toISOString(), decision: `Result recorded (${outcome.evidence}), ${describe(outcome)}`,
    why: `It was read in ${RESULTS_FOLDER}/${outcome.source.file}: "${outcome.source.quote}"`, evidence: OUTCOMES_FILE,
  });
  appendFileSync(join(root, OUTCOMES_FILE), `${JSON.stringify(sealed)}\n`, { flush: true });
  return sealed;
}

function unseal(text: string, sealer: Sealer): Outcome | null {
  try {
    const record = JSON.parse(text) as Sealed<Outcome>;
    if (!sealer.valid(record)) return null;
    const { seal: _, ...outcome } = record;
    return check(OUTCOME, outcome).length ? null : (outcome as Outcome);
  } catch {
    return null;
  }
}

/** Every recorded result, in order. Throws when a line was not written by `recordOutcome`, was changed since, or is gone. */
export function readOutcomes(pkg: Pick<Package, "read" | "decisions">, sealer: Sealer): Outcome[] {
  const outcomes = recorded(pkg, sealer);
  const [gone] = removed(pkg.decisions, OUTCOMES_FILE, outcomes.map((outcome) => sealer.seal(outcome).seal));
  if (gone) {
    throw new Error(`A result was removed from ${OUTCOMES_FILE}. The decision log still names it in row ${gone.row}: "${gone.decision}". `
      + "Record it again with gtm_outcome, because a result that went badly has to stay.");
  }
  return outcomes;
}

function recorded(pkg: Pick<Package, "read">, sealer: Sealer): Outcome[] {
  const bytes = pkg.read(OUTCOMES_FILE);
  return (bytes ? new TextDecoder().decode(bytes) : "").split(/\r?\n/u).flatMap((text, i) => {
    if (!text.trim()) return [];
    const outcome = unseal(text, sealer);
    if (!outcome) throw new Error(`${OUTCOMES_FILE}, line ${i + 1}: this result was typed in by hand or changed after it was recorded. Remove the line and record the result again.`);
    return [outcome];
  });
}

/** What it takes to tell a confirmed result from one that an agent could have written itself. */
export type Trust = { sealer: Sealer; signersFile: string };
export type Worth = {
  /** Whether the result may count as what real buyers did: for a promotion, for calibration, or in words. */
  realBuyers: boolean;
  note: string;
};

const RESTS_ON: Readonly<Record<Exclude<Evidence, "market">, string>> = {
  simulated: "This is simulated evidence, so it says nothing about real buyers.",
  synthetic: "This is synthetic evidence, made up to test the tools, so it says nothing about real buyers.",
};

/**
 * What a result says about real buyers. Anyone can write a file or publish a page, so a market result counts only
 * when the owner has signed the saved copy that it was read from.
 */
export function worthOf(root: string, outcome: Outcome, { sealer, signersFile }: Trust): Worth {
  const { evidence, source: { file } } = outcome;
  if (evidence !== "market") return { realBuyers: false, note: RESTS_ON[evidence] };
  // Throws when the copy is no longer the one that the quote was found in.
  sourceOf(root, outcome, sealer);
  const path = join(root, RESULTS_FOLDER, file);
  const signature = `${path}.sig`;
  const signed = verifySignature({ file: path, signature, signersFile, purpose: "gtm-result" });
  if (signed.ok) return { realBuyers: true, note: `This rests on what real buyers did, in ${file}, which the owner signed with the key ${signed.fingerprint}.` };
  return {
    realBuyers: false,
    note: `${file} is not signed by the owner, so it shows nothing about real buyers yet.${existsSync(signature) ? ` ${signed.reason}` : ""} `
      + `If the file is right, the owner confirms it with this command: ${signCommand(path, "gtm-result", shortDigest(readFileSync(path)))}`,
  };
}

/** The results that may count as what real buyers did, in order. A promotion that names market evidence needs one of these. */
export const confirmedResults = (pkg: Package, trust: Trust): Outcome[] =>
  readOutcomes(pkg, trust.sealer).filter((outcome) => worthOf(pkg.root, outcome, trust).realBuyers);

/** The last one, because a later result corrects an earlier one. */
const resultOf = (outcomes: readonly Outcome[], bet: string, evidence: Evidence): BetResult | undefined =>
  outcomes.findLast((o): o is BetResult => o.kind === "bet" && o.bet === bet && o.evidence === evidence);

/** What `calibrate` needs: the likely probability of each settled bet and whether it happened. One kind of evidence at a time, and of market results only the confirmed ones. */
export function forecasts(pkg: Package, trust: Trust, evidence: Evidence = "market"): Forecast[] {
  const outcomes = evidence === "market" ? confirmedResults(pkg, trust) : readOutcomes(pkg, trust.sealer);
  return (pkg.bets?.bets ?? []).flatMap(({ id, inputs: { probability } }) => {
    const result = resultOf(outcomes, id, evidence);
    return result && probability !== "unknown" ? [{ id, probability: probability.likely, outcome: result.happened }] : [];
  });
}

export type Judgement = {
  verdict: "met" | "killed" | "between" | "too early";
  value: number;
  /** Where the real share probably lies (Wilson, 95%). Null for a total or an average. */
  range: { low: number; high: number } | null;
  evidence: Evidence;
  /** Whether it may count as what real buyers did. */
  realBuyers: boolean;
  message: string;
};

function wilson(numerator: number, n: number): { low: number; high: number } {
  const z = 1.96;
  const p = numerator / n;
  const middle = p + z ** 2 / (2 * n);
  const half = z * Math.sqrt((p * (1 - p)) / n + z ** 2 / (4 * n ** 2));
  const scale = 1 + z ** 2 / n;
  return { low: Math.max(0, (middle - half) / scale), high: Math.min(1, (middle + half) / scale) };
}

/** An average has no range here, because a saved source gives sums and not single values. Under this many, one big value can decide it. */
const SMALLEST_SAMPLE = 30;
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format;
export const inUnit = (unit: Metric["unit"], x: number): string => (unit === "share" ? `${Number((x * 100).toFixed(1))}%` : unit === "money" ? usd(x) : String(Number(x.toFixed(2))));

/** Says what a result shows, with the exact words it was read from and what it is worth. */
export const told = (text: string, { evidence, source: { quote } }: Outcome, { realBuyers, note }: Worth, reads = ""): string =>
  `${evidence === "market" && !realBuyers ? "Not confirmed by the owner. " : ""}${text} It was read from: "${quote}".${reads} ${note}`;

/**
 * Compares one reading with the thresholds set beforehand. It leans against good news:
 * success needs the whole range on the right side of the target, and the kill threshold counts as hit
 * when the number is past it and the target is outside the range. An average needs a smallest sample instead.
 * A total is what happened and not a sample, so it is compared as it is.
 */
export function judge(metric: Metric, reading: MetricReading, today: Day, worth: Worth): Judgement {
  if (reading.metric !== metric.id) throw new Error(`This is a reading of "${reading.metric}", so it cannot be judged as "${metric.id}".`);
  const { numerator, denominator, evidence, words } = reading;
  const { unit, target, kill, decideOn, direction } = metric;
  const value = numerator / (denominator ?? 1);
  const range = unit === "share" && denominator !== undefined ? wilson(numerator, denominator) : null;
  const tooFew = unit !== "share" && denominator !== undefined && denominator < SMALLEST_SAMPLE;

  const { low, high } = range ?? { low: value, high: value };
  const [worst, best] = direction === "up" ? [low, high] : [high, low];
  const reaches = (a: number, b: number): boolean => (direction === "up" ? a >= b : a <= b);
  const met = !tooFew && reaches(worst, target);
  const killed = !tooFew && reaches(kill, value) && !reaches(best, target);

  const show = (x: number): string => inUnit(unit, x);
  const sum = unit === "money" ? usd(numerator).replace(".00", "") : numerator;
  const number = `${metric.name}: ${denominator === undefined ? "" : `${sum} ${range ? "of" : "over"} ${denominator} is `}${show(value)}`;
  const spread = range ? ` The real rate is probably between ${show(low)} and ${show(high)}.`
    : denominator === undefined ? " This is a total and not a sample, so it says what happened and not what comes next."
      : ` This is an average, so there is no range to show how much of it is luck.${tooFew ? ` It takes at least ${SMALLEST_SAMPLE} to judge one.` : ""}`;
  const reads = ` There, ${numerator} is "${words.numerator}" and is taken as: ${metric.numerator}.`
    + (denominator === undefined ? "" : ` And ${denominator} is "${words.denominator}" and is taken as: ${metric.denominator}.`);
  const say = (verdict: Judgement["verdict"], text: string): Judgement =>
    ({ verdict, value, range, evidence, realBuyers: worth.realBuyers, message: told(text, reading, worth, reads) });

  // An early low rate can still rise, because buyers act later. Harm that was counted has already happened.
  if (reading.day < decideOn && !(killed && (range || denominator === undefined) && direction === "down")) {
    const next = today < decideOn ? `Decide on ${decideOn}, as planned.` : `The decision date, ${decideOn}, has passed. Take a new reading.`;
    return say("too early", `${number}. It is too early to judge a reading from ${reading.day}. ${next}`);
  }
  if (met) return say("met", `${number}, so it met its target of ${show(target)}.${spread}`);
  if (killed) return say("killed", `${number}, so it hit its kill threshold of ${show(kill)}.${spread}`);
  const past = reaches(value, target) ? `It reaches the target of ${show(target)}` : reaches(kill, value) ? `It is past the kill threshold of ${show(kill)}` : null;
  if (past) return say("between", `${number}. ${past}, but ${denominator} is too few to tell.${spread}`);
  return say("between", `${number}, between its kill threshold of ${show(kill)} and its target of ${show(target)}.${spread}`);
}
