import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { metricsDigest, packageDigest } from "../../src/store.ts";
import type { Approval, Assumption, HypothesizedClaim, Question, RecheckRecord, Step } from "../../src/types.ts";
import { checkApproval, validate, type Report } from "../../src/validate.ts";
import { goodDraft, NOW, TEST_SEALER, type Draft } from "../support/package.ts";
import { CONTEXT, post, reviewAgain, rulesIn, validated } from "../support/validate.ts";

const launch = ({ pkg }: ReturnType<typeof validated>, change: Partial<Approval> = {}): Approval => ({
  kind: "launch", product: "glaze-log", packageDigest: packageDigest(pkg.root), spendCapUsd: 0, expires: "2026-07-15T00:00:00.000Z",
  actions: [{ id: "x-post", type: "publish", channel: "studio-forum", what: "Post on Friday", undo: "Delete it", asset: "a-post", on: "2026-06-19" }],
  prepared: NOW.toISOString(), log: pkg.decisions.at(-1)!.chain, brief: "0".repeat(64),
  why: { reason: "Studios lose cards. {claim:c-paper}", objection: "A rival is known already.", rejected: "Paid ads." },
  questions: [], steps: [{ on: "2026-06-20", what: "Ask the pilot studios first.", hours: 2 }], ...change,
});
/** What speaks against an approval on `today`. It was prepared at NOW unless `change` says otherwise. */
const check = (made: ReturnType<typeof validated>, change: Partial<Approval> = {}, today = NOW) => {
  const approval = launch(made, change);
  const ctx = { ...CONTEXT, now: today };
  return checkApproval(made.pkg, approval, validate(made.pkg, ctx, approval), ctx);
};
const weak = (made: ReturnType<typeof validated>, change: Partial<Approval> = {}) => validate(made.pkg, CONTEXT, launch(made, change)).weak.map(({ id }) => id);
const guess = (draft: Draft): HypothesizedClaim => draft.claims.find((c) => c.id === "c-size") as HypothesizedClaim;
const good = validated();
const testing = { kind: "test", settles: "c-size" } as const;
const ad = { id: "x-ad", type: "spend", channel: "studio-forum", what: "Pin the post", undo: "Unpin it", asset: "a-post" } as const;

test("a launch and a test of the good package can be approved", () => {
  assert.deepEqual(check(good), []);
  assert.deepEqual(check(good, { ...testing, actions: [ad], spendCapUsd: 50 }), []);
});

const mismatches: [string, Partial<Approval>, RegExp][] = [
  ["another product", { product: "kiln-log" }, /kiln-log/u],
  ["another version of the package", { packageDigest: "0".repeat(64) }, /changed/u],
  ["an approval that has expired", { expires: "2026-06-15T12:00:00.000Z" }, /expired/u],
  ["an approval that lasts more than 90 days", { expires: "2026-09-13T12:00:00.001Z" }, /90 days/u],
  ["an expiry that is not a real time", { expires: "2026-13-45T99:00:00.000Z" }, /not a real/u],
  ["money to spend without a spend action", { spendCapUsd: 50 }, /spend/u],
  ["a spend action without money", { actions: [ad] }, /cap/u],
  ["an action with an asset that does not exist", { actions: [{ ...ad, type: "publish", asset: "a-gone" }] }, /a-gone/u],
  ["an action on another channel than its asset", { actions: [{ ...ad, type: "publish", channel: "kiln-weekly" }] }, /kiln-weekly/u],
  ["a publish action that names no asset", { actions: [{ id: "x-post", type: "publish", channel: "studio-forum", what: "Post something", undo: "Delete it" }] }, /asset/u],
  ["an action on a channel without rules", { actions: [{ ...ad, asset: undefined, channel: "anything" } as never], spendCapUsd: 50 }, /no rules.*anything/u],
  ["words of an action that a channel forbids", { actions: [{ ...ad, what: "Pin it and add: guaranteed results" }], spendCapUsd: 50 }, /x-ad.*guaranteed results/u],
  ...["Post with the title: 97% of studios double their income", "Post it and say that it is 3x faster", "Post it at $5", "Post it at $19 per year"].map((what): [string, Partial<Approval>, RegExp] =>
    [`a made-up number in an action: ${what}`, { actions: [{ ...ad, type: "publish", what }] }, /x-ad.*(?:97%|3x|\$5|\$19 per year)/u]),
  ["an action that spends more than the cap", { actions: [{ ...ad, what: "Buy the pin for $500" }], spendCapUsd: 50 }, /x-ad.*\$500/u],
  ["a preparation in the future", { prepared: "2026-06-15T12:00:00.001Z" }, /not a time in the past/u],
  ["a preparation that is not a real time", { prepared: "2026-13-45T99:00:00.000Z" }, /not a time in the past/u],
  ["rows of the decision log that are gone", { log: "a".repeat(64) }, /lost rows/u],
  ["a test that names no guess", { kind: "test" }, /guess/u],
  ["a test of something that is no guess", { kind: "test", settles: "c-price" }, /c-price/u],
];
for (const [name, change, message] of mismatches) {
  test(`approval refused: ${name}`, () => {
    const problems = check(good, change);
    assert.deepEqual(rulesIn(problems), ["approval-match"], JSON.stringify(problems));
    assert.match(problems.map((p) => p.message).join("\n"), message);
  });
}

test("an action may name days, times and counts, and money that the text, the reasons or the cap has", () => {
  for (const what of [
    "Post on Friday, June 19 at 7:30 PM, answer for 48 hours, and post at most 3 times in 2 weeks", "Post it with the price of $19 per month in the title",
    "Post it, and answer that it is $10 cheaper",
  ]) assert.deepEqual(check(good, { actions: [{ ...ad, type: "publish", what }], why: { ...launch(good).why, objection: "It is $10 cheaper. {claim:c-cheaper}" } }), [], what);
  for (const what of ["Buy the pin for $50", "Buy pins for $10 a day until $50 is gone"]) assert.deepEqual(check(good, { ...testing, actions: [{ ...ad, what }], spendCapUsd: 50 }), [], what);
});

test("a question to the owner has a day in the time of the approval, and a reason that is proven", () => {
  const lastDay = launch(good).actions.map((action) => ({ ...action, on: "2026-07-15" }));
  const asked = (change: Partial<Question>): string => check(good, { actions: lastDay, questions: [{ ask: "Does the forum allow it?", by: "2026-06-18", tried: "The forum has no page of rules.", why: "The post would be removed.", otherwise: "Do not post.", changes: ["x-post"], ...change }] }).map((p) => p.message).join();
  assert.equal(asked({}), "");
  assert.equal(asked({ by: "2026-06-15", ask: "Do fewer than 3 studios answer?", otherwise: "Write to 5 more." }), "", "a limit that the plan sets is no claim");
  assert.equal(asked({ by: "2026-07-15" }), "", "the last day of the approval");
  assert.match(asked({ by: "2026-06-14" }), /"Does the forum allow it\?" is to be answered by 2026-06-14/u);
  assert.match(asked({ by: "2026-07-16" }), /answered by 2026-07-16/u);
  assert.match(asked({ why: "The 2,000 studios would leave." }), /reason for question 1 in the brief has the number "2,000"/u);
  assert.match(asked({ ask: "Can the shop keep the price that 4,000 studios pay?" }), /question 1 in the brief has the number "4,000"/u);
  assert.match(asked({ ask: "Will 61% of them stay?" }), /question 1 in the brief has the number "61%"/u);
  assert.match(asked({ tried: "We read 40 pages of the forum." }), /what was tried for question 1 in the brief has the number "40"/u);
  assert.match(asked({ otherwise: "Post anyway, because they paid $5 before." }), /way out of question 1 in the brief has the number "\$5"/u);
  assert.equal(asked({ ask: "Can the shop keep $19 per month? {claim:c-price}" }), "");
});

test("a question stays only when its answer changes an action, and comes before that action", () => {
  const [post] = launch(good).actions as [Approval["actions"][number]];
  const question: Question = { ask: "How many people bought last month?", by: "2026-06-18", tried: "The numbers need a login.", why: "Nobody could judge the result.", otherwise: "Compare by days.", changes: ["x-post"] };
  const said = (change: Partial<Question>, on: string | undefined = "2026-06-19"): string => {
    const { on: _, ...undated } = post;
    return check(good, { actions: [on === undefined ? undated : { ...post, on }], questions: [{ ...question, ...change }] }).map((p) => p.message).join();
  };
  assert.equal(said({}), "");
  assert.equal(said({ by: "2026-06-19" }), "", "the morning of the launch is still before it");
  assert.match(said({ changes: [] }), /"How many people bought last month\?" changes no action[^]*assumption/u);
  const { changes: _, ...older } = question;
  assert.match(check(good, { questions: [older] }).map((p) => p.message).join(), /changes no action/u);
  assert.match(said({ changes: ["x-gone"] }), /"x-gone", which is no action/u);
  assert.match(said({ by: "2026-06-20" }), /by 2026-06-20[^]*"x-post" is on 2026-06-19/u);
  assert.match(check(good, { actions: [(({ on: _, ...undated }) => undated)(post)], questions: [question] }).map((p) => p.message).join(), /"x-post" has no day/u);
});

test("an action has a real day in the time of the approval", () => {
  const said = (on: string): string => check(good, { actions: [{ ...launch(good).actions[0]!, on }] }).map((p) => p.message).join();
  assert.equal(said("2026-06-15"), "");
  assert.match(said("2026-06-14"), /"x-post" is on 2026-06-14/u);
  assert.match(said("2026-07-16"), /"x-post" is on 2026-07-16/u);
  assert.match(said("2026-06-31"), /not a real day/u);
});

test("an assumption has a day on which it is checked, and invents nothing", () => {
  const assumed = (change: Partial<Assumption>): string =>
    check(good, { assumptions: [{ id: "u-repeat", assume: "Fewer than 3 studios buy in the first week.", because: "Nobody has sold it yet.", on: "2026-07-20", how: "Read the billing page.", otherwise: "Decide a week earlier.", ...change }] }).map((p) => p.message).join();
  assert.equal(assumed({}), "", "the check may come after the approval has ended");
  assert.match(assumed({ on: "2026-06-14" }), /"u-repeat" is to be checked on 2026-06-14/u);
  assert.match(assumed({ on: "2026-02-30" }), /not a real day/u);
  assert.match(assumed({ assume: "2,000 studios will buy." }), /assumption "u-repeat" in the brief has the number "2,000"/u);
  assert.match(assumed({ because: "61% of studios say so." }), /reason for assumption "u-repeat" in the brief has the number "61%"/u);
});

test("what the owner reads has words, no blanks and real days", () => {
  const said = (change: Partial<Approval>): string => check(good, change).map((p) => p.message).join();
  const question = { ask: "Does the forum allow it?", by: "2026-06-18", tried: "The forum has no page of rules.", why: "The post would be removed.", otherwise: "Do not post.", changes: ["x-post"] };
  assert.match(said({ questions: [{ ...question, why: "Because {fill:2,000 studios will leave us the link}." }] }), /reason for question 1 in the brief has a blank/u);
  assert.match(said({ steps: [{ on: "2026-06-20", what: "Tell everyone {fill:the 99% link}.", hours: 2 }] }), /step of 2026-06-20 in the brief has a blank/u);
  assert.match(said({ questions: [{ ...question, ask: "{claim:c-paper}" }] }), /question 1 in the brief says nothing/u);
  assert.match(said({ questions: [{ ...question, by: "2026-06-31" }] }), /names 2026-06-31, which is not a real day/u);
  assert.match(said({ steps: [{ on: "2026-06-31", what: "Post it.", hours: 2 }] }), /names 2026-06-31, which is not a real day/u);
});

test("the reasons for the levels of a metric are proven too, and explaining them better leaves the texts as they are", () => {
  const explained = (why: string): string => {
    const { pkg, report } = validated((draft) => void (draft.metrics.metrics[0]!.why = why));
    assert.deepEqual(report.problems, []);
    return check({ pkg, report }).map((p) => p.message).join();
  };
  assert.equal(explained("At 15% nobody pays for the support. A studio costs $2.40 per month to serve. {claim:c-cost}"), "", "the levels themselves and what a claim shows");
  assert.match(explained('61% of 4,000 studios paid at this level, and "everyone loves it", says Ana Ruiz.'), /reason for the levels of "m-activated" in the brief has the number "61%"/u);
  assert.match(explained("Most of them stay. {claim:c-gone}"), /levels of "m-activated" in the brief cites "c-gone", which does not exist/u);
  assert.equal(metricsDigest(goodDraft().metrics), metricsDigest({ metrics: goodDraft().metrics.metrics.map((metric) => ({ ...metric, why: "Another reason." })) }));
});

test("an expiry exactly 90 days away is allowed", () => {
  assert.deepEqual(check(good, { expires: "2026-09-13T12:00:00.000Z" }), []);
});

test("once approved, a launch stays valid to its end, although the recheck of its pages grows old", () => {
  assert.deepEqual(check(good, {}, new Date("2026-07-14T23:00:00Z")), []);
  assert.match(JSON.stringify(check(good, {}, new Date("2026-07-15T00:00:01Z"))), /expired/u);
});

test("an approval cannot outlast the claims in the copy or the rules of its channel", () => {
  const short = validated((d) => void (d.claims.find((c) => c.id === "c-price")!.expires = "2026-07-14"));
  assert.match(check(short).map((p) => p.message).join(), /c-price.*until 2026-07-14/u);
  assert.deepEqual(check(short, { expires: "2026-07-14T20:00:00.000Z" }), []);
  const closing = { ...CONTEXT, channels: new Map([["studio-forum", { ...CONTEXT.channels.get("studio-forum")!, expires: "2026-07-01" }]]) };
  const approval = launch(good);
  assert.match(checkApproval(good.pkg, approval, validate(good.pkg, closing, approval), closing).map((p) => p.message).join(), /rules.*until 2026-07-01/u);
});

test("the brief warns of an action with no checked text, and of a cap above the budget", () => {
  assert.deepEqual(weak(good), good.report.weak.map((w) => w.id));
  const { asset: _, ...untold } = ad;
  const extra = weak(good, { actions: [untold], spendCapUsd: 100_000 }).filter((id) => !weak(good).includes(id));
  assert.deepEqual(extra, ["draft:a-post", "no-text:x-ad", "cap-over-budget"]);
  const unread = validate(good.pkg, CONTEXT, launch(good, { actions: [untold] })).weak.find(({ id }) => id === "no-text:x-ad")!;
  assert.match(unread.message, /The action "Pin the post" on studio-forum names no text/u, "the owner can tell which action");
});

test("the reasons given to the owner must be sound for a test too", () => {
  const why = { reason: "The rival costs more. {claim:c-spare}", objection: "None.", rejected: "None." };
  const test = { ...testing, actions: [ad], spendCapUsd: 50 };
  const old = validated((d) => void d.claims.push({ ...d.claims.find((c) => c.id === "c-rival-price")!, id: "c-spare", expires: "2026-06-14" }));
  assert.ok(!check(old, test).some((p) => p.where === "claim:c-spare"), "a test does not need a claim that it never uses");
  assert.ok(check(old, { ...test, why }).some((p) => p.rule === "claim-expired" && p.where === "claim:c-spare"));
});

test("the plan by day is as true as the reasons, but a stop rule sets its own numbers", () => {
  const said = (step: Partial<Step>): string[] => check(good, { steps: [{ on: "2026-06-20", what: "Ask the pilot studios.", hours: 2, ...step }] }).map((p) => p.message);
  assert.deepEqual(said({}), []);
  assert.match(said({ what: "Write to the 2,000 studios on the list." }).join(), /The step of 2026-06-20 in the brief has the number "2,000"/u);
  assert.match(said({ what: "Studios lose cards. {claim:c-none}" }).join(), /cites "c-none", which does not exist/u);
  assert.deepEqual(said({ stopIf: "Fewer than 7 of 30 answer by day 14." }), []);
  assert.match(said({ stopIf: "Nobody says \"I would pay for this today\"." }).join(), /The stop of 2026-06-20 in the brief has the quotation/u);
  assert.match(said({ on: "2026-06-14" }).join(), /a step on 2026-06-14, which was over/u);
  assert.deepEqual(said({ on: "2026-06-15" }), [], "the day of the approval itself is not over");
});

test("a file that no record names stops a launch and a test", () => {
  const made = validated(undefined, CONTEXT, (root) => {
    writeFileSync(join(root, "assets/extra.md"), "97% of studios get rich, guaranteed");
    writeFileSync(join(root, "Thumbs.db"), "");
  });
  assert.deepEqual(blocks(made.report), { launch: ["unlisted-file"], test: ["unlisted-file"] });
  assert.deepEqual(made.report.problems.map((p) => p.where), ["assets/extra.md"]);
});

test("a review by the author's own model family counts, but the brief says so", () => {
  const made = validated((d) => void (d.finish = (r) => void (r.reviews = r.reviews.map(({ seal: _, ...review }) =>
    TEST_SEALER.seal(review.lens === "cfo" ? { ...review, reviewer: { ...review.reviewer, family: "Claude" } } : review)))));
  assert.deepEqual(made.report.problems, []);
  assert.ok(made.report.weak.some((w) => w.id === "same-family:cfo:asset:a-post"));

  const blocked = validated((d) => void (d.finish = (r) => void (r.reviews = r.reviews.map(({ seal: _, ...review }) =>
    TEST_SEALER.seal(review.lens === "cfo" ? { ...review, reviewer: { ...review.reviewer, family: "claude" }, verdict: "blocked" as const, findings: [{ id: "f-1", severity: "major" as const, text: "The margin is a wish.", proof: "c-price" }] } : review)))));
  assert.deepEqual(rulesIn(blocked.report.problems), ["independent-review"]);
  assert.deepEqual(blocked.report.weak.map((w) => w.id), good.report.weak.map((w) => w.id), "a review that blocks has nothing to accept");
});

// --- What stops a launch, and what stops a test --------------------------------

const blocks = (report: Report): { launch: string[]; test: string[] } => ({ launch: rulesIn(report.blocks.launch), test: rulesIn(report.blocks.test) });
const recheck = (draft: Draft): RecheckRecord => draft.sources[2] as RecheckRecord;

const RECHECKS: [string, string, (draft: Draft) => void][] = [
  ["there is none", "source:sources/rival.html", (d) => void d.sources.pop()],
  ["it is more than 7 days old", "source:sources/rival.html", (d) => void (recheck(d).at = "2026-06-08T11:59:59.000Z")],
  ["it did not find the quote", "claim:c-rival-price", (d) => void recheck(d).quotesFound.shift()],
  ["a newer one lost the quote", "claim:c-rival-price", (d) => void d.sources.push({ ...recheck(d), at: "2026-06-15T09:00:00.000Z", quotesFound: [], quotesMissing: ["PotLedger costs $29 per month"] })],
];
for (const [name, where, change] of RECHECKS) {
  test(`a launch, but not a test, needs a fresh recheck of the pages behind the copy: ${name}`, () => {
    const { report } = validated(change);
    assert.deepEqual(report.problems, []);
    assert.deepEqual(blocks(report), { launch: ["source-recheck"], test: [] });
    assert.deepEqual(report.blocks.launch.map((p) => p.where), [where]);
  });
}

test("a recheck that was typed in by hand does not count as one", () => {
  const { report } = validated((d) => void (d.finish = (r) => void (r.sources[2]!.seal = "00")));
  assert.ok(rulesIn(report.blocks.launch).includes("source-recheck"));
});

test("a page behind a conclusion in the copy needs a recheck too, and counts once", () => {
  const { report } = validated((d) => {
    post(d, "It is cheaper than PotLedger. {claim:c-cheaper} {claim:c-rival-again}");
    d.claims.push({ ...d.claims.find(({ id }) => id === "c-rival-price")!, id: "c-rival-again" });
    d.sources.pop();
  });
  assert.deepEqual(report.blocks.launch.map((p) => [p.rule, p.where]), [["source-recheck", "source:sources/rival.html"]]);
});

test("an answer that must be supported blocks while it is unknown or a guess, also through a basis", () => {
  const unknown = validated((d) => void (d.fields.retention.activation = "unknown")).report;
  assert.deepEqual(unknown.blocks.launch.map((p) => [p.rule, p.where]), [["launch-ready", "layer:retention.activation"]]);
  assert.deepEqual(unknown.blocks.test, []);
  const warmOnly = validated((d) => void (d.fields.channels.newBuyers = "unknown")).report;
  assert.deepEqual(warmOnly.blocks.launch.map((p) => [p.rule, p.where]), [["launch-ready", "layer:channels.newBuyers"]], "people who know the product already are not enough");
  assert.deepEqual(warmOnly.blocks.test, []);

  const nested = validated((d) => {
    d.claims.push({ ...guess(d), id: "c-outer", basis: ["c-paper"] });
    d.fields.channels.allowed = { value: "Yes.", claims: ["c-forum", "c-outer"] };
  }).report;
  assert.deepEqual(nested.problems, []);
  assert.deepEqual(blocks(nested), { launch: ["launch-ready"], test: ["launch-ready"] });

  const concluded = validated((d) => {
    d.claims.push({ id: "c-top", class: "inferred", text: "Studios will come.", date: "2026-06-01", expires: "2026-12-31", basis: ["c-size"], reasoning: "Many exist." });
    d.fields.retention.activation = { value: "They come.", claims: ["c-top"] };
  }).report;
  assert.deepEqual(rulesIn(concluded.blocks.launch), ["claim-strength", "launch-ready", "layer-order"]);
});

test("a problem in the plan blocks a launch but not a test", () => {
  const { report } = validated((d) => {
    d.bets.bets[0]!.inputs.reuse = { low: 1, likely: 2, high: 9, claims: ["c-price"] };
    delete d.fields.learning.changeOurMind;
  });
  assert.deepEqual(blocks(report), { launch: ["layer-claims", "score-ranges"], test: [] });
});

test("untrue copy, a closed channel and a forged record block a test as well", () => {
  const cases: [string, (draft: Draft) => void][] = [
    ["asset-claims", (d) => post(d, "It costs $5.")],
    ["claim-expired", (d) => void (d.claims.find((c) => c.id === "c-ana")!.expires = "2026-06-01")],
    ["claim-expired", (d) => {
      const paper = d.claims.find((c) => c.id === "c-paper")!;
      d.claims.push({ ...paper, id: "c-copy-only", expires: "2026-06-01" });
      post(d, "Kilns are ready. {claim:c-copy-only}");
    }],
    ["channel-rules", (d) => void (d.assets[0]!.channel = "kiln-weekly")],
    ["launch-ready", (d) => void (d.fields.sales.proof = "unknown")],
    ["independent-review", (d) => void (d.finish = (r) => void (r.reviews = r.reviews.filter((x) => x.lens !== "claims")))],
    ["independent-review", (d) => void (d.finish = (r) => void (r.reviews = r.reviews.filter((x) => x.target !== "layer:channels")))],
    ["record-seal", (d) => void (d.finish = (r) => void (r.reviews.find((x) => x.target === "layer:learning")!.seal = "00"))],
  ];
  for (const [rule, change] of cases) assert.ok(blocks(validated(change).report).test.includes(rule), rule);

  const log = validated(undefined, CONTEXT, (root) => {
    const file = join(root, "decisions.tsv");
    writeFileSync(file, readFileSync(file, "utf8").replace("lead", "owner"));
  }).report;
  assert.deepEqual(blocks(log), { launch: ["ledger-chain"], test: ["ledger-chain"] });
});

test("copy may not state a guess as a fact, not even the guess that the test is meant to settle", () => {
  const made = validated((d) => {
    d.claims.push({ ...guess(d), id: "c-hours", text: "Studios save three hours a week." });
    post(d, "Save three hours a week. {claim:c-hours}");
  });
  assert.deepEqual(rulesIn(check(made)), ["asset-claims"]);
  assert.deepEqual(rulesIn(check(made, { kind: "test", settles: "c-hours" })), ["asset-claims"]);
});

test("the plan of a test may rest on the guess it settles, and on no other", () => {
  const made = validated((d) => {
    d.claims.push({ ...guess(d), id: "c-allowed", text: "The forum will allow it." }, { ...guess(d), id: "c-calm", text: "Studios feel calm." });
    d.fields.channels.allowed = { value: "Probably.", claims: ["c-allowed"] };
  });
  assert.deepEqual(check(made, { kind: "test", settles: "c-allowed" }), []);
  assert.deepEqual(rulesIn(check(made, { kind: "test", settles: "c-calm" })), ["launch-ready"]);
});

test("the case for signing may name a guess, but its numbers need claims like the copy", () => {
  const why = launch(good).why;
  assert.deepEqual(check(good, { why: { ...why, reason: "Between 3,000 and 9,000 studios would consider it. {claim:c-size}" } }), []);
  for (const reason of ["It will bring 400 studios.", "It costs $5 less. {claim:c-price}", "Everyone wants it. {claim:c-gone}"]) {
    assert.deepEqual(rulesIn(check(good, { why: { ...why, reason } })), ["approval-match"], reason);
  }
});

test("the case for signing may name the thresholds, the budget and the cap of this package, and compare in plain words", () => {
  const why = launch(good).why;
  const { target, kill, windowDays } = good.pkg.metrics!.metrics[0]!;
  const budget = good.pkg.bets!.budgetUsd;
  for (const reason of [
    `Stop below ${kill} and carry on from ${target} after ${windowDays} days.`, `The budget is $${budget}.`,
    "It is cheaper and faster to try the forum first.", "The first week decides most of it.",
  ]) assert.deepEqual(check(good, { why: { ...why, reason } }), [], reason);
  assert.deepEqual(check(good, { ...testing, actions: [ad], spendCapUsd: 50, why: { ...why, objection: "The $50 may be lost." } }), []);
  for (const reason of [`It will bring $${budget + 1}.`, "Thousands of studios want it.", "Customers love it.", '"It saved our glaze shelf," says Dana Ruiz.', "Glaze Log has 97% of the market."]) {
    assert.deepEqual(rulesIn(check(good, { why: { ...why, reason } })), ["approval-match"], reason);
  }
});

test("an approval cannot outlast the claims in the reasons", () => {
  const made = validated((d) => void d.claims.push({ ...d.claims.find((c) => c.id === "c-rival-price")!, id: "c-spare", expires: "2026-07-01" }));
  const why = { ...launch(made).why, objection: "The rival may answer. {claim:c-spare}" };
  assert.deepEqual(check(made), []);
  assert.match(check(made, { why }).map((p) => p.message).join(), /c-spare.*until 2026-07-01/u);
  assert.deepEqual(check(made, { why, expires: "2026-07-01T20:00:00.000Z" }), []);
});

test("a guess that was already decided or is overdue cannot be the reason for a test", () => {
  for (const change of [
    (d: Draft) => void (guess(d).test!.decideBy = "2026-06-14"),
    (d: Draft) => void (guess(d).test!.result = { outcome: "killed", on: "2026-06-10", evidence: "c-pilot" }),
    (d: Draft) => void delete guess(d).test,
  ]) assert.ok(rulesIn(check(validated((d) => {
    d.fields.market.size = "unknown";
    change(d);
  }), testing)).includes("approval-match"));
});

test("a broken package cannot be approved, whatever the approval says", () => {
  const made = validated((d) => void (d.finish = (r) => {
    r.assets[0]!.inputs.monetization = "0".repeat(64);
    reviewAgain(d, r);
  }));
  assert.deepEqual(rulesIn(check(made)), ["asset-current"]);
  assert.deepEqual(rulesIn(check(made, testing)), ["asset-current"]);
});

test("a draft that no action uses stops nothing, and the owner reads that it is not approved", () => {
  const made = validated((d) => void d.assets.push({ id: "a-old", file: "old-post.md", channel: "studio-forum", text: "Studios finish 40% faster, guaranteed results.\n" }));
  assert.ok(rulesIn(made.report.problems).includes("asset-claims"), "the check of the whole package still names its faults");
  for (const kind of [{}, testing]) {
    assert.deepEqual(check(made, kind), []);
    assert.ok(weak(made, kind).includes("draft:a-old"));
  }
  const both = [...launch(good).actions, { id: "x-old", type: "publish", channel: "studio-forum", what: "Post on Monday", undo: "Delete it", asset: "a-old" } as const];
  assert.ok(rulesIn(check(made, { actions: both })).includes("asset-claims"));
  assert.ok(!weak(made, { actions: both }).includes("draft:a-old"));
});

test("a claim that nothing uses stops nothing, and one that the reasons use does", () => {
  const made = validated((d) => void d.claims.push({ ...guess(d), id: "c-late", text: "Teachers will ask for it.", test: { ...guess(d).test!, decideBy: "2026-06-01" } }));
  assert.deepEqual(made.report.problems.map(({ where }) => where), ["claim:c-late"]);
  assert.deepEqual(check(made), []);
  assert.deepEqual(rulesIn(check(made, { why: { ...launch(good).why, reason: "Teachers will ask for it. {claim:c-late}" } })), ["assumption-overdue"]);
});

test("a guess that failed its test is a finished record, until something rests on it", () => {
  const failed = (d: Draft): void => void d.claims.push({ ...guess(d), id: "c-hope", text: "Teachers will pay.", test: { ...guess(d).test!, result: { outcome: "killed", on: "2026-06-10", evidence: "c-pilot" } } });
  const kept = validated(failed);
  assert.deepEqual(kept.report.problems, []);
  assert.deepEqual(check(kept), []);
  for (const [where, use] of [
    ["bet:b-forum", (d: Draft) => void ((d.bets.bets[0]!.inputs.reuse as { claims: string[] }).claims = ["c-hope"])],
    ["claim:c-size", (d: Draft) => void (guess(d).basis = ["c-hope"])],
  ] as const) {
    const problems = check(validated((d) => { failed(d); use(d); }));
    assert.ok(problems.some((p) => p.rule === "assumption-failed" && (p.where === where || where === "claim:c-size" && p.where === "layer:market.size")), `${where}: ${JSON.stringify(problems)}`);
  }
});
