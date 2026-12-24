import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { calibrate } from "../src/calibration.ts";
import { sha256 } from "../src/canonical.ts";
import { confirmedResults, forecasts, judge, readOutcomes, recordOutcome, worthOf, type MetricReading, type Outcome, type Trust } from "../src/outcomes.ts";
import { supply } from "../src/capture.ts";
import { loadPackage, packageDigest } from "../src/store.ts";
import type { Metric, Package } from "../src/types.ts";
import { goodDraft, NOW, TEST_SEALER, writePackage as writeDraft } from "./support/package.ts";
import { tempFolder } from "./support/temp.ts";
import { ownerKey } from "./support/workshop.ts";

const deps = { sealer: TEST_SEALER, now: () => NOW, home: tempFolder("home-") };
const EXPORT = "Joined: 12 studios. Saved a recipe: 8. Exported 60 schedules.\nThe forum post brought 3 paying studios.\n7-day activated studios: 8 of Q2 signups: 12";
const at = (quote: string): Outcome["source"] => ({ file: "sources/june.md", quote });
const reading = (more: Partial<MetricReading> = {}): MetricReading =>
  ({ kind: "metric", metric: "m-activated", numerator: 8, denominator: 12, day: "2026-06-15", evidence: "market", source: at("Joined: 12 studios. Saved a recipe: 8."), words: { numerator: "Saved a recipe: 8", denominator: "Joined: 12 studios" }, ...more });
const result = (more: object = {}): Outcome =>
  ({ kind: "bet", bet: "b-forum", happened: true, evidence: "market", source: at("The forum post brought 3 paying studios."), ...more }) as Outcome;

function withoutDenominator(more: Partial<MetricReading> = {}): MetricReading {
  const { denominator: _, ...rest } = reading(more);
  return { ...rest, words: { numerator: "3 paying studios" } };
}

/** A package whose owner has handed over the export for June. */
function writePackage(draft: ReturnType<typeof goodDraft>): string {
  const root = writeDraft(draft);
  const file = join(tempFolder("export-"), "june.md");
  writeFileSync(file, EXPORT);
  mkdirSync(join(root, "results"));
  supply(join(root, "results"), file, "june", "Totals from the billing page, sent by the owner", deps);
  return root;
}
/** The owner's private folder, with a key that the test signs with. */
const home = tempFolder("home-");
const owner = ownerKey({ home });
const trust: Trust = { sealer: TEST_SEALER, signersFile: join(home, "allowed_signers") };
const JUNE = "results/sources/june.md";
const REAL = { realBuyers: true, note: "Signed." };
const load = (root: string): Package => loadPackage(root).pkg!;
const file = (root: string): string => join(root, "results/outcomes.jsonl");

const [activated, refunds] = goodDraft().metrics.metrics as [Metric, Metric];
const DECIDED = "2026-08-01";
function judged(metric: Metric, numerator: number, denominator?: number, more: Partial<MetricReading> = {}, today = DECIDED) {
  const given = { metric: metric.id, numerator, day: today, ...more };
  return judge(metric, denominator === undefined ? withoutDenominator(given) : reading({ ...given, denominator }), today, REAL);
}

test("recorded results come back in order, and what was approved does not change", () => {
  const before = packageDigest(writeDraft(goodDraft()));
  const root = writePackage(goodDraft());
  assert.deepEqual(readOutcomes(load(root), TEST_SEALER), []);
  recordOutcome(root, reading(), deps);
  recordOutcome(root, result(), deps);
  assert.deepEqual(readOutcomes(load(root), TEST_SEALER), [reading(), result()]);
  assert.equal(packageDigest(root), before);
});

test("a number that belongs to the name of a column does not count as another number", () => {
  const root = writePackage(goodDraft());
  recordOutcome(root, reading({ source: at("7-day activated studios: 8 of Q2 signups: 12"), words: { numerator: "7-day activated studios", denominator: "Q2 signups" } }), deps);
  assert.equal(readOutcomes(load(root), TEST_SEALER).length, 1);
});

test("a result that cannot be true or is not in its source is refused, and nothing is written", () => {
  const root = writePackage(goodDraft());
  const cases: [Outcome, RegExp][] = [
    [reading({ metric: "m-sales" }), /no metric "m-sales".*m-activated, m-refunds/u],
    [result({ bet: "b-ads" }), /no bet "b-ads".*b-forum/u],
    [reading({ numerator: 13 }), /13 of 12.*cannot be more/u],
    [reading({ numerator: 0, denominator: 0 }), /denominator/u],
    [reading({ numerator: -1 }), /numerator/u],
    [reading({ source: { file: "sources/july.md", quote: "8 of 12" } }), /no saved source "sources\/july\.md"/u],
    [reading({ source: { file: "../claims.jsonl", quote: "12" } }), /no saved source/u],
    [reading({ source: at("Saved a recipe: 9 of 12") }), /not in sources\/june\.md.*exactly/u],
    [reading({ source: at("Joined: 12 studios.") }), /does not show 8/u],
    [reading({ numerator: 7 }), /does not show 7/u],
    [result({ source: at("The forum post brought 30 paying studios.") }), /not in sources/u],
    [reading({ day: "2026-06-16" }), /2026-06-16 is in the future/u],
    [reading({ day: "2026-02-31" }), /2026-02-31 is not a day/u],
    [reading({ evidence: "rumour" as never }), /evidence.*market, simulated, synthetic/u],
    [reading({ words: { numerator: "Activated: 8", denominator: "Joined: 12 studios" } }), /"Activated: 8" is not in the quote/u],
    [reading({ words: { numerator: "8", denominator: "Joined: 12 studios" } }), /"8" does not say what/u],
    [reading({ words: { numerator: "Joined: 12 studios", denominator: "Saved a recipe: 8" } }), /"Joined: 12 studios" stands beside another number than 8/u],
    [reading({ words: { numerator: "Joined: 12 studios. Saved a recipe: 8", denominator: "Joined: 12 studios. Saved a recipe: 8" } }), /same words/u],
    [reading({ words: { numerator: "Saved a recipe: 8" } }), /words for the denominator/u],
  ];
  for (const [outcome, message] of cases) assert.throws(() => recordOutcome(root, outcome, deps), message);
  assert.equal(existsSync(file(root)), false);
});

test("a metric that is an average may have a numerator above its denominator", () => {
  const draft = goodDraft();
  draft.metrics.metrics[0] = { ...activated, id: "m-exports", unit: "count", numerator: "Schedules exported", denominator: "Active studios", target: 4, kill: 1 };
  const root = writePackage(draft);
  recordOutcome(root, reading({ metric: "m-exports", numerator: 60, denominator: 12, source: at(EXPORT.split("\n")[0]!), words: { numerator: "Exported 60 schedules", denominator: "12 studios" } }), deps);
  assert.equal(readOutcomes(load(root), TEST_SEALER).length, 1);
});

test("a reading has the numbers that its metric asks for", () => {
  const draft = goodDraft();
  draft.metrics.metrics.push({ ...activated, id: "m-paying", unit: "count", numerator: "Paying studios", denominator: "none", target: 10, kill: 2 });
  const root = writePackage(draft);
  const paying = { metric: "m-paying", numerator: 3, source: at("The forum post brought 3 paying studios.") };
  assert.throws(() => recordOutcome(root, reading({ ...paying, denominator: 12 }), deps), /"Activated studios" is a total.*leave the denominator out/su);
  assert.throws(() => recordOutcome(root, withoutDenominator(), deps), /denominator.*Trial studios that signed up/su);
  assert.throws(() => recordOutcome(root, reading({ numerator: 1.5, source: at("Joined: 12 studios.") }), deps), /share counts people or things.*whole/su);
  recordOutcome(root, withoutDenominator(paying), deps);
  assert.equal(readOutcomes(load(root), TEST_SEALER).length, 1);
});

test("a source that was changed after it was saved proves nothing", () => {
  const root = writePackage(goodDraft());
  writeFileSync(join(root, "results/sources/june.md"), EXPORT.replace("recipe: 8", "recipe: 11"));
  assert.throws(() => recordOutcome(root, reading({ numerator: 11, source: at("Saved a recipe: 11.") }), deps), /changed or removed/u);
});

test("a results folder that is only a link to another place proves nothing", () => {
  const root = writePackage(goodDraft());
  const elsewhere = join(tempFolder("elsewhere-"), "sources");
  renameSync(join(root, "results/sources"), elsewhere);
  symlinkSync(elsewhere, join(root, "results/sources"), "junction");
  assert.throws(() => recordOutcome(root, reading(), deps), /no saved source "sources\/june\.md"/u);
});

test("a corrected result counts, and the one before it stays in the log", () => {
  const root = writePackage(goodDraft());
  owner.sign(join(root, JUNE), "gtm-result");
  for (const outcome of [result({ evidence: "simulated" }), result({ happened: false }), result()]) recordOutcome(root, outcome, deps);
  assert.deepEqual(forecasts(load(root), trust).map((f) => f.outcome), [true]);
  assert.deepEqual(confirmedResults(load(root), trust), [result({ happened: false }), result()]);
  assert.throws(() => recordOutcome(root, result(), deps), /"b-forum" already has this market result/u);
});

test("a result that was removed is missed, and can be put back", () => {
  const root = writePackage(goodDraft());
  const bad = reading({ numerator: 3, denominator: 60, source: at(EXPORT), words: { numerator: "3 paying studios", denominator: "Exported 60 schedules" } });
  recordOutcome(root, bad, deps);
  recordOutcome(root, result(), deps);
  const [first, second] = readFileSync(file(root), "utf8").split("\n");
  for (const left of [`${second}\n`, `${first}\n`, ""]) {
    writeFileSync(file(root), left);
    assert.throws(() => readOutcomes(load(root), TEST_SEALER), /was removed.*decision log.*row [23]/su);
  }
  rmSync(join(root, "results/outcomes.jsonl"));
  assert.throws(() => readOutcomes(load(root), TEST_SEALER), /m-activated: 3 of 60/u);
  recordOutcome(root, result(), deps);
  recordOutcome(root, bad, deps);
  assert.deepEqual(readOutcomes(load(root), TEST_SEALER), [result(), bad]);
});

test("a line that was typed in or edited is named, and the log does not grow after it", () => {
  const root = writePackage(goodDraft());
  recordOutcome(root, reading(), deps);
  writeFileSync(file(root), readFileSync(file(root), "utf8").replace('"numerator":8', '"numerator":11'));
  assert.throws(() => readOutcomes(load(root), TEST_SEALER), /outcomes\.jsonl, line 1.*changed/u);
  assert.throws(() => recordOutcome(root, result(), deps), /line 1/u);

  const typed = writePackage(goodDraft());
  recordOutcome(typed, reading(), deps);
  appendFileSync(file(typed), `${JSON.stringify(result())}\n`);
  assert.throws(() => readOutcomes(load(typed), TEST_SEALER), /line 2/u);
  appendFileSync(file(typed), "not json\n");
  assert.throws(() => readOutcomes(load(typed), TEST_SEALER), /line 2/u);
});

test("a rate meets its target only when the whole likely range does", () => {
  // Wilson 95% ranges: 2 of 5 is 12% to 77%, 60 of 100 is 50% to 69%.
  const small = judged(activated, 2, 5);
  assert.equal(small.verdict, "between");
  assert.match(small.message, /2 of 5 is 40%.*too few to tell.*11\.8% and 76\.9%/su);
  const large = judged(activated, 60, 100);
  assert.equal(large.verdict, "met");
  assert.match(large.message, /met its target of 40%/u);
  assert.deepEqual([large.range!.low, large.range!.high].map((v) => Math.round(v * 1000)), [502, 691]);
});

test("the kill threshold is hit when the number is past it and the target is out of range", () => {
  assert.equal(judged(activated, 1, 20).verdict, "killed"); // 5%, range 1% to 24%, target 40%
  assert.match(judged(activated, 1, 20).message, /hit its kill threshold of 15%/u);
  assert.equal(judged(activated, 0, 1).verdict, "between"); // range 0% to 79%
  assert.equal(judged(activated, 25, 100).verdict, "between");
  assert.match(judged(activated, 25, 100).message, /between its kill threshold of 15% and its target of 40%/u);
});

test("a metric that should go down is judged the other way round", () => {
  assert.equal(judged(refunds, 0, 200).verdict, "met"); // range 0% to 1.9%, target 3%
  assert.equal(judged(refunds, 0, 10).verdict, "between"); // range 0% to 28%
  assert.equal(judged(refunds, 30, 100).verdict, "killed");
  assert.equal(judged(refunds, 5, 100).verdict, "between");
});

test("before the decision date it is too early, except for harm that later days cannot undo", () => {
  const early = "2026-07-01";
  assert.equal(judged(activated, 60, 100, {}, early).verdict, "too early");
  assert.match(judged(activated, 60, 100, {}, early).message, /too early.*2026-07-20/su);
  assert.equal(judged(activated, 0, 100, {}, early).verdict, "too early", "buyers may still activate");
  assert.equal(judged(refunds, 30, 100, {}, early).verdict, "killed", "a refund does not go away");
  const old = judge(activated, reading({ numerator: 60, denominator: 100, day: early }), DECIDED, REAL);
  assert.equal(old.verdict, "too early");
  assert.match(old.message, /Take a new reading/u);
});

test("an average is compared without a range, says so, and needs enough things behind it", () => {
  const metric: Metric = { ...activated, id: "m-exports", unit: "count", denominator: "Active studios", target: 4, kill: 1 };
  const result = judged(metric, 200, 40);
  assert.deepEqual([result.verdict, result.value, result.range], ["met", 5, null]);
  assert.match(result.message, /no range/u);
  assert.equal(judged(metric, 20, 40).verdict, "killed");
  assert.equal(judged(metric, 80, 40).verdict, "between");
  for (const numerator of [80, 1]) {
    const small = judged(metric, numerator, 2);
    assert.equal(small.verdict, "between");
    assert.match(small.message, /2 is too few to tell.*at least 30/su);
  }
  assert.deepEqual([judged(metric, 150, 30).verdict, judged(metric, 145, 29).verdict], ["met", "between"]);
});

test("money is shown as money, also below one dollar", () => {
  const profit: Metric = { ...activated, id: "m-profit", name: "Profit per click", unit: "money", numerator: "Profit", denominator: "Clicks", target: 0.8, kill: 0.3 };
  const { verdict, range, message } = judged(profit, 90, 100);
  assert.deepEqual([verdict, range], ["met", null]);
  assert.match(message, /\$90 over 100 is \$0\.90, so it met its target of \$0\.80/u);
  assert.doesNotMatch(message, /%/u);
  assert.equal(judged({ ...profit, target: 2, kill: 1 }, 250, 100).verdict, "met", "more money than clicks");
});

test("a total is compared as it is, and never divided by the crowd it came from", () => {
  const paying: Metric = { ...activated, id: "m-paying", name: "Paying studios", unit: "count", numerator: "Studios that paid", denominator: "none", target: 40, kill: 15 };
  const { verdict, value, range, message } = judged(paying, 41);
  assert.deepEqual([verdict, value, range], ["met", 41, null]);
  assert.match(message, /Paying studios: 41, so it met its target of 40\. .*total/su);
  assert.deepEqual([judged(paying, 40).verdict, judged(paying, 15).verdict, judged(paying, 20).verdict], ["met", "killed", "between"]);
  assert.equal(judged(paying, 3, undefined, {}, "2026-07-01").verdict, "too early");
  const complaints: Metric = { ...paying, direction: "down", target: 2, kill: 5 };
  assert.equal(judged(complaints, 6, undefined, {}, "2026-07-01").verdict, "killed", "a complaint does not go away");
});

test("a reading of another metric is not judged", () => {
  assert.throws(() => judge(refunds, reading(), DECIDED, REAL), /"m-activated".*"m-refunds"/u);
});

test("a judgement shows the quote, and what each number in it counts", () => {
  // "sales 20, refunds 21" must not quietly become 20 of 21.
  const quote = "sales 20, refunds 21";
  const { message } = judged(activated, 20, 21, { source: at(quote), words: { numerator: "sales 20", denominator: "refunds 21" } });
  assert.ok(message.includes(`"${quote}"`), message);
  assert.match(message, /20 is "sales 20" and is taken as: Trial studios with a saved kiln schedule\./u);
  assert.match(message, /21 is "refunds 21" and is taken as: Trial studios that signed up\./u);
});

test("the words may be the heading of a column", () => {
  const root = writeDraft(goodDraft());
  const table = join(tempFolder("export-"), "july.csv");
  writeFileSync(table, "joined,saved a recipe\n12,8\n");
  mkdirSync(join(root, "results"));
  const { file: saved } = supply(join(root, "results"), table, "july", "From the owner", deps);
  recordOutcome(root, reading({ source: { file: saved, quote: "joined,saved a recipe 12,8" }, words: { numerator: "saved a recipe", denominator: "joined" } }), deps);
  assert.equal(readOutcomes(load(root), TEST_SEALER).length, 1);
});

test("a market result is not confirmed until the owner signs the file that it stands in", () => {
  const root = writePackage(goodDraft());
  recordOutcome(root, reading(), deps);
  recordOutcome(root, result(), deps);
  const worth = () => worthOf(root, reading(), trust);
  const verdict = () => judge(activated, reading({ numerator: 60, denominator: 100, day: DECIDED }), DECIDED, worth());
  const unconfirmed = (reason: RegExp): void => {
    assert.equal(worth().realBuyers, false);
    assert.match(worth().note, /real buyers yet/u);
    assert.match(worth().note, reason);
    assert.match(worth().note, new RegExp(`ssh-keygen -Y sign .* -n gtm-result-${sha256(readFileSync(join(root, JUNE))).slice(0, 32)} .*june\\.md"`, "u"));
    assert.equal(verdict().realBuyers, false);
    assert.match(verdict().message, /^Not confirmed by the owner\. /u);
    assert.doesNotMatch(verdict().message, /what real buyers did/u);
    assert.deepEqual([confirmedResults(load(root), trust), forecasts(load(root), trust)], [[], []]);
  };
  unconfirmed(/not signed by the owner/u);
  owner.sign(join(root, JUNE), "gtm-approval");
  unconfirmed(/another purpose/u);

  rmSync(join(root, `${JUNE}.sig`));
  owner.sign(join(root, JUNE), "gtm-result");
  assert.equal(worth().realBuyers, true);
  assert.ok(worth().note.includes(owner.fingerprint));
  assert.equal(verdict().realBuyers, true);
  assert.match(verdict().message, /what real buyers did.*owner signed/u);
  assert.doesNotMatch(verdict().message, /Not confirmed|ssh-keygen/u);
  assert.deepEqual(confirmedResults(load(root), trust), [reading(), result()]);
  assert.equal(forecasts(load(root), trust).length, 1);
  assert.equal(worthOf(root, reading(), { ...trust, signersFile: join(home, "none") }).realBuyers, false);
});

test("a page that the program fetched needs the owner's signature too, because anyone can publish a page", () => {
  const root = writeDraft(goodDraft());
  const page = "<p>Joined: 12 studios. Saved a recipe: 8.</p>";
  mkdirSync(join(root, "results/sources"), { recursive: true });
  writeFileSync(join(root, "results/sources/june.md"), page);
  writeFileSync(join(root, "results/sources/log.jsonl"), `${JSON.stringify(TEST_SEALER.seal({
    kind: "source", origin: "captured", file: "sources/june.md", url: "https://stats.example/", finalUrl: "https://stats.example/june", status: 200, at: NOW.toISOString(), sha256: sha256(page),
  }))}\n`);
  recordOutcome(root, reading(), deps);
  assert.equal(worthOf(root, reading(), trust).realBuyers, false);
  assert.match(worthOf(root, reading(), trust).note, /ssh-keygen -Y sign .* -n gtm-result-/u);
  assert.deepEqual(confirmedResults(load(root), trust), []);
  owner.sign(join(root, JUNE), "gtm-result");
  assert.equal(worthOf(root, reading(), trust).realBuyers, true);
  assert.deepEqual(confirmedResults(load(root), trust), [reading()]);

  writeFileSync(join(root, JUNE), page.replace("8", "11"));
  rmSync(join(root, `${JUNE}.sig`));
  owner.sign(join(root, JUNE), "gtm-result");
  assert.throws(() => worthOf(root, reading(), trust), /changed or removed/u, "a signature on another text than the one that was quoted");
});

test("a rehearsal or made-up data never counts as real buyers, signed or not", () => {
  const root = writePackage(goodDraft());
  owner.sign(join(root, JUNE), "gtm-result");
  for (const evidence of ["simulated", "synthetic"] as const) {
    recordOutcome(root, reading({ evidence }), deps);
    const worth = worthOf(root, reading({ evidence }), trust);
    assert.equal(worth.realBuyers, false);
    const { message, evidence: kind, realBuyers } = judge(activated, reading({ evidence }), DECIDED, worth);
    assert.deepEqual([kind, realBuyers], [evidence, false]);
    assert.match(message, new RegExp(`${evidence}.*says nothing about real buyers`, "u"));
    assert.doesNotMatch(message, /Not confirmed|ssh-keygen/u);
  }
  assert.deepEqual(confirmedResults(load(root), trust), []);
});

test("forecasts use the likely probability, and only market results unless another kind is asked for", () => {
  const draft = goodDraft();
  const forum = draft.bets.bets[0]!;
  draft.bets.bets.push(
    { ...forum, id: "b-partner" }, { ...forum, id: "b-open" }, { ...forum, id: "b-unknown", inputs: { ...forum.inputs, probability: "unknown" } });
  const root = writePackage(draft);
  owner.sign(join(root, JUNE), "gtm-result");
  for (const outcome of [result({ happened: false }), result({ bet: "b-partner", evidence: "synthetic" }), result({ bet: "b-unknown" })]) recordOutcome(root, outcome, deps);
  assert.deepEqual(forecasts(load(root), trust), [{ id: "b-forum", probability: 0.3, outcome: false }]);
  assert.deepEqual(forecasts(load(root), trust, "synthetic"), [{ id: "b-partner", probability: 0.3, outcome: true }]);
  assert.deepEqual(calibrate(forecasts(load(root), trust)), { status: "not enough outcomes", settled: 1, needed: 20 });
});
