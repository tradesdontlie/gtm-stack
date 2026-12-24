import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { sha256 } from "../src/canonical.ts";
import { LAYER_IDS, type LayerId } from "../src/layers.ts";
import type { Claim, HypothesizedClaim, InferredClaim, MeasuredClaim, Range, SourceRecord } from "../src/types.ts";
import { TEST_SEALER, type Draft, type Records } from "./support/package.ts";
import { CONTEXT, FORUM, post, reviewAgain, rulesIn, validated } from "./support/validate.ts";

const ZERO = "0".repeat(64);
const measured = (draft: Draft, id: string): MeasuredClaim => draft.claims.find((c) => c.id === id) as MeasuredClaim;
const guess = (draft: Draft): HypothesizedClaim => draft.claims.find((c) => c.id === "c-size") as HypothesizedClaim;
const cheaper = (draft: Draft): InferredClaim => draft.claims.find((c) => c.id === "c-cheaper") as InferredClaim;
const inferred = (id: string, basis: string[]): Claim => ({ id, class: "inferred", text: "Paper cards get lost.", date: "2026-06-01", expires: "2026-12-31", basis, reasoning: "It follows." });
const untested = (id: string): Claim => ({ id, class: "hypothesized", text: "Studios want this.", date: "2026-06-01", expires: "2026-12-31" });
const rangeOf = (draft: Draft, input: keyof Draft["bets"]["bets"][0]["inputs"]): Range => draft.bets.bets[0]!.inputs[input] as Range;
const gateReview = (records: Records, layer: LayerId): Records["reviews"][0] => records.reviews.find((r) => r.target === `layer:${layer}`)!;
/** Replaces a review with a changed copy that carries a valid seal. */
const changeReview = (records: Records, layer: LayerId, change: Partial<Records["reviews"][0]>): void => {
  const at = records.reviews.indexOf(gateReview(records, layer));
  const { seal: _, ...review } = { ...records.reviews[at]!, ...change };
  records.reviews[at] = TEST_SEALER.seal(review);
};
const MAJOR = { id: "f-1", severity: "major" as const, text: "No signal was read.", proof: "c-activation" };
const BLOCKED = { verdict: "blocked" as const, findings: [MAJOR] };
const answered = (records: Records, finding: string): Records["answers"][0] =>
  TEST_SEALER.seal({ kind: "answer", review: gateReview(records, "learning").id, finding, reason: "The event is on file.", evidence: "c-activation", at: "2026-06-11T09:00:00.000Z" });
const setPage = (draft: Draft, from: string, to: string): void => {
  const page = draft.files["sources/rival.html"]!.replace(from, to);
  draft.files["sources/rival.html"] = page;
  (draft.sources[0] as SourceRecord).sha256 = sha256(page);
};

test("the good package breaks no rule, opens every gate and names its weak points", () => {
  const { report } = validated();
  assert.deepEqual(report.problems, []);
  assert.deepEqual(report.blocks, { launch: [], test: [] });
  assert.deepEqual(
    Object.entries(report.gates).map(([layer, gate]) => [layer, gate.result, gate.problems]),
    LAYER_IDS.map((layer) => [layer, layer === "market" ? "pass-with-assumptions" : "pass", []]),
  );
  const facts = sha256(readFileSync(join(validated().pkg.root, "sources/facts.csv")));
  assert.deepEqual(report.weak.map((w) => w.id).sort(), ["guess:c-size", `supplied:sources/facts.csv@${facts.slice(0, 12)}`, "testimonial:c-ana", "zero-cost:b-forum"]);
});

// Each row breaks one thing. A fault under one layer also closes the layers built on it, which is `layer-order`.
type Row = [name: string, rules: string[], where: string, change: (draft: Draft) => void];
const ROWS: Row[] = [
  // claim-source
  ["a basis names a claim that does not exist", ["claim-source", "layer-order"], "claim:c-cheaper", (d) => cheaper(d).basis.push("c-gone")],
  ["a layer cites a claim that does not exist", ["claim-source", "layer-order"], "layer:market.size", (d) => void (d.fields.market.size = { value: "Many.", claims: ["c-gone"] })],
  ["claims rest on each other in a circle", ["claim-source"], "claim:c-x", (d) => d.claims.push(inferred("c-x", ["c-y"]), inferred("c-y", ["c-z"]), inferred("c-z", ["c-x"]))],
  ["a claim has a day that does not exist", ["claim-source", "layer-order"], "claim:c-size", (d) => void (guess(d).date = "2026-02-30")],
  ["a decision day does not exist", ["claim-source", "layer-order"], "claim:c-size", (d) => void (guess(d).test!.decideBy = "2026-09-31")],
  ["a claim is dated tomorrow", ["claim-source", "layer-order"], "claim:c-size", (d) => void (guess(d).date = "2026-06-16")],
  // source-origin
  ["a quoted file was never captured or supplied", ["source-origin", "unlisted-file"], "claim:c-hand", (d) => {
    d.files["sources/hand.txt"] = "Every studio wants this.";
    d.claims.push({ ...measured(d, "c-paper"), id: "c-hand", text: "Studios want this.", source: { file: "sources/hand.txt", quote: "Every studio wants this" } });
  }],
  ["a captured page was edited afterwards", ["layer-order", "source-origin"], "claim:c-rival-price", (d) => void (d.files["sources/rival.html"] += "<p>New.</p>")],
  ["a captured page is gone", ["layer-order", "source-origin"], "claim:c-paper", (d) => void delete d.files["sources/rival.html"]],
  ["the captured page was an error page", ["layer-order", "source-origin"], "claim:c-paper", (d) => void ((d.sources[0] as { status: number }).status = 404)],
  ["the file matches an older capture but not the newest, which is listed first", ["layer-order", "source-origin"], "claim:c-paper", (d) =>
    void d.sources.unshift({ ...(d.sources[0] as SourceRecord), at: "2026-06-12T09:00:00.000Z", sha256: ZERO })],
  // record-seal
  ["a source record was typed in by hand", ["layer-order", "record-seal"], "source:sources/rival.html", (d) => void (d.finish = (r) => void (r.sources[0]!.seal = ZERO))],
  ["a recheck record was typed in by hand", ["layer-order", "record-seal"], "source:sources/rival.html", (d) => void (d.finish = (r) => void (r.sources[2]!.seal = "made up"))],
  ["a sealed review was changed from blocked to clear", ["layer-order", "record-seal"], "review:r-gate-layer-icp", (d) => void (d.finish = (r) => {
    changeReview(r, "icp", { verdict: "blocked" });
    gateReview(r, "icp").verdict = "clear";
  })],
  // quote-in-source
  ["a quote is not on the page", ["layer-order", "quote-in-source"], "claim:c-paper", (d) => void (measured(d, "c-paper").source.quote = "We track glazes in PotLedger")],
  ["a quote is only in the page's code", ["layer-order", "quote-in-source"], "claim:c-paper", (d) => {
    setPage(d, "<h1>", "<script>We hate paper cards</script><h1>");
    measured(d, "c-paper").source.quote = "We hate paper cards";
  }],
  ["a claim has a number that its quote does not", ["layer-order", "quote-in-source"], "claim:c-pilot", (d) => void (measured(d, "c-pilot").text = "12 of 15 studios ran the pilot.")],
  // claim-strength
  ["a conclusion rests on a guess", ["claim-strength", "layer-order"], "claim:c-cheaper", (d) => cheaper(d).basis.push("c-size")],
  ["a conclusion rests on a conclusion that rests on a guess", ["claim-strength", "layer-order"], "claim:c-middle", (d) => {
    d.claims.push(inferred("c-top", ["c-paper", "c-middle"]), inferred("c-middle", ["c-size"]));
    d.fields.learning.changeOurMind = { value: "Lost cards.", claims: ["c-top"] };
    d.fields.channels.order = { value: "Forum.", claims: ["c-top"] };
  }],
  // claim-expired
  ["a claim expired yesterday", ["claim-expired", "layer-order"], "claim:c-rival-price", (d) => void (measured(d, "c-rival-price").expires = "2026-06-14")],
  // untested-assumption
  ["a guess under a layer has no test", ["layer-order", "untested-assumption"], "claim:c-size", (d) => void delete guess(d).test],
  ["a guess under a bet has no test", ["untested-assumption"], "claim:c-hope", (d) => {
    d.claims.push(untested("c-hope"));
    rangeOf(d, "grossProfit").claims = ["c-hope"];
  }],
  ["a tested guess rests on an untested one", ["layer-order", "untested-assumption"], "claim:c-hope", (d) => {
    d.claims.push(untested("c-hope"));
    guess(d).basis = ["c-paper", "c-hope"];
  }],
  // assumption-overdue
  ["a guess is past its decision day", ["assumption-overdue", "layer-order"], "claim:c-size", (d) => void (guess(d).test!.decideBy = "2026-06-14")],
  // assumption-failed
  ["a layer rests on a guess that failed its test", ["assumption-failed", "layer-order"], "layer:market.size", (d) => void (guess(d).test!.result = { outcome: "killed", on: "2026-06-10", evidence: "c-pilot" })],
  ["a guess was decided without a measured claim that shows it", ["claim-source", "layer-order"], "claim:c-size", (d) => void (guess(d).test!.result = { outcome: "survived", on: "2026-06-10", evidence: "4,100 listings" })],
  // layer-claims
  ["a layer leaves out a question", ["layer-claims", "layer-order"], "layer:market.whyNow", (d) => void delete d.fields.market.whyNow],
  ["a layer answers a question nobody asked", ["layer-claims"], "layer:learning.vibes", (d) => void (d.fields.learning.vibes = "unknown")],
  ["a layer answers without a claim", ["layer-claims"], "layer:learning.changeOurMind", (d) => void (d.fields.learning.changeOurMind = { value: "A bad month.", claims: [] })],
  // layer-order
  ["an input layer is missing", ["layer-order"], "layer:icp", (d) => void (d.finish = (r) => void delete r.layers.market)],
  ["an input layer changed", ["layer-order"], "layer:icp", (d) => void (d.finish = (r) => {
    r.layers.market!.fields.size = "unknown";
    reviewAgain(d, r);
  })],
  ["a layer does not say which version of its input it used", ["layer-order"], "layer:retention", (d) => void (d.finish = (r) => {
    delete r.layers.retention!.inputs.icp;
    reviewAgain(d, r);
  })],
  // independent-review
  ["a layer was never reviewed", ["independent-review"], "layer:learning", (d) => void (d.finish = (r) => void (r.reviews = r.reviews.filter((x) => x.target !== "layer:learning")))],
  ["a layer changed after its review", ["independent-review"], "layer:learning", (d) => void (d.finish = (r) => void (r.layers.learning!.fields.signals = { value: "Other signals.", claims: ["c-activation"] }))],
  ["the reviewer blocked the layer", ["independent-review"], "layer:learning", (d) => void (d.finish = (r) => changeReview(r, "learning", BLOCKED))],
  ["a clear review still has a major finding", ["independent-review"], "layer:learning", (d) =>
    void (d.finish = (r) => changeReview(r, "learning", { findings: [MAJOR] }))],
  ["a review of the same work blocks, although another one, older or newer, is clear", ["independent-review"], "layer:learning", (d) => void (d.finish = (r) => {
    const { seal: _, ...review } = gateReview(r, "learning");
    r.reviews.unshift(TEST_SEALER.seal({ ...review, id: "r-twin", at: "2026-06-09T09:00:00.000Z", ...BLOCKED }));
    r.reviews.push(TEST_SEALER.seal({ ...review, id: "r-later", at: "2026-06-11T09:00:00.000Z" }));
  })],
  ["one review alone says something serious without proof", ["independent-review"], "layer:learning", (d) =>
    void (d.finish = (r) => changeReview(r, "learning", { ...BLOCKED, findings: [{ ...MAJOR, unproven: true }] }))],
  ["a blocker was answered", ["independent-review"], "layer:learning", (d) => void (d.finish = (r) => {
    changeReview(r, "learning", { ...BLOCKED, findings: [{ ...MAJOR, severity: "blocker" }] });
    r.answers.push(answered(r, "f-1"));
  })],
  ["three major findings of one layer were answered", ["independent-review"], "layer:learning", (d) => void (d.finish = (r) => {
    changeReview(r, "learning", { ...BLOCKED, findings: [1, 2, 3].map((n) => ({ ...MAJOR, id: `f-${n}` })) });
    r.answers.push(answered(r, "f-1"), answered(r, "f-2"), answered(r, "f-3"));
  })],
  ["an answer was typed in by hand", ["record-seal"], "review:r-gate-layer-learning", (d) => void (d.finish = (r) => {
    changeReview(r, "learning", BLOCKED);
    r.answers.push({ ...answered(r, "f-1"), reason: "Something kinder." });
  })],
  ["one of the four asset reviews is missing", ["independent-review"], "asset:a-post", (d) => void (d.finish = (r) => void (r.reviews = r.reviews.filter((x) => x.lens !== "cfo")))],
  ["a layer has a buyer review but no gate review", ["independent-review"], "layer:learning", (d) => void (d.finish = (r) => changeReview(r, "learning", { lens: "buyer" }))],
  // metric-complete
  ["no metric measures success", ["metric-complete"], "metrics.json", (d) => void (d.metrics.metrics[0]!.role = "guardrail")],
  ["an upward metric is killed above its target", ["metric-complete"], "metric:m-activated", (d) => void (d.metrics.metrics[0]!.kill = 0.5)],
  ["a downward metric is killed below its target", ["metric-complete"], "metric:m-refunds", (d) => void (d.metrics.metrics[1]!.kill = 0.01)],
  ["the kill level equals the target of an upward metric", ["metric-complete"], "metric:m-activated", (d) => void (d.metrics.metrics[0]!.kill = 0.4)],
  ["the kill level equals the target", ["metric-complete"], "metric:m-refunds", (d) => void (d.metrics.metrics[1]!.kill = 0.03)],
  ["the name of a metric holds all its rules", ["metric-complete"], "metric:m-activated", (d) => void (d.metrics.metrics[0]!.name = `Studios that saved a recipe. ${"If fewer than 25 sign up, count on until February. ".repeat(2)}`)],
  ["a share is written as a percentage", ["metric-complete"], "metric:m-activated", (d) => void Object.assign(d.metrics.metrics[0]!, { target: 40, kill: 15 })],
  ["a share does not say of what", ["metric-complete"], "metric:m-activated", (d) => void (d.metrics.metrics[0]!.denominator = "none")],
  ["a metric is decided on the day the package was made", ["metric-complete"], "metric:m-activated", (d) => void (d.metrics.metrics[0]!.decideOn = "2026-06-01")],
  ["a metric is decided on a day that does not exist", ["metric-complete"], "metric:m-activated", (d) => void (d.metrics.metrics[0]!.decideOn = "2026-06-31")],
  // metrics-first and asset-current
  ["an asset was made for older metrics", ["metrics-first"], "asset:a-post", (d) => void (d.finish = (r) => {
    r.assets[0]!.metricsDigest = ZERO;
    reviewAgain(d, r);
  })],
  ["an asset was written from an older positioning", ["asset-current"], "asset:a-post", (d) => void (d.finish = (r) => {
    r.assets[0]!.inputs.positioning = ZERO;
    reviewAgain(d, r);
  })],
  ["an asset was written from an older price", ["asset-current"], "asset:a-post", (d) => void (d.finish = (r) => {
    r.assets[0]!.inputs.monetization = ZERO;
    reviewAgain(d, r);
  })],
  // channel-rules
  ["an asset breaks a rule of its channel", ["channel-rules"], "asset:a-post", (d) => post(d, "Guaranteed results.")],
  ["an asset is for a channel without rules", ["channel-rules"], "asset:a-post", (d) => void (d.assets[0]!.channel = "kiln-weekly")],
  // score-ranges
  ["a range is out of order", ["score-ranges"], "bet:b-forum.weeks", (d) => void (rangeOf(d, "weeks").low = 2.5)],
  ["a range is one number", ["score-ranges"], "bet:b-forum.grossProfit", (d) => void Object.assign(rangeOf(d, "grossProfit"), { low: 600, likely: 600, high: 600 })],
  ["a range is almost one number", ["score-ranges"], "bet:b-forum.grossProfit", (d) => void Object.assign(rangeOf(d, "grossProfit"), { low: 600, likely: 600, high: 601 })],
  ["reuse above 1 rests only on a guess", ["score-ranges"], "bet:b-forum.reuse", (d) => void (rangeOf(d, "reuse").claims = ["c-size"])],
  ["a probability is above 1", ["score-ranges"], "bet:b-forum.probability", (d) => void (rangeOf(d, "probability").high = 1.2)],
  ["a probability of loss is below 0", ["score-ranges"], "bet:b-forum.riskProbability", (d) => void (rangeOf(d, "riskProbability").low = -0.1)],
  ["reuse is above 3", ["score-ranges"], "bet:b-forum.reuse", (d) => void (rangeOf(d, "reuse").high = 4)],
  ["reuse is below 1", ["score-ranges"], "bet:b-forum.reuse", (d) => void (rangeOf(d, "reuse").low = 0.5)],
  ["a cost can be nothing", ["score-ranges"], "bet:b-forum", (d) => void (rangeOf(d, "compute").low = 0)],
  ["a cost is negative", ["score-ranges"], "bet:b-forum.media", (d) => void (rangeOf(d, "media").low = -1)],
  ["a range cites a claim that does not exist", ["score-ranges"], "bet:b-forum.weeks", (d) => void (rangeOf(d, "weeks").claims = ["c-gone"])],
];

for (const [name, rules, where, change] of ROWS) {
  test(`refused: ${name}`, () => {
    const { report } = validated(change);
    assert.deepEqual(rulesIn(report.problems), rules, JSON.stringify(report.problems, null, 1));
    const own = report.problems.filter((p) => p.rule !== "layer-order" || rules.length === 1);
    assert.ok(own.some((p) => p.where === where), `expected a problem at ${where}, found ${own.map((p) => p.where).join(", ")}`);
    const idle = ["claim:c-x", "claim:c-y", "claim:c-z", "claim:c-hand"];
    assert.ok(report.blocks.launch.length >= report.problems.filter((p) => !idle.includes(p.where)).length, "every problem blocks a launch, unless it is in a claim that nothing uses");
  });
}

test("refused: a decision log with an edited row", () => {
  const { report } = validated(undefined, CONTEXT, (root) => {
    const file = join(root, "decisions.tsv");
    writeFileSync(file, readFileSync(file, "utf8").replace("Pilot studios use paper", "Because we said so"));
  });
  assert.deepEqual(report.problems.map((p) => [p.rule, p.where]), [["ledger-chain", "decisions.tsv"]]);
});

test("refused: a package record that the program did not write, or that was changed", () => {
  const change = (edit: (meta: any) => object) => (root: string): void => {
    const file = join(root, "package.json");
    writeFileSync(file, JSON.stringify(edit(JSON.parse(readFileSync(file, "utf8")))));
  };
  for (const edit of [change(({ seal: _, ...meta }) => meta), change((meta) => ({ ...meta, niche: { id: "none", version: "0" } })), change((meta) => ({ ...meta, title: "Other" }))]) {
    const { report } = validated(undefined, CONTEXT, edit);
    assert.deepEqual(report.problems.map((p) => [p.rule, p.where]), [["record-seal", "package.json"]]);
    assert.notDeepEqual(report.blocks.test, []);
  }
});

test("refused: channel rules that have expired", () => {
  const { report } = validated(undefined, { ...CONTEXT, channels: new Map([["studio-forum", { ...FORUM, expires: "2026-06-14" }]]) });
  assert.deepEqual(report.problems.map((p) => [p.rule, p.where]), [["channel-rules", "asset:a-post"]]);
});

test("refused: a package without metrics", () => {
  const { report } = validated(undefined, CONTEXT, (root) => rmSync(join(root, "metrics.json")));
  assert.deepEqual(rulesIn(report.problems), ["metric-complete", "metrics-first"]);
});

// Things that look close to a fault and are fine.
const FINE: [string, (draft: Draft) => void][] = [
  ["a claim that expires today", (d) => void (measured(d, "c-rival-price").expires = "2026-06-15")],
  ["a claim dated today", (d) => void (guess(d).date = "2026-06-15")],
  ["a guess that is decided today", (d) => void (guess(d).test!.decideBy = "2026-06-15")],
  ["an untested guess that nothing uses", (d) => void d.claims.push(untested("c-idle"))],
  ["a quote that inline tags split on the page", (d) => setPage(d, "PotLedger costs $29", "Pot<b>Ledger</b> <i>costs</i> $<span>29</span>")],
  ["an option that is used once, which nobody can measure", (d) => void Object.assign(rangeOf(d, "reuse"), { low: 1, likely: 1, high: 1, claims: ["c-size"] })],
  ["a total with a target of 40", (d) => void Object.assign(d.metrics.metrics[0]!, { unit: "count", denominator: "none", target: 40, kill: 15 })],
  ["an amount of money below one dollar", (d) => void Object.assign(d.metrics.metrics[0]!, { unit: "money", denominator: "Clicks", target: 0.8, kill: 0.3 })],
  ["an unknown cost", (d) => void (d.bets.bets[0]!.inputs.compute = "unknown")],
  ["a field that says unknown", (d) => void (d.fields.market.whyNow = "unknown")],
  ["an older version that was blocked, and a clear review of the current one", (d) => void (d.finish = (r) => {
    const { seal: _, ...review } = gateReview(r, "learning");
    r.reviews.push(TEST_SEALER.seal({ ...review, targetDigest: ZERO, at: "2026-06-09T09:00:00.000Z", ...BLOCKED }));
  })],
  ["two major findings of one layer that the author answered", (d) => void (d.finish = (r) => {
    changeReview(r, "learning", { ...BLOCKED, findings: [MAJOR, { ...MAJOR, id: "f-2" }] });
    r.answers.push(answered(r, "f-1"), answered(r, "f-2"));
  })],
  ["a clear review with a minor finding", (d) =>
    void (d.finish = (r) => changeReview(r, "learning", { findings: [{ id: "f-1", severity: "minor", text: "Say it shorter.", proof: "c-activation" }] }))],
];
for (const [name, change] of FINE) {
  test(`accepted: ${name}`, () => assert.deepEqual(validated(change).report.problems, []));
}

test("a fault closes its own layer and the layers built on it, and no other", () => {
  const { report } = validated((d) => void (measured(d, "c-cost").expires = "2026-06-14"));
  const results = Object.fromEntries(Object.entries(report.gates).map(([layer, gate]) => [layer, gate.result]));
  assert.deepEqual(results, {
    market: "pass-with-assumptions", icp: "pass", positioning: "pass", monetization: "fail", channels: "fail", demand: "fail", sales: "fail", retention: "fail", learning: "fail",
  });
  assert.deepEqual(report.gates.monetization.problems.map((p) => [p.rule, p.where]), [["claim-expired", "claim:c-cost"]]);
  assert.deepEqual(report.gates.sales.problems.map((p) => [p.rule, p.where]), [["layer-order", "layer:sales"]]);
});

test("a changed layer makes the layers built on it stale, not failed, all the way down", () => {
  const { report } = validated((d) => void (d.finish = (r) => {
    r.layers.monetization!.fields.guarantee = "unknown";
    reviewAgain(d, r);
  }));
  const results = Object.fromEntries(Object.entries(report.gates).map(([layer, gate]) => [layer, gate.result]));
  assert.deepEqual(results, {
    market: "pass-with-assumptions", icp: "pass", positioning: "pass", monetization: "pass", channels: "stale", demand: "stale", sales: "stale", retention: "stale", learning: "stale",
  });
  assert.deepEqual(rulesIn(report.problems), ["asset-current", "layer-order"], "the asset still has the old offer");
});

test("a layer without a record has not started, and what needs it fails", () => {
  const { report } = validated((d) => void (d.finish = (r) => {
    delete r.layers.demand;
  }));
  assert.equal(report.gates.demand.result, "not-started");
  assert.equal(report.gates.learning.result, "fail");
  assert.equal(report.gates.sales.result, "pass");
});

test("a cost that counts as nothing is a weak point, with the reason that the package gives", () => {
  const zeroCost = (change: (draft: Draft) => void): string[] => validated(change).report.weak.filter((w) => w.id.startsWith("zero-cost:")).map((w) => w.message);
  assert.deepEqual(zeroCost((d) => void Object.assign(rangeOf(d, "media"), { low: 5, likely: 10, high: 20 })), []);
  assert.match(zeroCost(() => {})[0]!, /"Friday forum post".*its media cost nothing.*Glaze Log costs \$19 per month/u);
  const none = (d: Draft): void => {
    for (const input of ["weeklyDelayLoss", "riskLoss"] as const) Object.assign(rangeOf(d, input), { low: 0, likely: 0, high: 0 });
  };
  assert.match(zeroCost(none)[0]!, /its media, waiting and risk cost nothing/u);
  assert.match(zeroCost((d) => void Object.assign(rangeOf(d, "weeklyDelayLoss"), { low: 0, likely: 0.1, high: 0.2 }))[0]!, /media and waiting/u, "a few cents are nothing too");
  assert.match(zeroCost((d) => void Object.assign(rangeOf(d, "weeklyDelayLoss"), { low: 0, likely: 0, high: 500 }))[0]!, /media and waiting/u, "a high end does not hide it");
  assert.deepEqual(zeroCost((d) => void (d.bets.bets[0]!.vetoes = ["Breaks the forum rules"])), [], "it is not ranked");
  assert.deepEqual(zeroCost((d) => void (d.bets.bets[0]!.inputs.weeks = "unknown")), [], "it is not ranked");
});

test("much reuse is a weak point with its reason, because it multiplies the whole score", () => {
  const reuse = (likely: number): string[] => validated((d) => void Object.assign(rangeOf(d, "reuse"), { low: 1, likely, high: 3 })).report.weak.filter((w) => w.id === "reuse:b-forum").map((w) => w.message);
  assert.match(reuse(2)[0]!, /"Friday forum post" is multiplied by about 2.*Glaze Log costs \$19 per month/u);
  assert.deepEqual(reuse(1.2), []);
});

test("a guess that survived its test is still a guess", () => {
  const { report } = validated((d) => void (guess(d).test!.result = { outcome: "survived", on: "2026-06-10", evidence: "c-pilot" }));
  assert.deepEqual(report.problems, []);
  assert.equal(report.gates.market.result, "pass-with-assumptions");
  assert.ok(report.weak.some((w) => w.id === "guess:c-size"));
});
