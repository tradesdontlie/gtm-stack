import assert from "node:assert/strict";
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { ReviewerConfig } from "../src/reviewers.ts";
import { openPackage } from "../src/workspace.ts";
import { goodDraft, writePackage } from "./support/package.ts";
import { tempFolder } from "./support/temp.ts";
import { saying, workshop, type Workshop } from "./support/workshop.ts";

// What a verdict is worth: how it stands, what a second look settles, and how the author may disagree.

const POST = goodDraft().assets[0]!.text;
const ASSET = { id: "a-post", channel: "studio-forum" };

type Bench = Workshop & {
  /** Saves the post with this text. */
  write: (text: string, id?: string) => Promise<unknown>;
  review: (lens?: string, target?: string) => Promise<any>;
  /** What each review was asked, in order. */
  prompts: () => string[];
  weak: () => Promise<string[]>;
  problems: () => Promise<string[]>;
};

/** A finished package, and a reviewer that gives these answers one after the other. The last one is repeated. An answer of null is a failure. */
async function bench(...answers: (object[] | null)[]): Promise<Bench> {
  const shop = await workshop();
  after(shop.close);
  const draft = goodDraft();
  draft.meta.niche = { id: "none", version: "0" };
  cpSync(writePackage(draft), join(shop.host.project, "launch/glaze-log"), { recursive: true });

  const folder = tempFolder("reviewer-");
  const asked = join(folder, "asked.jsonl");
  const program = join(folder, "reviewer.mjs");
  writeFileSync(program, `import fs from "node:fs"; let prompt = ""; for await (const chunk of process.stdin) prompt += chunk;
fs.appendFileSync(${JSON.stringify(asked)}, JSON.stringify(prompt) + "\\n");
const answers = ${JSON.stringify(answers)}; const n = fs.readFileSync(${JSON.stringify(asked)}, "utf8").trim().split("\\n").length;
const findings = answers[Math.min(n, answers.length) - 1];
if (!findings) { console.error("quota used up"); process.exit(3); }
process.stdout.write(JSON.stringify({ findings }));`);
  const reviewer: ReviewerConfig = { family: "gemini", model: "gemini-test", command: [process.execPath, program] };
  shop.host.reviewers = { gemini: reviewer, claude: saying('{"findings":[]}', "claude") };
  const check = (): Promise<any> => shop.call("gtm_check");
  return {
    ...shop,
    write: (text, id = ASSET.id) => shop.call("gtm_asset", { ...ASSET, id, text }),
    review: async (lens = "claims", target = "asset:a-post") => (await shop.call("gtm_review", { targets: [target], lenses: [lens] }))[0],
    prompts: () => (existsSync(asked) ? readFileSync(asked, "utf8").trim().split("\n").map((line) => JSON.parse(line) as string) : []),
    weak: async () => (await check()).weakPoints.map((point: { id: string }) => point.id).filter((id: string) => !/^(?:guess|supplied|testimonial|niche|zero-cost):/u.test(id)),
    problems: async () => (await check()).problems.filter((p: { where: string }) => p.where === "asset:a-post").map((p: { message: string }) => p.message),
  };
}
const found = (severity: string, proof: unknown, text = "The words promise more than the claim shows."): object => ({ severity, text, proof });
/** A version of the post that a reader can tell from the others. */
const version = (n: number): string => `${POST}\nAsk us anything, version ${"i".repeat(n)}.\n`;

test("a blocker without a proof that can be matched is kept, and closes the gate until a second look", async () => {
  const shop = await bench([found("blocker", "The quoted words are about price only.")], []);
  await shop.write(version(1));
  const first = await shop.review();
  assert.equal(first.verdict, "blocked");
  assert.deepEqual(first.findings.map((f: any) => [f.severity, f.unproven]), [["blocker", true]]);
  assert.match(first.note, /f-1.*once more/su);
  assert.match((await shop.problems()).join("\n"), /claims review.*once more/su);

  const second = await shop.review();
  assert.equal(second.verdict, "clear");
  assert.match(shop.prompts()[1]!, /second look/u);
  assert.match(shop.prompts()[1]!, /The words promise more than the claim shows/u);
  await shop.review();
  assert.equal(shop.prompts().length, 2, "two looks are the end of it");
  assert.doesNotMatch((await shop.problems()).join("\n"), /claims/u);
  assert.deepEqual(await shop.weak(), ["unproven:asset:a-post/claims/f-1"], "the owner still reads it");
});

test("a second look that finds the proof closes the gate, and one that finds none again does not", async () => {
  const proven = await bench([found("blocker", "Trust me.")], [found("blocker", "c-export")]);
  await proven.write(version(1));
  await proven.review();
  assert.equal((await proven.review()).verdict, "blocked");
  assert.match((await proven.problems()).join("\n"), /claims review.*still open: f-2/su, "findings of two looks have different names");

  const careless = await bench([found("major", "Trust me.")], [found("blocker", ["none"], "Nobody can check this.")]);
  await careless.write(version(1));
  await careless.review();
  await careless.review();
  assert.doesNotMatch((await careless.problems()).join("\n"), /claims/u, "a careless reviewer cannot hold the work back for ever");
  assert.deepEqual(await careless.weak(), ["unproven:asset:a-post/claims/f-1", "unproven:asset:a-post/claims/f-2"]);
});

test("a proven finding is not undone by asking again", async () => {
  const shop = await bench([found("blocker", "Trust me."), found("major", "c-export")], []);
  await shop.write(version(1));
  await shop.review();
  const again = await shop.review();
  assert.deepEqual([again.verdict, shop.prompts().length], ["blocked", 1]);
  assert.match(again.note, /stands/u);
});

test("a verdict that was removed from its file is missed, so nobody can ask again by deleting it", async () => {
  const shop = await bench([found("major", "c-price", "No proof of the price.")], []);
  const missing = async (): Promise<{ where: string; message: string }[]> =>
    (await shop.call("gtm_check")).problems.filter(({ rule }: { rule: string }) => rule === "ledger-chain");
  await shop.write(version(1));
  assert.equal((await shop.review()).verdict, "blocked");
  assert.deepEqual(await missing(), []);
  const file = join(shop.host.project, "launch/glaze-log/reviews/log.jsonl");
  const lines = readFileSync(file, "utf8").split("\n");
  writeFileSync(file, lines.filter((line) => !line.includes("No proof of the price.")).join("\n"));
  assert.equal((await shop.review()).verdict, "clear");
  const [gone] = await missing();
  assert.equal(gone!.where, "reviews/log.jsonl");
  assert.match(gone!.message, /row \d+.*asset:a-post through the lens claims: blocked/iu);
  writeFileSync(file, `${readFileSync(file, "utf8").trimEnd()}\n${lines.find((line) => line.includes("No proof of the price."))}\n`);
  assert.deepEqual(await missing(), [], "putting it back repairs it");
});

test("changes that no reader would notice are not a new version, and any other change is one", async () => {
  const shop = await bench([found("blocker", "c-export")], []);
  await shop.write(version(1));
  await shop.review();
  const same = [`${version(1)}\n\n\n`, version(1).replaceAll(". ", ".  "), version(1).replaceAll("\n", "\r\n"), version(1).replace("Stop", "St\u200Bop"), version(1).replaceAll('"', "\u201D")];
  for (const text of same) {
    await shop.write(text);
    assert.equal((await shop.review()).verdict, "blocked", JSON.stringify(text));
  }
  await shop.write(version(1), "a-copy");
  assert.equal((await shop.review("claims", "asset:a-copy")).verdict, "blocked", "another name for the same words");
  assert.equal(shop.prompts().length, 1);
  await shop.write(version(1).replace("Stop losing", "stop losing"));
  assert.equal((await shop.review()).verdict, "clear");
});

test("a layer that only changed in spaces or in the order of its claims keeps its verdict, and so do the layers after it", async () => {
  const shop = await bench([]);
  const fields = structuredClone(goodDraft().fields.market) as Record<string, { value: string; claims: string[] }>;
  fields["whyNow"] = { value: "Cards get lost.", claims: ["c-paper", "c-rival-price"] };
  await shop.call("gtm_layer", { layer: "market", fields });
  await shop.review("gate", "layer:market");
  assert.equal((await shop.call("gtm_check")).gates.icp, "stale");
  await shop.call("gtm_layer", { layer: "icp", fields: goodDraft().fields.icp });
  await shop.review("gate", "layer:icp");

  fields["whyNow"] = { value: " Cards  get lost.\n", claims: ["c-rival-price", "c-paper"] };
  await shop.call("gtm_layer", { layer: "market", fields });
  const { gates } = await shop.call("gtm_check");
  assert.deepEqual([gates.market, gates.icp], ["pass-with-assumptions", "pass"]);
});

test("one call with the same lens three times runs one review", async () => {
  const shop = await bench([]);
  await shop.write(version(1));
  const given = await shop.call("gtm_review", { targets: ["asset:a-post"], lenses: ["claims", "claims", "claims"] });
  assert.deepEqual([given.length, shop.prompts().length], [1, 1]);
});

test("one call judges several texts at the same time, and every verdict is on record", async () => {
  const shop = await bench([]);
  await shop.write(version(1));
  await shop.write(version(2), "a-second-post");
  const seen = join(tempFolder("together-"), "seen.txt");
  // It answers only when the other review has started too.
  shop.host.reviewers = { gemini: { family: "gemini", model: "gemini-test", command: [process.execPath, "-e", `const fs = require("node:fs"); fs.appendFileSync(${JSON.stringify(seen)}, "x");
    let n = 0; const wait = setInterval(() => { if (fs.readFileSync(${JSON.stringify(seen)}, "utf8").length > 1) { console.log('{"findings":[]}'); clearInterval(wait); } else if (++n > 200) process.exit(3); }, 50); process.stdin.resume();`] } };
  const given = await shop.call("gtm_review", { targets: ["asset:a-post", "asset:a-second-post"], lenses: ["claims"] });
  assert.deepEqual(given.map((r: any) => [r.target, r.verdict]), [["asset:a-post", "clear"], ["asset:a-second-post", "clear"]]);
  assert.deepEqual((await shop.call("gtm_check")).problems.filter(({ rule }: { rule: string }) => /seal|ledger/u.test(rule)), []);
  await assert.rejects(shop.call("gtm_review", { targets: ["asset:a-post", "asset:nowhere"] }), /no asset "nowhere"/u);
});

test("the second reviewer is asked only when the better one gives no answer", async () => {
  const blocked = [found("blocker", "c-export")];
  const shop = await bench(blocked, blocked, null, null);
  await shop.write(version(1));
  await shop.review();
  await shop.write(`${version(1)} `);
  const shopping = { targets: ["asset:a-post"], lenses: ["claims"] };
  await assert.rejects(shop.call("gtm_review", { ...shopping, reviewer: "claude" }), /would refuse this call/u, "the lead cannot name a reviewer");
  assert.equal((await shop.call("gtm_review", shopping))[0].verdict, "blocked", "one more space");
  await shop.write(version(2));
  assert.deepEqual((await shop.call("gtm_review", shopping)).map((r: any) => [r.verdict, r.by]), [["blocked", "gemini-test"]], "the better reviewer can answer");
  await shop.write(version(3));
  const instead = await shop.review();
  assert.deepEqual([instead.verdict, instead.by], ["clear", "claude-1"]);
  assert.match(instead.instead, /gemini.*quota used up/su);

  const garbled = await bench([{ severity: "critical", text: "The price is wrong.", proof: "c-price" }]);
  await garbled.write(version(1));
  const { failed } = await garbled.review();
  assert.match(failed, /not in the right form/u, "a warning in the wrong form is not silence, so no other reviewer may talk over it");

  shop.host.reviewers = { gemini: shop.host.reviewers!["gemini"]! };
  await shop.write(version(4));
  assert.match((await shop.review()).failed, /gemini.*quota used up.*claude.*not set up/su);
});

test("a marker with spaces in it names the same claim for the review and for the check", async () => {
  const shop = await bench([]);
  await shop.write(version(1).replace("{claim:c-price}", "{claim: c-price }"));
  await shop.review();
  assert.doesNotMatch((await shop.problems()).join("\n"), /claims review/u);
});

test("new options are something new for the CFO, and for nobody else", async () => {
  const shop = await bench([found("blocker", "bets.json: the budget is a wish")], []);
  const { bets } = goodDraft();
  await shop.write(version(1));
  assert.equal((await shop.review("cfo")).verdict, "blocked");
  await shop.review("buyer");
  await shop.call("gtm_bets", { bets });
  assert.equal((await shop.review("cfo")).verdict, "blocked", "the same options saved again");
  await shop.call("gtm_bets", { bets: { ...bets, budgetUsd: 400 } });
  assert.match((await shop.problems()).join("\n"), /changed after its cfo review/u);
  assert.doesNotMatch((await shop.problems()).join("\n"), /buyer/u);
  assert.equal((await shop.review("cfo")).verdict, "clear");
  assert.doesNotMatch((await shop.problems()).join("\n"), /cfo/u);
});

test("the report counts the refusals before a pass, and the owner is told from the third on", async () => {
  const no = [found("major", "c-export")];
  const shop = await bench(no, no, [], no, []);
  const refusals = async (): Promise<number> => (await shop.call("gtm_check")).reviews.find((r: any) => r.lens === "claims" && r.target === "asset:a-post").refusals;
  for (const n of [1, 2]) {
    await shop.write(version(n));
    await shop.review();
  }
  assert.equal(await refusals(), 1, "the verdict that counts now is not one of those before it");
  await shop.write(version(3));
  await shop.review();
  assert.equal(await refusals(), 2);
  assert.deepEqual(await shop.weak(), [], "refused twice and then improved is the normal way of working");
  for (const n of [4, 5]) {
    await shop.write(version(n));
    await shop.review();
  }
  assert.equal(await refusals(), 3);
  assert.deepEqual(await shop.weak(), ["refused:asset:a-post/claims"]);
});

const ANSWER = { target: "asset:a-post", lens: "claims", finding: "f-1", reason: "The claim lists the export as shipped in version 1.0, and the post says no more than that.", evidence: "c-export" };

test("the author can answer a major finding with evidence, and the owner reads both sides", async () => {
  const shop = await bench([found("major", "c-export", "The export is not shown to work.")]);
  await shop.write(version(1));
  assert.match((await shop.review()).note, /gtm_answer/u);
  await shop.call("gtm_answer", ANSWER);
  assert.doesNotMatch((await shop.problems()).join("\n"), /claims/u);
  const { weakPoints } = await shop.call("gtm_check");
  const point = weakPoints.find((p: { id: string }) => p.id === "disputed:asset:a-post/claims/f-1");
  for (const words of ["The export is not shown to work.", ANSWER.reason, "c-export"]) assert.ok(point.message.includes(words), words);

  await assert.rejects(shop.call("gtm_answer", { ...ANSWER, reason: "Something else." }), /already has an answer/u);
  await shop.write(version(2));
  assert.match((await shop.problems()).join("\n"), /changed after its claims review/u, "an answer falls away with the review it belongs to");
  assert.deepEqual(await shop.weak(), []);
});

test("an answer that points to nothing, or to a finding that is not there, is refused", async () => {
  const shop = await bench([found("major", "c-export"), found("minor", "c-export")]);
  await shop.write(version(1));
  await shop.review();
  const cases: [object, RegExp][] = [
    [{ evidence: "the work is fine" }, /claim ID, a file.*decisions\.tsv:/u], [{ evidence: "c-none" }, /claim ID/u], [{ evidence: "sources/none.csv" }, /claim ID/u],
    [{ evidence: "decisions.tsv" }, /claim ID/u], [{ evidence: "decisions.tsv:2" }, /claim ID/u], [{ evidence: "decisions.tsv:0" }, /claim ID/u],
    [{ evidence: "reviews/log.jsonl" }, /claim ID/u], [{ evidence: "./decisions.tsv" }, /claim ID/u], [{ evidence: "sources" }, /claim ID/u], [{ evidence: "../../../home/seal.key" }, /claim ID/u],
    [{ finding: "f-9" }, /no finding "f-9".*f-1, f-2/u], [{ lens: "buyer" }, /no finding/u], [{ target: "layer:market" }, /no finding/u],
  ];
  for (const [change, message] of cases) await assert.rejects(shop.call("gtm_answer", { ...ANSWER, ...change }), message, JSON.stringify(change));
  assert.match((await shop.problems()).join("\n"), /still open: f-1/u);
  await shop.call("gtm_answer", { ...ANSWER, evidence: "decisions.tsv:1" });
  await shop.call("gtm_answer", { ...ANSWER, finding: "f-2", evidence: "sources/facts.csv" });
  assert.deepEqual(await shop.weak(), ["disputed:asset:a-post/claims/f-1", "disputed:asset:a-post/claims/f-2"]);
});

test("a blocker can never be answered, also when its proof could not be matched", async () => {
  const shop = await bench([found("blocker", "c-export"), found("blocker", "Trust me.")]);
  await shop.write(version(1));
  await shop.review();
  for (const finding of ["f-1", "f-2"]) await assert.rejects(shop.call("gtm_answer", { ...ANSWER, finding }), /blocker.*cannot be answered/u);
  assert.match((await shop.problems()).join("\n"), /still open: f-1/u);
});

test("a target takes two disputed major findings, over all its lenses, and no third", async () => {
  const shop = await bench([found("major", "c-export"), found("major", "c-price"), found("minor", "c-ana")], [found("major", "c-price")]);
  await shop.write(version(1));
  await shop.review();
  await shop.review("buyer");
  for (const finding of ["f-1", "f-2", "f-3"]) await shop.call("gtm_answer", { ...ANSWER, finding });
  await assert.rejects(shop.call("gtm_answer", { ...ANSWER, lens: "buyer" }), /2 disputed major findings/u);
  assert.match((await shop.problems()).join("\n"), /buyer review.*still open: f-1/u);
  assert.equal(openPackage(shop.host, "glaze-log").answers.length, 3);
});
