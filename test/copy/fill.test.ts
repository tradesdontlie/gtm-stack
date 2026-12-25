import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { runCopy } from "../../copy/cli.ts";
import { styles } from "../../copy/styles/style.ts";
import { advance, type Engine } from "../../copy/engine.ts";
import { stage } from "../../copy/kernel/job.ts";
import { listJobs, openJob, record } from "../../copy/kernel/store.ts";
import { renewed, requestsOf, scout, type Book, type Signal } from "../../copy/playbooks/fill.ts";
import { byLuck, EACH, ENOUGH, hear, isConfirmed, neighbours, openTests, passageOf, prepareTests } from "../../copy/playbooks/hear.ts";
import { choices, jobsOf, pace } from "../../copy/taste.ts";
import { ASK, bench, GOOD, run, VOICES, type Said } from "./bench.ts";
import { request } from "./support.ts";
import { voice } from "./voices.ts";

// --- Finding what is worth writing ---------------------------------------------------------------

const { product, what, facts, language, rivals } = request();
const BOOK: Book = {
  product, what, facts, language: [...language, { text: "I cry in the walk-in.", source: "call", permission: "internal only" }], rivals, practice: true,
  places: [
    { id: "mail", channel: "email", style: "sales-email", reader: "the owner of one small restaurant", awareness: "problem", action: { do: "start the free trial", words: ["free trial"] }, footer: "Unsubscribe: [link]\nPostal address: [address]", note: "Short." },
    { id: "forum", channel: "reddit", reader: "owners in a forum", awareness: "problem", action: { do: "nothing", words: [] } },
  ],
};
const SIGNALS: Signal[] = [
  { source: "https://forum.example/t/1", date: "2026-12-20", text: "Tips again. Is there anything that splits tips from Square?", place: "forum" },
  { source: "https://news.example/a", date: "2026-12-21", text: "Forty restaurants paid tips late this month, the state says." },
];
const opening = (more: object = {}) => ({ place: "mail", signal: 1, quote: "Forty restaurants paid tips late", why: "It is in the news.", idea: "Late tips come from hand work.", ...more });

test("an opening counts only when its words stand in the material, and an answer only where the message is", () => {
  const made = (...openings: object[]) => requestsOf(BOOK, SIGNALS, openings as never);
  const [own] = made(opening());
  assert.deepEqual([own!.channel, own!.note, own!.occasion], ["email", "Short.", { text: "Forty restaurants paid tips late", source: "https://news.example/a", date: "2026-12-21", why: "It is in the news.", idea: "Late tips come from hand work." }]);
  const [answer] = made(opening({ place: "forum", signal: 0, quote: "splits tips from Square", answer: true }));
  assert.deepEqual([answer!.occasion!.text, answer!.occasion!.answer], [SIGNALS[0]!.text, true], "the writer answers the whole message");
  assert.equal(made(opening({ signal: undefined, quote: "It never stops being Thursday" }))[0]!.occasion!.date, "standing");
  assert.equal(made(opening({ idea: "Forty restaurants had the same bad month." })).length, 1, "an idea may speak of a number in the message");
  const heard: Signal[] = [{ source: "s", date: "2026-12-20", text: "I run a diner with 500 staff and pay $190/mo. I heard Tablepay costs $9 a month." }];
  const ideas = (idea: string): number => requestsOf(BOOK, heard, [opening({ signal: 0, quote: "I run a diner", idea })] as never).length;
  assert.deepEqual(["They pay $190 a month today.", "Show how it covers 50 states.", "Show a price of $19.", "Tell them Tablepay costs $9 a month."].map(ideas), [1, 0, 0, 0], "a part of a number is another number, and a rumor about the product is no fact");
  for (const [why, more] of Object.entries({
    "a person whom only a stranger named": { idea: "Answer Maria at diner@evil.example." }, "words that nobody wrote": { quote: "Sixty restaurants closed" }, "a place that is not in the book": { place: "billboard" }, "a message that does not exist": { signal: 7 },
    "no words at all": { quote: " " }, "an idea with a number that nobody stated": { idea: "The program saves 9 hours a week." },
    "an answer away from its message": { signal: 0, quote: "splits tips from Square", answer: true }, "an answer to the news": { answer: true }, "what a customer said in confidence": { signal: undefined, quote: "I cry in the walk-in" },
  })) assert.deepEqual(made(opening(more)), [], why);
});

test("the scout never brings the same opening twice, and hears what the owner turned down", async () => {
  const { engine, calls } = bench({ scout: () => JSON.stringify([opening(), opening(), opening({ place: "forum", signal: 0, quote: "Tips again", answer: true })]) });
  const found = await scout(engine, BOOK, SIGNALS, 20, []);
  assert.equal(found.length, 2);
  assert.equal((await scout(engine, BOOK, SIGNALS, 1, [])).length, 1);
  assert.ok(!calls[0]!.prompt.includes("walk-in"), "what was said in confidence reached the scout");
  const job = await run(engine, found[0]!);
  record(engine.host, job.id, { kind: "rejected", why: "We never use bad news." });
  const again = await scout(engine, BOOK, SIGNALS, 20, jobsOf(engine.host));
  assert.deepEqual(again.map(({ channel }) => channel), ["reddit"]);
  assert.match(calls.at(-1)!.prompt, /The owner turned it down: We never use bad news\./u);
  await assert.rejects(scout(engine, BOOK, [{ ...SIGNALS[0]!, place: "billboard" }], 20, []), /no place "billboard"/u);
  await assert.rejects(scout(engine, { ...BOOK, facts: [{ id: "F1" }] } as never, [], 20, []), /right form/u);
});

test("many messages are read in groups, and the best of each group comes first", async () => {
  const many = Array.from({ length: 45 }, (_, i): Signal => ({ source: `s${i}`, date: "2026-12-20", text: `Message ${i} about tips` }));
  const { engine, calls } = bench({ scout: (prompt) => JSON.stringify([0, 1].map((n) => opening({ signal: n, quote: new RegExp(`\\[${n}\\][^\\n]*\\n(.*)`, "u").exec(prompt)![1] }))) });
  const found = await scout(engine, BOOK, many, 4, []);
  assert.equal(calls.length, 3);
  assert.deepEqual(found.map(({ occasion }) => occasion!.source), ["s0", "s20", "s40", "s1"]);
});

test("one command fills the desk from the book, and a second run writes nothing again", async () => {
  const { engine } = bench({ scout: () => JSON.stringify([opening(), opening({ signal: undefined, quote: "It never stops being Thursday" })]) });
  mkdirSync(engine.host.project, { recursive: true });
  const [book, signals] = [["book.json", BOOK], ["signals.json", SIGNALS]].map(([name, value]) => (writeFileSync(join(engine.host.project, name as string), JSON.stringify(value)), join(engine.host.project, name as string)));
  const fill = (...more: string[]): Promise<string> => runCopy(["fill", book!, signals!, ...more], { engineOf: () => engine, isTerminal: false });
  assert.match(await fill(), /^2 of 2 texts are on the desk, with 12 versions/u);
  assert.match(await fill(), /^Nothing new is worth writing/u);
  assert.equal(listJobs(engine.host).length, 2);
  await assert.rejects(fill("--most", "many"), /number from 1 to 99/u);
});

test("a run that broke off is taken up by the next one", async () => {
  const said: Said = { scout: () => JSON.stringify([opening()]), plan: () => "no plan" };
  const { engine, calls } = bench(said);
  mkdirSync(engine.host.project, { recursive: true });
  const book = join(engine.host.project, "book.json");
  const signals = join(engine.host.project, "signals.json");
  writeFileSync(book, JSON.stringify(BOOK));
  writeFileSync(signals, JSON.stringify(SIGNALS));
  const fill = (): Promise<string> => runCopy(["fill", book, signals, "--most", "1"], { engineOf: () => engine, isTerminal: false });
  assert.match(await fill(), /^0 of 1 texts are on the desk[^]*The same command takes them up again/u);
  const scouted = calls.filter(({ step }) => step === "scout").length;
  await fill();
  assert.deepEqual([calls.filter(({ step }) => step === "scout").length, listJobs(engine.host).length], [scouted, 1], "what is unfinished fills the places first");
  delete said.plan;
  assert.match(await fill(), /^1 of 1 texts are on the desk/u);
  assert.match(await fill(), /^Nothing new is worth writing/u);
});

test("an opening that was turned down does not come back with a few more words", async () => {
  const { engine } = bench({ scout: () => JSON.stringify([opening({ quote: "Forty restaurants paid tips late this month" }), opening({ quote: "the state says" })]) });
  const job = await run(engine, requestsOf(BOOK, SIGNALS, [opening()] as never)[0]!);
  record(engine.host, job.id, { kind: "rejected", why: "Not worth saying" });
  assert.deepEqual((await scout(engine, BOOK, SIGNALS, 20, jobsOf(engine.host))).map(({ occasion }) => occasion!.text), ["the state says"]);
});

test("a job that is taken up again gets the facts that the book has today", () => {
  const [old] = requestsOf(BOOK, SIGNALS, [opening({ idea: "It costs $49 a month." })] as never);
  const price = BOOK.facts.find(({ text }) => text.includes("$49"))!;
  const put = (text: string): Book => ({ ...BOOK, facts: BOOK.facts.map((fact) => (fact === price ? { ...fact, text } : fact)) });
  assert.deepEqual(renewed(BOOK, old!), old, "the same book gives the same request, and so the same job");
  const now = renewed(put(`${price.text} It was corrected.`), old!);
  assert.ok(now!.facts.some(({ text }) => text.endsWith("It was corrected.")));
  assert.equal(renewed(put(price.text.replaceAll("$49", "$59")), old!), null, "the idea names a price that is gone");
  assert.equal(renewed({ ...BOOK, places: BOOK.places.slice(1) }, old!), null);
});

// --- Hearing a voice once ---------------------------------------------------------------------------

test("a voice is confirmed only when luck would rarely do as well", () => {
  assert.ok(Math.abs(byLuck(6, 6) - 1 / 924) < 1e-12);
  assert.equal(byLuck(1, 1), 1 / 2);
  assert.equal(byLuck(12, 6), 1, "whoever marks everything proves nothing");
  const enough = (marked: number, right: number): boolean => byLuck(marked, right) < ENOUGH;
  assert.deepEqual([enough(6, 5), enough(6, 4), enough(4, 4), enough(3, 3)], [true, false, true, false]);
});

test("a passage hides the subject and the action", () => {
  assert.doesNotMatch(passageOf(GOOD, ["free trial"]), /subject:|free trial/iu);
  assert.equal(passageOf("Start the free trial.", ["free trial"]), "Start the free trial.");
});

test("the passages of other voices come from voices close to it", () => {
  assert.deepEqual(neighbours(VOICES.get("peer-note")!, styles().get("sales-email")!, VOICES).map(({ id }) => id), ["kitchen-table-letter", "dry-wit", "story-lead"]);
});

/** Six jobs in one voice, and the test that they make. */
async function heard(): Promise<{ engine: Engine; calls: { step: string }[] }> {
  const { engine, calls } = bench({ draft: (_, n) => GOOD.replace("the list", `the list${" again".repeat(n % 3)}${" today".repeat(n / 3)}`), decoy: (_, n) => `Subject: Hi\n\nGreetings. The ledger is balanced with care${" and love".repeat(n)}. Farewell.` });
  for (let i = 0; i < EACH; i++) await run(engine, { ...ASK, note: `Mail ${i}` });
  return { engine, calls };
}
test("the owner hears each voice once, blind, and a voice that changed is heard again", async () => {
  const { engine, calls } = await heard();
  const jobs = jobsOf(engine.host);
  assert.deepEqual(await prepareTests(engine, jobs.slice(1)), [], "five texts are not enough");
  assert.deepEqual(await prepareTests(engine, jobs), ["peer-note"]);
  const made = calls.length;
  assert.deepEqual(await prepareTests(engine, jobs), []);
  assert.equal(calls.length, made, "a test that exists costs nothing");
  const [test] = openTests(engine);
  assert.equal(test!.passages.length, 2 * EACH);
  assert.ok(!JSON.stringify(test).includes('"ours"'), "the page gets the answers");
  const ours = test!.passages.flatMap((text, i) => (text.includes("ledger") ? [] : [i]));
  assert.equal(ours.length, EACH);
  assert.throws(() => hear(engine, "peer-note", []), /at least one/u);
  assert.throws(() => hear(engine, "peer-note", [99]), /at least one/u);
  assert.throws(() => hear(engine, "luxury", [0]), /no test/u);
  assert.equal(isConfirmed(engine, VOICES.get("peer-note")!), false);
  assert.deepEqual(hear(engine, "peer-note", ours), { confirmed: true, right: 6, of: 6 });
  assert.equal(isConfirmed(engine, VOICES.get("peer-note")!), true);
  assert.deepEqual(openTests(engine), []);
  assert.throws(() => hear(engine, "peer-note", ours), /already/u);
  const changed = voice({ version: "2.0.0", name: "peer-note" });
  assert.equal(isConfirmed({ ...engine, voices: new Map([["peer-note", changed]]) }, changed), false);
});

test("a voice that the owner cannot tell from others stays unconfirmed", async () => {
  const { engine } = await heard();
  await prepareTests(engine, jobsOf(engine.host));
  const [test] = openTests(engine);
  const theirs = test!.passages.flatMap((text, i) => (text.includes("ledger") ? [i] : []));
  assert.deepEqual(hear(engine, "peer-note", theirs), { confirmed: false, right: 0, of: 6 });
  assert.equal(isConfirmed(engine, VOICES.get("peer-note")!), false);
});

// --- Taste and time ---------------------------------------------------------------------------------------

test("the owner's choices and minutes are counted, and the order is compared with luck", async () => {
  const { engine } = bench();
  const ids: string[] = [];
  for (let i = 0; i < 4; i++) ids.push((await run(engine, { ...ASK, note: `Mail ${i}` })).id);
  const first = (id: string, n: number): string => openJob(engine.host, id).job.ranking!.order[n]!;
  record(engine.host, ids[0]!, { kind: "chosen", draft: first(ids[0]!, 0), seconds: 30 });
  record(engine.host, ids[1]!, { kind: "chosen", draft: first(ids[1]!, 1), seconds: 60 }, { kind: "edited", draft: first(ids[1]!, 1), text: `${GOOD} Mine.`, seconds: 60 });
  await advance(engine, ids[1]!);
  record(engine.host, ids[2]!, { kind: "rejected", why: "Not worth saying", seconds: 30 });
  assert.equal(stage(openJob(engine.host, ids[3]!).job), "yours");
  assert.deepEqual(pace(jobsOf(engine.host)), { decided: 3, taken: 2, first: 1, byLuck: 2 / 3, edited: 1, minutes: 3 });
  const learned = choices(jobsOf(engine.host), "sales-email");
  assert.equal(learned.length, 2);
  assert.ok(learned.some(({ took }) => took.endsWith("Mine.")), "the ranker learns from the text as the owner left it");
  assert.ok(learned.every(({ took, left }) => took !== left));
  assert.match(await runCopy(["pace"], { engineOf: () => engine, isTerminal: false }), /3\.0 minutes on the desk, 1\.5 for each text that was taken/u);
});

test("a version from below the first three was one of all, and a text that the owner tried and left counts as left", async () => {
  const { engine } = bench();
  const { id } = await run(engine, ASK, [1, 2, 3, 4, 5, 6]);
  const { order } = openJob(engine.host, id).job.ranking!;
  record(engine.host, id, { kind: "chosen", draft: order[0]! }, { kind: "edited", draft: order[0]!, text: `${GOOD} It cuts errors by 90%.` });
  await advance(engine, id);
  record(engine.host, id, { kind: "chosen", draft: order[4]! });
  assert.equal(pace(jobsOf(engine.host)).byLuck, 1 / order.length);
  const { left } = choices(jobsOf(engine.host), "sales-email")[0]!;
  assert.equal(left, openJob(engine.host, id).job.drafts.find((draft) => draft.id === order[0])!.texts[0], "the words of the engine count, and not the owner's");
});
