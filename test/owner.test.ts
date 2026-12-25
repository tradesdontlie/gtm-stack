import assert from "node:assert/strict";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { runCli } from "../src/cli.ts";
import { answerFor } from "../src/answers.ts";
import { LAYER_IDS } from "../src/layers.ts";
import { recordOutcome } from "../src/outcomes.ts";
import { supply } from "../src/capture.ts";
import { tools } from "../src/tools.ts";
import type { Host } from "../src/workspace.ts";
import { goodDraft } from "./support/package.ts";
import { workshop, type Workshop } from "./support/workshop.ts";

// Everything the owner does after the request: they read the brief and say yes in the chat.

let shop: Workshop;
before(async () => {
  shop = await workshop();
  cpSync(join(import.meta.dirname, "../skills"), join(shop.host.plugin, "skills"), { recursive: true });
});
after(() => shop.close());

const cli = (host: Host, ...args: string[]): Promise<{ text: string; code: number }> => runCli([...args, "--in", host.project], () => host);
const root = (): string => join(shop.host.project, "launch/glaze-log");

test("a yes in the chat approves exactly what the owner saw, and the texts come out ready", async () => {
  const draft = goodDraft();
  const post = draft.assets[0]!;
  mkdirSync(join(shop.host.project, "owner"), { recursive: true });
  writeFileSync(join(shop.host.project, "owner/facts.csv"), readFileSync(shop.factsFile));
  const go = await shop.call("gtm_go", { job: "launch", title: "Glaze Log", goal: "Ten paying studios", niche: "none" });
  assert.match(go, /Saved as sources: sources\/facts\.csv/u);
  await shop.call("gtm_capture", { url: shop.pageUrl, name: "rival" });
  await shop.call("gtm_claim", { claims: draft.claims });
  await shop.call("gtm_metrics", draft.metrics as never);
  for (const layer of LAYER_IDS) {
    await shop.call("gtm_layer", { layer, fields: draft.fields[layer] });
    await shop.call("gtm_review", { targets: [`layer:${layer}`] });
  }
  await shop.call("gtm_bets", { bets: draft.bets });
  await shop.call("gtm_asset", { id: "a-post", channel: post.channel, text: `${post.text}\nSign up: {fill:the signup link}\n{fill:the founder's name}\n` });
  await shop.call("gtm_review", { targets: ["asset:a-post"] });
  const proposal = {
    kind: "launch", actions: [{ id: "act-post", type: "publish", channel: "studio-forum", what: "Post on Friday morning", undo: "Delete the post", asset: "a-post", on: "2026-06-19" }], spendCapUsd: 0, expires: "2026-07-01T00:00:00Z",
    why: { reason: "Studios already lose paper cards. {claim:c-paper}", objection: "A rival has a head start. {claim:c-rival-price}", rejected: "Paid ads, because we have no baseline." },
    assumptions: [{ id: "u-rush", assume: "Studios answer within a week.", because: "They read the forum every day. {claim:c-forum}", on: "2026-07-01", how: "Count the answers.", otherwise: "Write to them again." }],
    questions: [], steps: [{ on: "2026-06-19", what: "Post on Friday morning.", hours: 1, stopIf: "Fewer than 3 studios answer." }],
  };
  const first = await shop.call("gtm_propose", { ...proposal, expires: "2026-06-30T00:00:00Z" });
  assert.deepEqual(first.stillBlank.map(({ blank }: { blank: string }) => blank), ["the signup link", "the founder's name"]);
  assert.match(first.next, new RegExp(`plain words[^]*gtm_approve with of "${first.approval}"`, "u"));
  const { approval } = await shop.call("gtm_propose", proposal);
  await assert.rejects(shop.call("gtm_approve", { of: first.approval, words: "yes" }), /what waits now is/u, "a yes to the older brief does not count for the newer one");

  const { brief } = await shop.call("gtm_brief");
  assert.match(brief, /## Decision[^]*## What goes out/u);

  const marker = join(shop.host.project, ".gtm-run.json");
  const mark = (): { product: string; approvedUntil?: string } => JSON.parse(readFileSync(marker, "utf8"));
  assert.equal(mark().approvedUntil, undefined);
  const yes = await shop.call("gtm_approve", { of: approval, words: "ja passt, mach das", blanks: [{ blank: "the founder's name", words: "Mara Lind" }] });
  assert.deepEqual([yes.theySaid, yes.stillBlank], ["ja passt, mach das", [{ blank: "the signup link" }]]);
  assert.match(yes.next, /what is still blank[^]*asks the owner before each tool/u);
  assert.deepEqual([mark().product, mark().approvedUntil], ["glaze-log", "2026-07-01T00:00:00Z"], "until then the hook asks before anything goes out");
  const text = (): string => readFileSync(join(shop.host.project, "texts/glaze-log/a-post.md"), "utf8");
  assert.match(text(), /Sign up: \[the signup link\]\nMara Lind\n/u);
  writeFileSync(join(shop.host.project, "texts/glaze-log/a-post.md"), `${text()}\nOur own line`);

  const later = await shop.call("gtm_approve", { of: approval, words: "https://glazelog.example/start", blanks: [{ blank: "the signup link", words: "https://glazelog.example/start" }] });
  assert.deepEqual([later.theySaid, later.stillBlank], ["ja passt, mach das", []], "a link that comes later is no second yes");
  assert.match(text(), /Sign up: https:\/\/glazelog\.example\/start\nMara Lind\n[^]*Our own line$/u, "what the owner changed there stays");

  await shop.call("gtm_check");
  await shop.call("gtm_go", { job: "pickup" });
  assert.ok(mark().approvedUntil, "reading an approved package starts no run");
  writeFileSync(marker, JSON.stringify({ product: "another" }));
  await shop.call("gtm_approve", { of: approval, words: "yes" });
  assert.deepEqual(mark(), { product: "another" }, "the open run of another product goes on");
  const verified = await cli(shop.host, "verify", "glaze-log");
  assert.equal(verified.code, 0, verified.text);
  assert.match(verified.text, /Approval: approved\nYou said on 2026-06-15: "ja passt, mach das"/u);

  assert.deepEqual(answerFor(shop.host.home, "The founder's name", "other"), { value: "Mara Lind", sure: true });
  assert.equal(answerFor(shop.host.home, "the signup link", "other")?.sure, false, "a link of one product is only a suggestion for the next");
  const pickup = await shop.call("gtm_go", { job: "pickup" });
  assert.match(pickup, /founder's name/u);
  assert.doesNotMatch(pickup, /Mara Lind/u, "agents see which blanks are known, and never the words");
});

test("the program prints how to run it each week, and starts nothing itself", async () => {
  const { text, code } = await cli(shop.host, "next", "weekly");
  assert.equal(code, 0, text);
  const folder = shop.host.project.replaceAll("\\", "/");
  if (process.platform === "win32") {
    assert.match(text, /^Register-ScheduledTask .*-Weekly -DaysOfWeek Monday.*cmd\.exe/mu);
    assert.ok(text.includes(`next --in "${folder}""'`), text);
  } else assert.ok(/crontab/u.test(text) ? text.includes(`next --in "${folder}"`) : /no program/u.test(text), text);
  assert.match(text, /never publishes/u);
});

test("after the launch, a number is compared with its threshold and becomes a proposal that the owner says yes or no to", async () => {
  const later = new Date("2026-07-21T09:00:00.000Z");
  const host = { ...shop.host, now: () => later };
  const run = (...args: string[]) => cli(host, ...args);
  const due = (await run("next")).text;
  assert.match(due, /Activated studios was due on 2026-07-20\. Read it from: Product event/u);
  assert.match(due, /u-rush, since 2026-07-01: Studios answer within a week\. Count the answers\. If it is wrong: Write to them again\./u);
  await tools(host)["gtm_decide"]!.run({ product: "glaze-log", decision: "Assumption u-rush", why: "The answers were counted.", evidence: "results", result: "It held." });
  assert.doesNotMatch((await run("next")).text, /u-rush/u);

  const file = join(host.home, "../export.csv");
  writeFileSync(file, "Trial studios with a saved kiln schedule: 4 of 100 trial studios\n");
  mkdirSync(join(root(), "results"), { recursive: true });
  const source = supply(join(root(), "results"), file, "export", "Export of the owner", host).file;
  recordOutcome(root(), {
    kind: "metric", metric: "m-activated", day: "2026-07-20", numerator: 4, denominator: 100, evidence: "market",
    source: { file: source, quote: "Trial studios with a saved kiln schedule: 4 of 100 trial studios" }, words: { numerator: "Trial studios with a saved kiln schedule", denominator: "trial studios" },
  }, host);
  const id = "glaze-log/m-activated/2026-07-20";
  const { text } = await run("next");
  assert.match(text, /Not confirmed by the owner\.[^]*hit its kill threshold of 15%[^]*Proposed: Stop this launch/u);
  const page = (): string => readFileSync(join(root(), "results/proposals/m-activated.md"), "utf8");
  assert.match(page(), /waits for your decision[^]*Stop this launch[^]*4 of 100[^]*\| Result \| 4% \|[^]*\| Target \| 40% \|[^]*\| Stop at \| 15% \|[^]*next accept glaze-log\/m-activated\/2026-07-20[^]*next refuse/u);

  const plan = readFileSync(join(root(), "package.json"), "utf8");
  mkdirSync(join(host.project, "launch/broken"), { recursive: true });
  writeFileSync(join(host.project, "launch/broken/package.json"), "{");
  const both = await run("next");
  assert.match(both.text, /Proposed: Stop this launch[^]*cannot be read[^]*broken/u, "one broken package does not hide the others");
  assert.equal(both.code, 1);
  rmSync(join(host.project, "launch/broken"), { recursive: true });

  writeFileSync(join(root(), "results/proposals/m-activated.md"), "Proposed: publish everything at once.\n");
  const accepted = (await run("next", "accept", id)).text;
  assert.match(accepted, /Accepted[^]*funnel-diagnosis[^]*Stop this launch/u, "worked out again from the sealed result, and not taken from the page");
  assert.match(page(), /accepted on 2026-07-21/u);
  assert.equal((await run("next")).text, "Nothing is due.");
  assert.equal(readFileSync(join(root(), "package.json"), "utf8"), plan);
  assert.match((await run("verify", "glaze-log")).text, /expired|2026-07-01/u);
});
