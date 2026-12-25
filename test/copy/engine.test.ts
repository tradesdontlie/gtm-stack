import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { advance, begin, codeFindings, confirm, madeOf, room, run as toDesk, whatIsMissing, type Engine } from "../../copy/engine.ts";
import { MOST_CALLS } from "../../copy/kernel/ask.ts";
import { draftOf, stage, versions } from "../../copy/kernel/job.ts";
import { openJob, record } from "../../copy/kernel/store.ts";
import { diagnostic } from "../../copy/lexicon/lexicon.ts";
import { JUDGES_COPY } from "../../src/hook.ts";
import { CannotStart, NoAnswer } from "../../src/reviewers.ts";
import { ASK, bench, GOOD, run, shownIn, VOICES, type Said, type Step } from "./bench.ts";
import { plan, request } from "./support.ts";
import { voice } from "./voices.ts";

test("a clean job goes from the request to the desk in twenty calls, and asks nobody anything", async () => {
  const { engine, calls } = bench();
  const job = await toDesk(engine, begin(engine, ASK).id);
  assert.equal(stage(job), "yours");
  assert.deepEqual(job.drafts.map(({ id, state }) => `${id} ${state}`), ["d1 ready", "d2 ready", "d3 ready", "d4 ready", "d5 ready", "d6 ready"]);
  assert.equal(job.picks!.by, "judge");
  assert.equal(calls.length, 20);
  assert.ok(calls.filter(({ step }) => step === "review").every(({ prompt }) => shownIn(prompt).length === 3), "a review was measured on three texts, so it gets no more");
  assert.equal(await toDesk(engine, job.id).then(stage), "yours");
  assert.equal(calls.length, 20, "a job on the desk costs nothing more");
});

const flags = (gate: string, quote = "press one button", more = {}) => (prompt: string): string =>
  JSON.stringify(shownIn(prompt).map((text) => ({ text, gate, quote, defect: "Adds nothing here", severity: "major", replacement: "", ...more })));

test("a draft that fails is dropped without a repair when three others passed", async () => {
  const { engine, calls } = bench({ review: (prompt) => (shownIn(prompt).includes("T1") ? flags("density")(prompt) : "[]") });
  const job = await toDesk(engine, begin(engine, ASK).id);
  assert.deepEqual(job.drafts.map(({ state }) => state), ["spare", "spare", "spare", "ready", "ready", "ready"]);
  assert.equal(calls.filter(({ step }) => step === "fix").length, 0);
  assert.deepEqual(versions(job).map(({ id }) => id).sort(), ["d4", "d5", "d6"]);
});

const LONGEST: Said = {
  review: (prompt) => flags("density", prompt.includes("press one button") ? undefined : "press button")(prompt),
  fix: (prompt) => JSON.stringify([prompt.includes("press one button") ? { old: "press one button", new: "press button" } : { old: "press button", new: "press button again" }]),
};
test("the longest job repairs three drafts twice and ends with the owner in 39 calls", async () => {
  const { engine, calls } = bench(LONGEST);
  const job = await toDesk(engine, begin(engine, ASK).id);
  assert.deepEqual(job.drafts.map(({ state, rounds }) => `${state} ${rounds}`).sort(), [...Array(3).fill("escalated 2"), ...Array(3).fill("spare 0")]);
  assert.equal(calls.length, 39);
  assert.equal(versions(job).length, 1, "the owner sees the one with the least wrong");
  assert.ok(calls.length + 1 < MOST_CALLS, "with a ranking, the longest job stays below the limit");
});

test("the ranker sees the passing texts in an order that tells nothing, and its order is the owner's order", async () => {
  const { engine, calls } = bench({ rank: (prompt) => JSON.stringify(shownIn(prompt).reverse()) });
  const job = await toDesk(engine, begin(engine, ASK).id);
  const [asked] = calls.filter(({ step }) => step === "rank");
  const places = job.ranking!.order.map((id) => asked!.prompt.indexOf(draftOf(job, id).texts[0]!));
  assert.deepEqual(places, [...places].sort((a, b) => b - a), "the owner sees them in another order than the ranker gave");
  assert.notDeepEqual([...job.ranking!.order].reverse(), ["d1", "d2", "d3", "d4", "d5", "d6"], "the ranker read them as they were written");
  assert.ok(places.every((at) => at > 0));
  await assert.rejects(run(bench({ rank: () => '["T1"]' }).engine), /does not name every text once|gave no answer/u);
  const alone = bench({ review: (prompt) => JSON.stringify(["T1", "T2"].map((text) => ({ text, gate: "voice", quote: "press one button", defect: "Not the voice", severity: "major" }))).replace(/^.*$/u, (all) => (prompt.includes("- voice:") ? all : "[]")), judge: () => "[]" });
  assert.deepEqual((await run(alone.engine)).ranking, { order: ["d3"], learned: 0 });
  assert.equal(alone.calls.filter(({ step }) => step === "rank").length, 0, "one text needs no order");
});

test("the ranker reads what the owner took and left before, and nobody else does", async () => {
  const { engine, calls } = bench();
  const first = await run(engine);
  record(engine.host, first.id, { kind: "chosen", draft: "d2" }, { kind: "edited", draft: "d2", text: `${GOOD} Marmalade.` });
  await advance(engine, first.id);
  const before = calls.length;
  const second = await run(engine, { ...ASK, note: "Another mail" });
  assert.equal(second.ranking!.learned, 1);
  const saw = calls.slice(before).filter(({ prompt }) => prompt.includes("Marmalade")).map(({ step }) => step);
  assert.deepEqual(saw, ["rank"]);
});

test("a text that answers a message is written, checked and read under it, and says who makes the product", async () => {
  const occasion = { text: "Is there anything that splits tips from a zebra POS?", source: "https://forum.example/t/1", date: "2026-12-20", why: "They ask for what we do." };
  const answer = bench();
  await toDesk(answer.engine, begin(answer.engine, { ...ASK, occasion: { ...occasion, answer: true } }).id);
  const saw = (calls: typeof answer.calls): Step[] => [...new Set(calls.filter(({ prompt }) => prompt.includes("zebra")).map(({ step }) => step))].sort();
  assert.deepEqual(saw(answer.calls), ["draft", "plan", "rank", "read", "review"]);
  assert.ok(answer.calls.filter(({ step }) => step === "draft").every(({ prompt }) => prompt.includes("says plainly that the writer makes it")));
  const own = bench();
  await toDesk(own.engine, begin(own.engine, { ...ASK, occasion }).id);
  assert.deepEqual(saw(own.calls), [], "only the owner sees what a text of its own started from");
});

test("the longest job also ends in one run when the reviewer of the other family is missing or silent", async () => {
  for (const wrong of [new CannotStart("It is not installed."), new NoAnswer("It is not signed in.")]) {
    const { engine, calls } = bench(LONGEST);
    const answered = engine.start!;
    const alone: Engine = { ...engine, start: async (model, prompt) => {
      if (model.family === "gemini") throw wrong;
      return answered(model, prompt);
    } };
    const job = await toDesk(alone, begin(alone, ASK).id);
    assert.equal(stage(job), "yours", wrong.message);
    assert.equal(calls.length, 39);
    assert.ok(job.drafts.every(({ verdicts }) => verdicts.at(-1)!.reviewer.weaker), "the record says that the review is weaker");
  }
});

test("a writer who stands by the text hands the draft to the owner", async () => {
  const { engine, calls } = bench({ review: flags("density"), fix: () => "[]" });
  const job = await run(engine);
  assert.deepEqual(job.drafts.map(({ state, rounds }) => [state, rounds]), Array(3).fill(["escalated", 0]));
  assert.equal(calls.filter(({ step }) => step === "review").length, 2);
});

test("no word of the reviewers' half reaches a writer, a planner or the cold reader", async () => {
  const MARK = "zebrafish";
  const marked = diagnostic().map((entry) => ({ ...entry, name: `${entry.name} ${MARK}`, definition: `${MARK} ${entry.definition}`, example: `${entry.example} ${MARK}`, counterexample: `${entry.counterexample} ${MARK}`, source: MARK, id: `${entry.id}-${MARK}` }));
  const names = marked[0]!.name;
  const leaky = (prompt: string, n: number): string => n ? "[]" : JSON.stringify([
    ...(JSON.parse(flags("slop", "one button", { defect: `This is a ${MARK}`, pattern: marked[0]!.id })(prompt)) as object[]),
    ...(JSON.parse(flags("density", "You check the list", { defect: `Uses the ${names}` })(prompt)) as object[]),
  ]);
  const { engine, calls } = bench({ review: leaky }, { diagnostic: marked });
  await run(engine);
  const holds = (step: Step): boolean => calls.some((call) => call.step === step && call.prompt.includes(MARK));
  assert.ok(holds("review") && holds("judge"), "the mark was not planted");
  assert.ok(calls.some(({ step }) => step === "fix"), "no revision was asked for");
  for (const step of ["plan", "accept", "draft", "read", "fix", "rank"] as const) assert.ok(!holds(step), `the ${step} prompt holds the mark`);
});

test("a job that was interrupted goes on without asking again", async () => {
  let broken = true;
  const { engine, calls } = bench({ review: () => (broken ? "" : "[]") });
  const { id } = begin(engine, ASK);
  await advance(engine, id);
  await confirm(engine, id, [1, 2, 3]);
  await assert.rejects(advance(engine, id), /reviewer gave no answer/u);
  assert.equal(calls.filter(({ step }) => step === "review").length, 8, "two tries with each of two models, for each half");
  broken = false;
  assert.equal(stage(await advance(engine, id)), "yours");
  assert.equal(calls.filter(({ step }) => step === "draft").length, 3);
  assert.equal(calls.filter(({ step }) => step === "read").length, 3);
});

test("a program that stops between two records loses no draft", async () => {
  const { engine, calls } = bench();
  const { id } = await run(engine);
  const { entries } = openJob(engine.host, id);
  const drafted = entries.map(({ event }) => event).filter(({ kind }) => kind === "drafted");
  for (const stopped of [1, 2]) {
    const { host } = bench().engine;
    for (const { event } of entries.slice(0, 3)) record(host, id, event);
    for (const event of drafted.slice(0, stopped)) record(host, id, event);
    const again = await advance({ ...engine, host }, id);
    assert.deepEqual(again.drafts.map((draft) => draft.id).sort(), ["d1", "d2", "d3"], `stopped after ${stopped}`);
  }
  assert.ok(calls.length > 11);
});

test("a quote that does not stand in the text is no finding", async () => {
  const { engine, calls } = bench({ review: flags("density", "words nobody wrote") });
  assert.equal(draftOf((await run(engine)), "d1").state, "ready");
  assert.equal(calls.length, 11);
});

test("a criterion that a weak text meets is dropped, and a plan without two others stops the job", async () => {
  const { engine } = bench({ accept: () => "[2]", plan: () => JSON.stringify({ ...plan({ criteria: ["Names the trial once", "Sounds good", "Says who it is for"] }), proof: ["F1"] }) });
  assert.deepEqual((await run(engine)).plan!.criteria, ["Names the trial once", "Says who it is for"]);
  await assert.rejects(run(bench({ accept: () => "[1]" }).engine), /A weak text meets nearly all criteria/u);
});

test("a doubt about truth needs no judge, and a judge can set taste aside", async () => {
  const taste = bench({ review: flags("voice"), judge: () => '[{"n":0,"ruling":"dismissed"},{"n":1,"ruling":"dismissed"}]' });
  assert.deepEqual((await run(taste.engine)).drafts.map(({ state }) => state), ["ready", "ready", "escalated"], "a finding without a ruling goes to the owner");
  const truth = bench({ review: (prompt, n) => (n ? "[]" : flags("veracity")(prompt)) });
  const job = await run(truth.engine);
  assert.equal(draftOf(job, "d1").rounds, 1);
  assert.equal(truth.calls.filter(({ step }) => step === "judge").length, 0);
});

test("a revision changes only the passages it names", async () => {
  const { engine } = bench({ review: (prompt, n) => (n ? "[]" : flags("density")(prompt)) });
  const [first, second] = draftOf((await run(engine)), "d1").texts;
  assert.equal(second, first!.replace("press one button", "press button a"));
});

test("the owner's own text is reviewed again and no writer touches it", async () => {
  const { engine, calls } = bench();
  const { id } = await run(engine);
  record(engine.host, id, { kind: "chosen", draft: "d1" });
  record(engine.host, id, { kind: "edited", draft: "d1", text: `${GOOD} It cuts errors by 90%.` });
  const before = calls.length;
  const job = await advance(engine, id);
  assert.equal(draftOf(job, "d1").state, "chosen");
  assert.ok(draftOf(job, "d1").verdicts.at(-1)!.findings.some(({ quote }) => quote === "90%"));
  assert.deepEqual(calls.slice(before).map(({ step }) => step).sort(), ["judge", "read", "review", "review"]);
});

test("a verdict belongs to every file that the gates are made of", () => {
  const files = madeOf().map((file) => file.replaceAll("\\", "/"));
  for (const name of ["copy/gates/names.json", "copy/gates/sums.ts", "copy/kernel/contracts/judge.md", "copy/kernel/packet.ts", "copy/kernel/job.ts", "copy/voices/voice.ts", "copy/lexicon/lexicon.ts", "copy/engine.ts", "src/figures.ts", "src/text.ts"]) {
    assert.ok(files.some((file) => file.endsWith(name)), name);
  }
  assert.ok(files.every((file) => existsSync(file)));
  const root = join(import.meta.dirname, "../..").replaceAll("\\", "/");
  for (const file of files) assert.match(file.slice(root.length + 1), JUDGES_COPY, "the hook keeps agents of other projects from changing it");
});

test("a changed fact makes the old review worthless", async () => {
  const { engine } = bench();
  const { id } = await run(engine);
  const { job } = openJob(engine.host, id);
  const { basis } = room(engine, job);
  assert.equal(basis(GOOD), draftOf(job, "d1").verdicts[0]!.basis);
  const cheaper = { ...job, request: { ...job.request, facts: job.request.facts.slice(1) } };
  assert.notEqual(room(engine, cheaper).basis(GOOD), basis(GOOD));
  assert.notEqual(room({ ...engine, voices: new Map([...VOICES, ["peer-note", voice({ version: "1.0.1" })]]) }, job).basis(GOOD), basis(GOOD));
});

test("a job names what is missing before it asks a model", () => {
  const missing = (more: object, voices = VOICES): string => whatIsMissing({ ...request({ style: "sales-email" }), ...more }, voices).join(" ");
  const whole = new Map([["peer-note", voice({ samples: Array(5).fill({ excerpt: "Hi" }) })]]);
  assert.equal(missing({}, whole), "");
  assert.match(missing({ facts: [] }, whole), /Verified facts/u);
  assert.match(missing({ language: [] }, whole), /customers' own words/u);
  assert.match(missing({}), /Real samples/u);
  assert.match(missing({ voice: "robot" }), /"robot" does not exist/u);
  assert.match(missing({}, new Map([["peer-note", voice({ missing: "It has 2 of 5." })]])), /complete yet/u);
  assert.match(whatIsMissing(request({ channel: "telegram" }), whole).join(" "), /No kind of text fits/u);
  assert.match(missing({ colour: "red" }), /unexpected "colour"/u);
  assert.match(missing({ practice: true, second: "dry-wit" }, new Map([["peer-note", voice({ clashes: ["dry-wit"] })], ["dry-wit", voice({ id: "dry-wit", name: "Dry wit" })]])), /cannot be blended/u);
});

test("the same request is the same job", () => {
  const { engine } = bench();
  assert.equal(begin(engine, ASK).id, begin(engine, ASK).id);
  assert.notEqual(begin(engine, ASK, "old-job").id, begin(engine, ASK).id);
});

test("each planted mistake of the first prototype that code can see is seen", async () => {
  const { engine } = bench();
  const here = room(engine, await run(engine));
  const seen = (text: string): string[] => codeFindings(here, text).map(({ gate }) => gate);
  assert.ok(seen("It cuts payroll errors by 90%. Start the free trial.").includes("veracity"));
  assert.ok(seen("It's not just payroll. It's peace of mind. Start the free trial.").includes("slop"));
  assert.ok(seen("Tablepay is the IRS-approved way to split tips. Start the free trial.").includes("veracity"));
  assert.deepEqual(seen(GOOD), []);
});
