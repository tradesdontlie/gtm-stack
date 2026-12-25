import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { runCopy } from "../../copy/cli.ts";
import { conflicts } from "../../copy/commands/jobs.ts";
import { signSitting } from "../../copy/commands/owner.ts";
import { fingerprint } from "../../copy/gates/words.ts";
import { advance, type Engine } from "../../copy/engine.ts";
import { draftOf, latest, stage } from "../../copy/kernel/job.ts";
import { listJobs, openJob, record } from "../../copy/kernel/store.ts";
import { diagnostic, generative } from "../../copy/lexicon/lexicon.ts";
import { finish, prepare, whyNot, type Sitting } from "../../copy/playbooks/approve.ts";
import { compare, PAIRS, savePairs } from "../../copy/playbooks/compare.ts";
import { diagnose, diagnosisText } from "../../copy/playbooks/diagnose.ts";
import { hooks, withoutTwins } from "../../copy/playbooks/hooks.ts";
import { edits, idle, mistakesInPattern, proposalFolder, propose, use } from "../../copy/playbooks/learn.ts";
import { exactMismatches, matchPlaces, mismatchText } from "../../copy/playbooks/match.ts";
import { mine } from "../../copy/playbooks/mine.ts";
import { ownerKey, signedLock } from "../support/workshop.ts";
import { tempFolder } from "../support/temp.ts";
import { ASK, bench, GOOD, run, type Said } from "./bench.ts";
import { plan, request } from "./support.ts";
import { voice } from "./voices.ts";

// --- Approval -----------------------------------------------------------------------------

const { practice: _, ...REAL } = ASK;
const COMPLETE = new Map([["peer-note", voice({ samples: Array(5).fill({ excerpt: "Hi" }) })]]);
/** A real job with a chosen draft. */
async function chosen(said: Said = {}, engine = bench(said, { voices: COMPLETE }).engine, more = {}): Promise<{ engine: Engine; id: string }> {
  const { id } = await run(engine, { ...REAL, ...more });
  record(engine.host, id, { kind: "chosen", draft: "d1" });
  return { engine, id };
}
const why = ({ engine, id }: { engine: Engine; id: string }): string | null => whyNot(engine, openJob(engine.host, id).job);

test("one signature approves exactly the texts of one sitting, and nothing else does", async () => {
  const { engine, id } = await chosen();
  const { id: other } = await chosen({}, engine, { note: "The second mail" });
  const { file } = prepare(engine, [id, other]);
  assert.throws(() => finish(engine, file), /trusted-signer file/u);
  const { sign, fingerprint } = ownerKey(engine.host);
  assert.throws(() => finish(engine, file), /not signed yet/u);
  sign(file, "gtm-approval");
  assert.throws(() => finish(engine, file), /signed for another purpose/u);
  rmSync(`${file}.sig`);
  sign(file, "gtm-copy");
  const { texts } = JSON.parse(readFileSync(file, "utf8")) as Sitting;
  assert.ok(texts.every(({ text, footer, notChosen, voiceConfirmed }) => text.startsWith("Subject: Thursday") && footer === REAL.footer && notChosen.length === 2 && !voiceConfirmed));
  assert.deepEqual(finish(engine, file), { fingerprint, approved: [id, other], left: [] });
  for (const each of [id, other]) assert.equal(stage(openJob(engine.host, each).job), "approved");
  assert.deepEqual(finish(engine, file).approved, [], "a signature closes a job once");
  writeFileSync(file, readFileSync(file, "utf8").replace("Thursday", "Friday"));
  assert.throws(() => finish(engine, file), /changed after it was signed/u);
});

test("a text that changed after the signature was prepared stays on the desk, and the others are approved", async () => {
  const { engine, id } = await chosen();
  const { id: other } = await chosen({}, engine, { note: "The second mail" });
  const { file } = prepare(engine, [id, other]);
  ownerKey(engine.host).sign(file, "gtm-copy");
  record(engine.host, id, { kind: "edited", draft: "d1", text: `${GOOD} It takes no card.` });
  await advance(engine, id);
  const { approved, left } = finish(engine, file);
  assert.deepEqual([approved, left], [[other], [id]]);
  assert.equal(stage(openJob(engine.host, id).job), "yours");
});

test("invented people and quotations cannot be argued away, and a figure or a reviewer's doubt needs a reason", async () => {
  const certain = await chosen({ draft: () => `${GOOD} Maria said "it cut my errors in a week."`, judge: () => "[]", fix: () => "[]" });
  assert.match(why(certain)!, /repaired first:[\s\S]*Maria/u);
  record(certain.engine.host, certain.id, { kind: "vouched", reasons: Object.fromEntries(draftOf(openJob(certain.engine.host, certain.id).job, "d1").verdicts.at(-1)!.findings.map(({ quote }) => [quote, "Trust me."])) });
  assert.match(why(certain)!, /repaired first:[\s\S]*Maria/u, "a reason does not make an invented quotation true");
  assert.throws(() => prepare(certain.engine, [certain.id]), /repaired first/u);
  const figure = await chosen({ draft: () => `${GOOD} It cuts errors by 90%.`, judge: () => "[]", fix: () => "[]" });
  assert.match(why(figure)!, /needs a reason or a source: "90%"/u);
  const doubted = JSON.stringify(["T1", "T2", "T3"].map((text) => ({ text, gate: "veracity", quote: "splits the pooled tips", defect: "Says too much", severity: "major" })));
  const { engine, id } = await chosen({ review: (prompt) => (prompt.includes("- veracity:") ? doubted : "[]"), fix: () => "[]" });
  assert.match(why({ engine, id })!, /needs a reason or a source: "splits the pooled tips"/u);
  assert.throws(() => prepare(engine, [id]), /needs a reason/u);
  record(engine.host, id, { kind: "vouched", reasons: { "splits the pooled tips": "It is fact F2." } });
  assert.equal(why({ engine, id }), null);
  assert.deepEqual((JSON.parse(readFileSync(prepare(engine, [id]).file, "utf8")) as Sitting).texts[0]!.accepted, { "splits the pooled tips": "It is fact F2." });
});

test("a line copied from a sample bars the approval", async () => {
  const line = "Close the kitchen and be home well before midnight.";
  const copied = await chosen({}, bench({ draft: () => `${GOOD} ${line}`, fix: () => "[]" }, { voices: new Map([["peer-note", voice({ samples: Array(5).fill({ excerpt: "Hi" }), prints: fingerprint([line]) })]]) }).engine);
  assert.match(why(copied)!, /repaired first:[\s\S]*Close the kitchen[\s\S]*sample of the voice/u);
});

test("the desk signs only with checks that the owner signed, and a signature that was not given changes nothing", async () => {
  const { engine, id } = await chosen();
  const key = ownerKey(engine.host);
  const given = async (file: string, purpose: string, content: string): Promise<boolean> => (key.sign(file, purpose, content), true);
  await assert.rejects(signSitting(engine, [id], given), /not the ones that you signed[\s\S]*cli\.ts" lock/u);
  await signedLock(engine.host, key);
  assert.match(await signSitting(engine, [id], async () => false), /Nothing was signed/u);
  assert.equal(stage(openJob(engine.host, id).job), "yours");
  assert.match(await signSitting(engine, [id], given), new RegExp(`Approved: 1 of 1\\. .*${key.fingerprint.replace(/[+/]/gu, "\\$&")}`, "u"));
  assert.equal(stage(openJob(engine.host, id).job), "approved");
});

test("a changed voice makes the review worthless, and a practice job is never signed", async () => {
  const { engine, id } = await chosen();
  const other = { ...engine, voices: new Map([["peer-note", voice({ version: "1.0.1", samples: Array(5).fill({ excerpt: "Hi" }) })]]) };
  assert.throws(() => prepare(other, [id]), /changed after the review/u);
  const practice = bench().engine;
  const { id: played } = await run(practice);
  record(practice.host, played, { kind: "chosen", draft: "d1" });
  assert.throws(() => prepare(practice, [played]), /practice job/u);
  assert.throws(() => prepare(practice, []), /Nothing is chosen/u);
});

// --- Several texts --------------------------------------------------------------------------

test("texts of one campaign cannot state one fact in two ways", () => {
  assert.deepEqual(conflicts([request(), request({ channel: "landing-page" })]), []);
  const cheaper = request({ facts: [{ id: "F5", text: "Price is $29 a month.", source: "x" }] });
  assert.match(conflicts([request(), cheaper]).join(), /The fact F5 says "Price is \$49.*" in one request and "Price is \$29/u);
  assert.match(conflicts([request(), request({ product: "Dunlin" })]).join(), /two products/u);
});

test("several texts go to the desk in one command, and one that fails stops no other", async () => {
  const { engine } = bench({ plan: (prompt) => (prompt.includes("Mail 2") ? "no plan" : JSON.stringify({ ...plan({ voice: "peer-note" }), proof: ["F1"] })) });
  const files = ["a", "b", "c"].map((name) => join(tempFolder("requests"), `${name}.json`));
  for (const [i, file] of files.entries()) writeFileSync(file, JSON.stringify({ ...ASK, note: `Mail ${i + 1}` }));
  const at = { engineOf: () => engine, isTerminal: false };
  const text = await runCopy(["run", ...files], at);
  assert.match(text, /^2 of 3 texts are on the desk, with 12 versions that passed every gate\./u);
  assert.match(text, /did not finish\. The same command takes them up again:\n- tablepay-/u);
  assert.match(text, /own terminal:\s+node .* desk --in/u);
  assert.deepEqual(listJobs(engine.host).map((id) => stage(openJob(engine.host, id).job)).sort(), ["requested", "yours", "yours"]);
  await assert.rejects(runCopy(["go", ...listJobs(engine.host), "--angles", "1,2,3"], at), /Angles belong to one job/u);
});

// --- Reports ----------------------------------------------------------------------------------

test("a diagnosis names the first gate that fails and repairs nothing", async () => {
  const { engine, calls } = bench({ review: (prompt) => (prompt.includes("- density:") ? JSON.stringify([{ text: "T1", gate: "density", quote: "You check the list", defect: "Adds nothing", severity: "major" }]) : "[]") });
  const found = await diagnose(engine, ASK, `${GOOD} It cuts errors by 90%.`);
  assert.equal(found.gate, "veracity");
  assert.deepEqual(found.later.map(({ gate }) => gate), ["density"]);
  assert.match(diagnosisText(found), /^The text fails at the gate "veracity"\.\n- veracity, blocker: "90%"/u);
  assert.ok(!calls.some(({ step }) => step === "fix" || step === "draft"));
  assert.match(diagnosisText(await diagnose(bench().engine, ASK, GOOD)), /passes every gate.*look at the offer/u);
});

test("hooks come without twins and without the ones that fail", async () => {
  const twins = [{ text: "Payroll before the coffee cools", angle: "a", chance: 0.1 }, { text: "Payroll before your coffee cools", angle: "b", chance: 0.1 }, { text: "Thursday ends at nine", angle: "c", chance: 0.1 }];
  assert.deepEqual(withoutTwins(twins).map(({ angle }) => angle), ["a", "c"]);
  const lines = ["Tips split by hours worked", "Cuts errors by 90%", "Tips split by the hours worked", "Thursday ends at nine"];
  const { engine, calls } = bench({ hook: (_, n) => JSON.stringify(n ? [lines[0]] : lines) });
  const { hooks: kept, made, twins: same } = await hooks(engine, ASK, "headline");
  assert.deepEqual(kept.map(({ text }) => text), ["Tips split by hours worked", "Thursday ends at nine"]);
  assert.deepEqual([made, same], [11, 8]);
  assert.equal(calls.filter(({ step }) => step === "hook").length, 8, "one call for each angle");
  assert.ok(!calls.some(({ step }) => step === "read"), "a headline needs no cold reader");
});

test("a message is followed from place to place, and a mismatch needs words that stand there", async () => {
  const ad = { name: "advert", text: "Payroll for $29 a month. Start the free trial." };
  const page = { name: "page", text: "Payroll for $49 a month. Book a demo." };
  assert.deepEqual(exactMismatches(ad, page, ["free trial"]).map(({ about, quoteA }) => [about, quoteA]), [["price", "$29 a month"], ["action", "free trial"]]);
  assert.deepEqual(exactMismatches(ad, { name: "page", text: "Start the free trial." }, ["free trial"]), [], "a page without a price breaks no price");
  const said = JSON.stringify([{ about: "promise", first: "Payroll for $29", second: "nobody wrote this", defect: "x" }, { about: "words", first: "Payroll", second: "Payroll", defect: "Another word" }]);
  const { engine, calls } = bench({ match: () => said });
  const found = await matchPlaces(engine, [ad, page, { name: "product", text: "Free trial. $59 a month." }], ["free trial"]);
  assert.deepEqual([...new Set(found.map(({ a, b }) => `${a} ${b}`))], ["advert page", "page product"]);
  assert.equal(found.filter(({ about }) => about === "promise").length, 0);
  assert.equal(calls.length, 2);
  assert.match(mismatchText(found), /price, advert to page: "\$29 a month" is missing/u);
  assert.match(mismatchText([]), /keeps the same promise/u);
});

test("a mismatch that both the code and the reviewer see is listed once", async () => {
  const said = JSON.stringify([{ about: "price", first: "Payroll for $29 a month", second: "Payroll for $49 a month", defect: "The price went up" }]);
  const { engine } = bench({ match: () => said });
  const found = await matchPlaces(engine, [{ name: "advert", text: "Payroll for $29 a month. Start the free trial." }, { name: "page", text: "Payroll for $49 a month. Book a demo." }], ["free trial"]);
  assert.deepEqual(found.map(({ about, quoteA }) => [about, quoteA]), [["action", "free trial"], ["price", "Payroll for $29 a month"]]);
});

test("the same amount for a month and for a year are two prices", () => {
  const places = (a: string, b: string) => exactMismatches({ name: "advert", text: a }, { name: "page", text: b }, []).map(({ quoteA }) => quoteA);
  assert.deepEqual(places("Only $49 a month.", "It costs $49 a year."), ["$49 a month"]);
  assert.deepEqual(places("Only $49 a month.", "It costs $49 per month."), []);
  assert.deepEqual(places("Only $49.", "It costs $49 per month."), []);
});

test("a customer's phrase counts only when the source holds it word for word", async () => {
  const origin = { source: "review site", date: "2026-11-02", permission: "public" as const, text: "It never stops being Thursday. I do the tips on a receipt." };
  const { engine } = bench({ mine: () => JSON.stringify([{ text: "It never stops being Thursday", about: "problem" }, { text: "Payroll is a pain", about: "problem" }, { text: "it never stops being thursday", about: "wish" }]) });
  const { phrases, dropped } = await mine(engine, "a payroll app", [origin]);
  assert.deepEqual(phrases, [{ text: "It never stops being Thursday", about: "problem", source: "review site", date: "2026-11-02", permission: "public" }]);
  assert.equal(dropped, 1);
  await assert.rejects(mine(engine, "a payroll app", [{ ...origin, date: "" }]), /its source, its date/u);
});

// --- Learning -----------------------------------------------------------------------------------

test("a blind comparison needs ten wins of twelve, and nobody gets a second try", async () => {
  const { engine: { host } } = bench();
  const pairs = Array.from({ length: PAIRS }, (_, i) => ({ brief: `Brief ${i}`, old: `old ${i}`, new: `new ${i}` }));
  const judged = async (wins: number) => {
    const folder = proposalFolder(host, `p${wins}`);
    savePairs(folder, pairs);
    let [n, first] = [0, false];
    const asked: string[] = [];
    const result = await compare(host, folder, async (question) => (asked.push(question), (n++ < wins) === first ? "1" : "2"), () => (first = !first));
    assert.ok(asked.every((question) => !/proposed|candidate|current/iu.test(question)));
    return { folder, result };
  };
  const lost = await judged(9);
  assert.deepEqual([lost.result.wins, lost.result.passed], [9, false]);
  const { folder, result } = await judged(10);
  assert.equal(result.passed, true);
  await assert.rejects(compare(host, folder, async () => "1"), /made already/u);
});

const PATTERN = { ...diagnostic().find(({ id }) => id === "d-journey")!, id: "d-level-up", name: "Level up", example: "Level up your payroll.", counterexample: "The water level is up.", detect: { type: "regex", pattern: "\\blevel up your\\b" } as const, blocks: false };
test("a new pattern has to catch what the old ones miss and leave strong copy alone", () => {
  assert.deepEqual(mistakesInPattern(PATTERN, ["Now you can level up your team."]), []);
  assert.match(mistakesInPattern(PATTERN, []).join(), /at least one text/u);
  assert.match(mistakesInPattern(PATTERN, ["A normal line."]).join(), /misses the evidence/u);
  assert.match(mistakesInPattern({ ...PATTERN, detect: { type: "regex", pattern: "\\b(?:level up your|you)\\b" } }, ["Level up your team."]).join(), /flags a strong text/u);
  assert.match(mistakesInPattern({ ...PATTERN, blocks: true }, ["Level up your team."]).join(), /cannot block/u);
  const journey = diagnostic().find(({ id }) => id === "d-journey")!;
  assert.match(mistakesInPattern(journey, [journey.example]).join(), /catches this already/u);
  assert.match(mistakesInPattern({ ...journey, id: "d-another-name" }, [journey.example]).join(), /d-journey catches this already/u);
});

test("a proposal is tested and kept, and the lexicon stays as it is", async () => {
  const { engine } = bench();
  const before = JSON.stringify([diagnostic(), generative()]);
  const good = await propose(engine, { kind: "pattern", entry: PATTERN, evidence: ["Level up your team."], why: "The owner cut this line twice." });
  assert.deepEqual([good.mistakes, good.compare], [[], false]);
  assert.match(readFileSync(join(good.folder, "report.md"), "utf8"), /A person puts it in/u);
  await assert.rejects(propose(engine, { kind: "pattern", entry: PATTERN, evidence: [], why: "" }), /Say why/u);

  const { voices: _all, ...real } = engine;
  const { folder, compare: wants } = await propose(real, { kind: "voice", id: "dry-wit", change: { summary: "Says less." }, why: "It explains its jokes." });
  assert.equal(wants, true);
  assert.equal((JSON.parse(readFileSync(join(folder, "pairs.json"), "utf8")) as object[]).length, PAIRS);
  assert.equal(JSON.stringify([diagnostic(), generative()]), before);
  assert.ok(!existsSync(join(folder, "result.json")));
});

test("the owner's changes are shown sentence by sentence", async () => {
  const { engine, id } = await chosen({ review: (prompt, n) => (n || !prompt.includes("- density:") ? "[]" : JSON.stringify([{ text: "T1", gate: "density", quote: "press one button", defect: "Adds nothing", severity: "major" }])) });
  const machine = latest(draftOf(openJob(engine.host, id).job, "d1"));
  record(engine.host, id, { kind: "edited", draft: "d1", text: machine.replace("You check the list", "You look over the list") });
  await advance(engine, id);
  const [edit] = edits(engine.host);
  assert.deepEqual([edit!.job, edit!.voice, edit!.out.length, edit!.in.length], [id, "peer-note", 1, 1]);
  assert.match(edit!.in[0]!, /^You look over the list/u);
});

test("a pattern that did nothing is named, and one that caught something is not", () => {
  const { engine } = bench();
  const all = use(engine.host);
  assert.equal(all.length, diagnostic().length);
  const lazy = idle(all).map(({ id }) => id);
  assert.ok(!lazy.includes("d-fast-paced-world"));
  assert.deepEqual(idle([{ id: "a", caught: 1, upheld: 0, dismissed: 3 }, { id: "b", caught: 0, upheld: 0, dismissed: 0 }, { id: "c", caught: 2, upheld: 1, dismissed: 2 }]).map(({ id }) => id), ["a", "b"]);
});
