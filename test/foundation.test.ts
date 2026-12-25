import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { canonical } from "../src/canonical.ts";
import { appendDecision, firstBrokenRow, parseLedger } from "../src/ledger.ts";
import { check } from "../src/schema.ts";
import { assetDigest, layerDigest, loadPackage, metricsDigest, packageDigest } from "../src/store.ts";
import { contains, numbers, readable } from "../src/text.ts";
import { goodDraft, TEST_SEALER, writePackage, type Draft } from "./support/package.ts";

test("equal data gives equal canonical text whatever the key order", () => {
  assert.equal(canonical({ b: [1, { d: 2, c: undefined }], a: "x" }), canonical({ a: "x", b: [1, { d: 2 }] }));
  assert.notEqual(canonical([1, 2]), canonical([2, 1]));
});

test("the good package loads with no problems", () => {
  const { pkg, problems } = loadPackage(writePackage(goodDraft()));
  assert.deepEqual(problems, []);
  assert.equal(pkg?.claims.size, 11);
  assert.equal(Object.keys(pkg.layers).length, 9);
});

test("a malformed file is named, and the package does not load", () => {
  const root = writePackage(goodDraft());
  writeFileSync(join(root, "layers/icp.json"), "{");
  const { pkg, problems } = loadPackage(root);
  assert.equal(pkg, null);
  assert.deepEqual(problems.map((p) => [p.rule, p.where]), [["schema", "layers/icp.json"]]);
});

test("a measured claim without a source is refused by the schema", () => {
  const errors = check("claim", { id: "c-1", class: "measured", text: "x", date: "2026-01-01", expires: "2026-02-01" });
  assert.ok(errors.some((e) => e.includes('missing "source"')), errors.join("; "));
});

test("package paths cannot leave the package", () => {
  for (const path of ["../secret", "a/../../b", "/etc/passwd", "C:/x", "a\\b", ""]) assert.notDeepEqual(check("path", path), [], path);
  assert.deepEqual(check("path", "sources/rival.html"), []);
});

test("changing a claim changes the digest of every layer that cites it, and only those", () => {
  const draft = goodDraft();
  const before = loadPackage(writePackage(draft)).pkg!;
  draft.claims.find((c) => c.id === "c-rival-price")!.text = "PotLedger costs $29 each month.";
  const after = loadPackage(writePackage(draft)).pkg!;
  assert.notEqual(layerDigest(before, "positioning"), layerDigest(after, "positioning"), "cites it through c-cheaper");
  assert.equal(layerDigest(before, "market"), layerDigest(after, "market"));
});

test("what no reader would notice makes no new version of the work, and anything else does", () => {
  const versions = (change: (draft: Draft) => void): (string | null)[] => {
    const draft = goodDraft();
    change(draft);
    const pkg = loadPackage(writePackage(draft)).pkg!;
    return [layerDigest(pkg, "monetization"), assetDigest(pkg, pkg.assets[0]!), metricsDigest(pkg.metrics!)];
  };
  const post = (draft: Draft): Draft["assets"][0] => draft.assets[0]!;
  const price = (draft: Draft): Draft["claims"][0] => draft.claims.find((c) => c.id === "c-price")!;
  const before = versions(() => {});
  for (const same of [
    (d) => void (post(d).text = `\n${post(d).text.replaceAll("\n", "\r\n\r\n")} `),
    (d) => void (post(d).file = "Forum-Post.md"), (d) => void (post(d).id = "a-other"),
    (d) => void (price(d).text = " Glaze  Log costs $19 per month."), (d) => void (d.metrics.metrics[0]!.name += " "),
    (d) => void (d.fields.monetization.price = { value: "The price answer for  monetization.", claims: ["c-price"] }),
  ] satisfies ((draft: Draft) => void)[]) assert.deepEqual(versions(same), before, String(same));
  for (const [other, changed] of [
    [(d) => void (post(d).text = post(d).text.replace("Stop", "stop")), [1]], [(d) => void (post(d).channel = "x"), [1]],
    [(d) => void (price(d).text = "Glaze Log costs $19 a month."), [0, 1]], [(d) => void (d.metrics.metrics[0]!.target = 0.5), [1, 2]],
    [(d) => void (d.fields.monetization.price = { value: "The price answer.", claims: ["c-price"] }), [0, 1]],
  ] satisfies [(draft: Draft) => void, number[]][]) {
    const after = versions(other);
    assert.deepEqual([0, 1, 2].filter((i) => after[i] !== before[i]), changed, String(other));
  }
});

test("the package digest covers content but not the decision log", () => {
  const root = writePackage(goodDraft());
  const before = packageDigest(root);
  appendDecision(root, { at: "2026-06-15T00:00:00.000Z", actor: "lead", decision: "d", why: "w", evidence: "e", result: "r" });
  assert.equal(packageDigest(root), before);
  writeFileSync(join(root, "assets/forum-post.md"), "changed");
  assert.notEqual(packageDigest(root), before);
});

test("the decision log shows which row was edited, and refuses to grow after an edit", () => {
  const root = writePackage(goodDraft());
  const file = join(root, "decisions.tsv");
  const row = { at: "2026-06-15T00:00:00.000Z", actor: "lead", decision: "line\nbreak\tand tab", why: "w", evidence: "e", result: "r" };
  assert.equal(appendDecision(root, row).decision, "line break and tab");
  assert.equal(firstBrokenRow(parseLedger(readFileSync(file, "utf8"))), null);
  writeFileSync(file, readFileSync(file, "utf8").replace("Pilot studios use paper", "Because we said so"));
  assert.equal(firstBrokenRow(parseLedger(readFileSync(file, "utf8"))), 1);
  assert.throws(() => appendDecision(root, row), /row 1 was changed/);
});

test("a seal fails when the record changes or the seal is made up", () => {
  const sealed = TEST_SEALER.seal({ a: 1 });
  assert.equal(TEST_SEALER.valid(sealed), true);
  assert.equal(TEST_SEALER.valid({ ...sealed, a: 2 } as never), false);
  assert.equal(TEST_SEALER.valid({ ...sealed, seal: "00" }), false);
});

test("quotes are found in visible text only, and at word and number boundaries", () => {
  const page = readable(new TextEncoder().encode(
    "<!doctype html><body><script>var x='hidden price $5'</script><p>It&rsquo;s <b>$14.50</b> per&nbsp;seat</p><p>Next</p></body>"));
  assert.equal(page, "It's $14.50 per seat Next");
  assert.ok(contains(page, "it’s $14.50 per seat"));
  assert.ok(!contains(page, "hidden price"));
  assert.ok(!contains(page, "4.50 per seat"));
  assert.ok(!contains(page, "$14"));
  assert.ok(!contains(page, "per sea"));
});

test("numbers are compared by value", () => {
  assert.deepEqual(numbers("$1,250.00 for 12 seats, 4.5 stars"), ["1250", "12", "4.5"]);
});

test("a field for the owner has a longest length, and the message names both numbers", () => {
  const step = (what: string): string[] => check("step", { on: "2026-06-20", what, hours: 1 });
  assert.deepEqual(step("x".repeat(400)), []);
  assert.deepEqual(step("x".repeat(401)), ["step.what: has 401 characters. Say it in at most 400"]);
  const questions = (count: number): string[] => check("approval", { questions: Array.from({ length: count }, () => ({ ask: "a", by: "2026-06-20", tried: "t", why: "b", otherwise: "c", changes: ["x"] })) }).filter((message) => message.startsWith("approval.questions"));
  assert.deepEqual([questions(5), questions(6)], [[], ["approval.questions: has 6. Keep the 5 most important"]]);
});
