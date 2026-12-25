import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { after, before, test } from "node:test";
import { sha256, shortDigest } from "../src/canonical.ts";
import { runCli } from "../src/cli.ts";
import { LAYER_IDS } from "../src/layers.ts";
import { lockFile } from "../src/workspace.ts";
import { goodDraft, writePackage } from "./support/package.ts";
import { ownerKey, saying, waiting, workshop, type Workshop } from "./support/workshop.ts";

// One launch, from an empty folder to a signature, only through the tools that agents have and the owner's commands.

const draft = goodDraft();
const post = draft.assets[0]!;
const ACTIONS = [{ id: "act-post", type: "publish", channel: "studio-forum", what: "Post on Friday morning", undo: "Delete the post", asset: "a-post", on: "2026-06-19" }];
const PROPOSAL = {
  kind: "launch", actions: ACTIONS, spendCapUsd: 0, expires: "2026-07-01T00:00:00Z",
  why: { reason: "Studios already lose paper cards. {claim:c-paper}", objection: "A rival has a head start. {claim:c-rival-price}", rejected: "Paid ads, because we have no baseline." },
  questions: [{ ask: "Do fewer than 3 studios have a login?", by: "2026-06-18", tried: "The list of the pilot has no logins.", why: "They could not answer.", otherwise: "Ask 5 of them by phone.", changes: ["act-post"] }], assumptions: [],
  steps: [{ on: "2026-06-19", what: "Post on Friday morning.", hours: 1, stopIf: "Fewer than 3 studios answer." }],
};

let shop: Workshop;
let owner: ReturnType<typeof ownerKey>;
let signed: string;
before(async () => { shop = await workshop(); });
after(() => shop.close());
const root = (): string => join(shop.host.project, "launch/glaze-log");
const cli = (...args: string[]): Promise<{ text: string; code: number }> => runCli([...args, "--in", shop.host.project], () => shop.host);

test("a new package has no open gate, and only the first layer can be worked on", async () => {
  const state = await shop.call("gtm_start", { title: "Glaze Log", goal: "Ten paying studios by August", niche: "none" });
  assert.deepEqual(state.workOnNext, ["market"]);
  assert.equal(state.gates.market, "not-started");
  assert.ok(existsSync(join(shop.host.project, ".gtm-run.json")), "the hook needs the marker of an active run");
  assert.match(readFileSync(join(root(), "decisions.tsv"), "utf8"), /Ten paying studios/u);
});

test("going on with a package turns the hook on again, and a product that does not exist does not", async () => {
  const marker = join(shop.host.project, ".gtm-run.json");
  assert.match((await cli("finish")).text, /No run is active/u);
  assert.equal(existsSync(marker), false);
  await assert.rejects(shop.call("gtm_check", { product: "kiln-log" }), /no launch package/u);
  assert.equal(existsSync(marker), false);
  await shop.call("gtm_check");
  assert.ok(existsSync(marker));
});

test("starting again keeps the package", async () => {
  const before = readFileSync(join(root(), "package.json"), "utf8");
  await shop.call("gtm_start", { title: "Another name", goal: "Another goal", niche: "none" });
  assert.equal(readFileSync(join(root(), "package.json"), "utf8"), before);
});

test("a measured claim is saved only when its quote is on the captured page", async () => {
  const page = await shop.call("gtm_capture", { url: shop.pageUrl, name: "rival" });
  assert.match(page.starts, /PotLedger/u);
  const { passages } = await shop.call("gtm_read", { file: page.file, find: "$29" });
  assert.match(passages[0], /costs \$29 per month/u);
  assert.doesNotMatch(passages[0], /[<>]/u);
  for (const file of [page.file.replace("sources/", ""), page.url]) assert.deepEqual((await shop.call("gtm_read", { file, find: "$29" })).passages, passages);
  await assert.rejects(shop.call("gtm_read", { file: "sources/none.html" }), /no saved source.*rival\.html/u);
  await shop.call("gtm_supply", { file: shop.factsFile, name: "facts", note: "Product facts from the owner" });
  const invented = { ...draft.claims[0]!, source: { file: "sources/rival.html", quote: "PotLedger costs $99 per month" } };
  await assert.rejects(shop.call("gtm_claim", { claims: [invented] }), /quote-in-source/u);
  assert.equal(existsSync(join(root(), "claims.jsonl")), false);
  const sound = draft.claims[0]!;
  const built = { id: "c-built", class: "inferred", text: "Rivals cost a lot.", date: sound.date, expires: sound.expires, basis: ["c-invented"], reasoning: "It follows." };
  const { saved, notSaved } = await shop.call("gtm_claim", { claims: [{ ...invented, id: "c-invented" }, built, sound] });
  assert.deepEqual(saved, [sound.id], "one wrong quote does not hold back the others, but what rests on it waits");
  assert.match(notSaved, /quote-in-source, claim:c-invented[^]*claim:c-built/u);
  await shop.call("gtm_claim", { claims: draft.claims });
});

test("a layer waits for the layers before it to be written, and not for their reviews", async () => {
  await assert.rejects(shop.call("gtm_layer", { layer: "icp", fields: draft.fields.icp }), /layer-order.*Market/su);
  await assert.rejects(shop.call("gtm_layer", { layer: "market" }), /Give the fields/u);
});

test("saving a layer says at once what would stop a launch later", async () => {
  const { stopsALaunch } = await shop.call("gtm_layer", { layer: "market", fields: { ...draft.fields.market, alternatives: "unknown" } });
  assert.equal(stopsALaunch.length, 1);
  assert.match(stopsALaunch[0], /What do people use today/u);
});

test("each layer opens after its own review, in order", async () => {
  for (const layer of LAYER_IDS) {
    assert.equal((await shop.call("gtm_layer", { layer, fields: draft.fields[layer] })).stopsALaunch, undefined);
    assert.equal((await shop.call("gtm_check")).gates[layer], "fail", `${layer} is not open before its review`);
    await shop.call("gtm_review", { targets: [`layer:${layer}`] });
    assert.match((await shop.call("gtm_check")).gates[layer], /^pass/u, layer);
  }
});

test("a layer that still holds is confirmed without its fields, and reviewed against the layer that changed", async () => {
  const gate = async () => (await shop.call("gtm_check")).gates.learning;
  const [name, field] = Object.entries(draft.fields.sales).find(([, value]) => typeof value === "object")!;
  const longer = { ...field as object, value: `${(field as { value: string }).value} We answer within a day.` };
  const saved = readFileSync(join(root(), "layers/learning.json"), "utf8");
  await shop.call("gtm_layer", { layer: "sales", fields: { ...draft.fields.sales, [name]: longer } });
  await shop.call("gtm_review", { targets: ["layer:sales"] });
  assert.equal(await gate(), "stale", "it was written from the older sales layer");
  await shop.call("gtm_layer", { layer: "learning" });
  assert.equal(await gate(), "fail", "nobody has compared it with the new sales layer yet");
  await shop.call("gtm_review", { targets: ["layer:learning"] });
  assert.match(await gate(), /^pass/u);
  assert.deepEqual(JSON.parse(readFileSync(join(root(), "layers/learning.json"), "utf8")).fields, JSON.parse(saved).fields);
  await shop.call("gtm_layer", { layer: "sales", fields: draft.fields.sales });
  await shop.call("gtm_layer", { layer: "learning" });
  assert.equal(readFileSync(join(root(), "layers/learning.json"), "utf8"), saved);
  assert.match(await gate(), /^pass/u);
});

test("one pass over the package opens every layer that is only unread", async () => {
  await shop.call("gtm_layer", { layer: "market", fields: { ...draft.fields.market, whyNow: "unknown" } });
  for (const layer of LAYER_IDS.slice(1)) await shop.call("gtm_layer", { layer });
  const { gates } = await shop.call("gtm_check");
  assert.equal(gates.icp, "fail", "drafts may build on unread work, but its gate stays closed");
  const given = await shop.call("gtm_review", { targets: ["package"] });
  assert.deepEqual([given.read, given.calls, given.open], ["whole package", 9, []]);
  for (const gate of Object.values((await shop.call("gtm_check")).gates)) assert.match(gate as string, /^pass/u);
  await assert.rejects(shop.call("gtm_review", { targets: ["package", "layer:market"] }), /Give it alone/u);
  for (const layer of LAYER_IDS) await shop.call("gtm_layer", { layer, fields: draft.fields[layer] });
});

test("an asset with a number that no claim supports is refused, and the good one is saved", async () => {
  await shop.call("gtm_metrics", draft.metrics as never);
  const wrong = post.text.replace("$19", "$9");
  await assert.rejects(shop.call("gtm_asset", { id: "a-post", channel: post.channel, text: wrong }), /asset-claims/u);
  await assert.rejects(shop.call("gtm_asset", { id: "a-post", channel: post.channel }), /Give the text/u);
  await shop.call("gtm_asset", { id: "a-post", channel: post.channel, text: post.text });
  await shop.call("gtm_asset", { id: "a-post", channel: post.channel });
  assert.equal(readFileSync(join(root(), "assets/a-post.md"), "utf8"), post.text);
  const saved = () => JSON.parse(readFileSync(join(root(), "assets/index.json"), "utf8")).assets[0].others;
  assert.equal(saved(), undefined);
  const others = [{ opens: "Your glaze book got wet again.", why: "Two sentences in it have no source." }];
  await shop.call("gtm_asset", { id: "a-post", channel: post.channel, others });
  await shop.call("gtm_asset", { id: "a-post", channel: post.channel, text: post.text });
  assert.deepEqual(saved(), others, "a repair of the text keeps the list");
  await shop.call("gtm_bets", { bets: draft.bets });
});

test("a proposal is refused until every review is in", async () => {
  await assert.rejects(shop.call("gtm_propose", PROPOSAL), /independent-review/u);
  const checked = await cli("check", "glaze-log");
  assert.equal(checked.code, 1);
  assert.match(checked.text, /independent-review/u);
  assert.equal(existsSync(join(root(), "approvals")), false);
});

test("a verdict stands until the work changes, so nobody can ask again for a kinder one", async () => {
  const strict = saying('{"findings":[{"severity":"major","text":"No proof","proof":"c-price"}]}');
  const kind = shop.host.reviewers!;
  shop.host.reviewers = { ...kind, gemini: strict };
  const [first] = await shop.call("gtm_review", { targets: ["asset:a-post"], lenses: ["buyer"] });
  assert.equal(first.verdict, "blocked");
  shop.host.reviewers = kind;
  const [again] = await shop.call("gtm_review", { targets: ["asset:a-post"], lenses: ["buyer"] });
  assert.equal(again.verdict, "blocked");
  await shop.call("gtm_asset", { id: "a-post", channel: post.channel, text: `${post.text}\nAsk us anything in the comments.\n` });
  const all = await shop.call("gtm_review", { targets: ["asset:a-post"] });
  assert.deepEqual(all.map((r: { lens: string; verdict: string }) => [r.lens, r.verdict]), [["claims", "clear"], ["buyer", "clear"], ["competitor", "clear"], ["cfo", "clear"]]);
});

test("a finished package can be proposed, and the owner can read the brief from the records", async () => {
  owner = ownerKey(shop.host);
  await shop.call("gtm_propose", PROPOSAL);
  const early = await cli("brief", "glaze-log");
  const checked = await cli("check", "glaze-log");
  assert.equal(checked.code, 1);
  assert.match(checked.text, /No rule is broken[^]*These stop a signature:.*not sealed yet/su);
  assert.equal(early.code, 1);
  assert.match(early.text, /DO NOT SIGN YET:.*not sealed yet/su);
  const earlyRecord = await cli("record", "glaze-log");
  assert.equal(earlyRecord.code, 1);
  assert.match(earlyRecord.text, /DO NOT SIGN YET:.*not sealed yet/su, "the record gives the same warning");
  assert.equal((await cli("lock")).code, 0);
  owner.sign(lockFile(shop.host), "gtm-protected");
  assert.equal((await cli("check", "glaze-log")).code, 0);

  const { text, code } = await cli("brief", "glaze-log");
  assert.equal(code, 0, text);
  for (const heading of ["Decision", "New buyers", "Find out first", "Why", "The plan by day", "How we will judge it", "Weak points you accept", "What goes out", "How to approve"]) {
    assert.ok(text.includes(`\n## ${heading}\n`), heading);
  }
  assert.ok(text.includes("It costs $19 per month.\n"), "the exact text goes in, without markers");
  const record = await cli("record", "glaze-log");
  assert.equal(record.code, 0);
  assert.ok(text.includes(sha256(`${record.text}`.trimEnd().concat("\n"))), "the brief that is signed names the digest of the record");
  assert.ok(text.includes("a statement by Ana Ruiz") && record.text.includes("`c-size` (guess"), "weak points are named");
  assert.ok(record.text.includes(`from ${shop.pageUrl}`), "the owner sees which page a claim comes from");
  assert.ok(text.includes(waiting(root()).replaceAll("\\", "/")), "the signing command names this approval and no other");
  assert.match(record.text, /No niche module was used/u);
  assert.match((await cli("verify", "glaze-log")).text, /waiting for the owner's signature/u);
  assert.match((await cli("texts", "glaze-log")).text, /No text is ready to go out/u);
  assert.equal(existsSync(join(shop.host.project, "texts")), false);
});

test("an approval that replaces the one on screen cannot be signed with the command on screen", async () => {
  const onScreen = waiting(root());
  await shop.call("gtm_propose", { ...PROPOSAL, spendCapUsd: 5000, actions: [...ACTIONS, { id: "act-ad", type: "spend", channel: "studio-forum", what: "Buy a banner", undo: "Stop it" }] });
  assert.throws(() => owner.sign(onScreen, "gtm-approval", basename(onScreen, ".json")), /No such file/u);
  const swapped = waiting(root());
  writeFileSync(onScreen, readFileSync(swapped));
  assert.match((await cli("verify", "glaze-log")).text, /refused[^]*changed after the program wrote it/u);
  owner.sign(onScreen, "gtm-approval", basename(onScreen, ".json"));
  renameSync(`${onScreen}.sig`, `${swapped}.sig`);
  assert.match((await cli("verify", "glaze-log")).text, /refused[^]*signature does not match/u, "a signature for other words does not fit");
  rmSync(`${swapped}.sig`);
  rmSync(onScreen);
  assert.match((await cli("brief", "glaze-log")).text, /The action "[^"]+" on [a-z-]+ names no text[^]*The spend cap of \$5000 is more than the budget/u);
  await shop.call("gtm_propose", PROPOSAL);
});

test("a brief that an agent wrote is refused, although the approval names it", async () => {
  const [genuine, brief] = [waiting(root()), join(root(), "brief.md")];
  const [approval, text] = [readFileSync(genuine, "utf8"), readFileSync(brief, "utf8")];
  const polished = text.replace("Weak points you accept", "No weak points");
  const forged = approval.replace(/"brief": ".*"/u, `"brief": "${sha256(polished)}"`);
  rmSync(genuine);
  writeFileSync(brief, polished);
  writeFileSync(join(root(), "approvals", `${shortDigest(forged)}.json`), forged);
  assert.match((await cli("brief", "glaze-log")).text, /Do not sign[^]*not what the program writes/u);
  writeFileSync(brief, text);
  assert.match((await cli("brief", "glaze-log")).text, /Do not sign[^]*not what the program writes/u, "the genuine brief beside an approval that names another one");
  rmSync(waiting(root()));
  writeFileSync(genuine, approval);
  const record = join(root(), "record.md");
  const behind = readFileSync(record, "utf8");
  writeFileSync(record, behind.replace("guess", "fact"));
  assert.match((await cli("brief", "glaze-log")).text, /Do not sign[^]*not what the program writes/u);
  await assert.rejects(cli("record", "glaze-log").then(({ code, text }) => (code ? Promise.reject(new Error(text)) : text)), /no record that fits/u);
  writeFileSync(record, behind);
  assert.equal((await cli("brief", "glaze-log")).code, 0);
});

test("an approval that nobody signed for a week has to be prepared again", async () => {
  const { now } = shop.host;
  shop.host.now = () => new Date("2026-06-22T12:00:01Z");
  assert.match((await cli("brief", "glaze-log")).text, /DO NOT SIGN YET[^]*Prepare it again/u);
  shop.host.now = now;
});

test("the owner's signature makes it valid and shows which key signed", async () => {
  signed = waiting(root());
  owner.sign(signed, "gtm-approval");
  const { text, code } = await cli("verify", "glaze-log");
  assert.equal(code, 0, text);
  assert.ok(text.includes(owner.fingerprint));
  assert.match(text, /publish on studio-forum, with the text a-post/u);
});

test("the owner gets the signed texts ready to use, and keeps what they filled in", async () => {
  const { text, code } = await cli("texts", "glaze-log");
  assert.equal(code, 0, text);
  const file = join(shop.host.project, "texts/glaze-log/a-post.md");
  const clean = readFileSync(file, "utf8");
  assert.match(clean, /It costs \$19 per month\./u);
  assert.doesNotMatch(clean, /[{}]/u);
  writeFileSync(file, `${clean}\nOur link`);
  assert.match((await cli("texts", "glaze-log")).text, /kept as you have it/u);
  assert.match(readFileSync(file, "utf8"), /Our link$/u);
});

test("it stays valid until its end, and in another copy of the suite", async () => {
  const { now, plugin, project } = shop.host;
  shop.host.now = () => new Date("2026-06-30T12:00:00Z");
  if (process.platform === "win32") shop.host.project = project[0]!.toLowerCase() + project.slice(1);
  shop.host.plugin = join(plugin, "../installed");
  cpSync(plugin, shop.host.plugin, { recursive: true });
  const { text, code } = await cli("verify", "glaze-log");
  assert.equal(code, 0, text);
  Object.assign(shop.host, { now, plugin, project });
});

test("after signing, any change to the text, the brief, the cap or a rule file is refused", async () => {
  const files = [join(root(), "assets/a-post.md"), join(root(), "brief.md"), signed, join(shop.host.plugin, "channels/studio-forum.json")];
  for (const file of files) {
    const good = readFileSync(file, "utf8");
    writeFileSync(file, good.replace("19", "18").replace("How we", "How You").replace('"spendCapUsd": 0', '"spendCapUsd": 900').replace("2000", "9000"));
    assert.notEqual(readFileSync(file, "utf8"), good, file);
    assert.equal((await cli("verify", "glaze-log")).code, 1, file);
    writeFileSync(file, good);
  }
  assert.equal((await cli("verify", "glaze-log")).code, 0);
});

test("a decision after signing does not break the signature", async () => {
  await shop.call("gtm_decide", { decision: "Posted", why: "Signed", evidence: "act-post", result: "done" });
  assert.equal((await cli("verify", "glaze-log")).code, 0);
});

test("a result after signing is judged against the thresholds, and does not break the signature", async () => {
  const file = join(shop.factsFile, "../june.md");
  writeFileSync(file, "Studios that joined: 12. Saved a recipe: 8.");
  const { file: saved } = await shop.call("gtm_supply", { file, name: "june", note: "Totals from the owner", place: "results" });
  assert.match((await shop.call("gtm_read", { file: saved, place: "results", find: "joined" })).passages[0], /Studios that joined: 12/u);
  await assert.rejects(shop.call("gtm_read", { file: saved }), /no saved source/u);
  const outcome = { kind: "metric", metric: "m-activated", numerator: 8, denominator: 12, day: "2026-06-15", evidence: "synthetic", source: { file: saved, quote: "joined: 12. Saved a recipe: 8." }, words: { numerator: "Saved a recipe: 8", denominator: "joined: 12" } };
  await assert.rejects(shop.call("gtm_outcome", { outcome: { ...outcome, numerator: 9 } }), /does not show 9/u);
  const { results } = await shop.call("gtm_outcome", { outcome });
  assert.equal(results.readings[0].verdict, "too early");
  assert.match(results.readings[0].message, /synthetic evidence/u);
  assert.match(results.readings[0].source, /Totals from the owner/u);
  assert.equal(results.forecasts.status, "not enough outcomes");
  assert.deepEqual((await shop.call("gtm_check")).results, results);
  assert.equal((await cli("verify", "glaze-log")).code, 0, "the signature still holds");

  await shop.call("gtm_outcome", { outcome: { ...outcome, evidence: "market" } });
  const bet = { kind: "bet", bet: "b-forum", happened: true, evidence: "market", source: { file: saved, quote: "Saved a recipe: 8." } };
  const early = (await shop.call("gtm_outcome", { outcome: bet })).results;
  for (const { message, realBuyers } of [early.readings[1], early.bets[0]]) {
    assert.equal(realBuyers, false);
    assert.match(message, /^Not confirmed by the owner\..*ssh-keygen -Y sign .*gtm-result-/u);
  }
  assert.match(early.bets[0].message, /"Friday forum post" came true\. It was read from: "Saved a recipe: 8\."/u);
  assert.doesNotMatch(JSON.stringify(early), /owner supplied|what real buyers did/u);
  assert.equal(early.forecasts.settled, 0);

  owner.sign(join(root(), "results", saved), "gtm-result");
  const after = (await shop.call("gtm_check")).results;
  for (const { message, realBuyers } of [after.readings[1], after.bets[0]]) {
    assert.equal(realBuyers, true);
    assert.match(message, /what real buyers did/u);
  }
  assert.equal(after.forecasts.settled, 1);
  assert.equal((await cli("verify", "glaze-log")).code, 0, "a signed result does not touch the approval");
});

test("the forecasts of every package in the project count together", async () => {
  const other = join(shop.host.project, "launch/kiln-club");
  const draft = goodDraft();
  draft.meta = { ...draft.meta, product: "kiln-club", niche: { id: "none", version: "0" } };
  cpSync(writePackage(draft), other, { recursive: true });
  mkdirSync(join(shop.host.project, "launch/half-made"));
  await shop.call("gtm_supply", { product: "kiln-club", file: join(shop.factsFile, "../june.md"), name: "june", note: "Totals", place: "results" });
  await shop.call("gtm_outcome", { product: "kiln-club", outcome: { kind: "bet", bet: "b-forum", happened: false, evidence: "market", source: { file: "sources/june.md", quote: "Saved a recipe: 8." } } });
  const settled = async (): Promise<any> => (await shop.call("gtm_check")).results.forecasts;
  assert.equal((await settled()).settled, 1, "not signed yet");
  owner.sign(join(other, "results/sources/june.md"), "gtm-result");
  assert.deepEqual(await settled(), { status: "not enough outcomes", settled: 2, needed: 20 });

  writeFileSync(join(other, "results/outcomes.jsonl"), "");
  const { settled: left, leftOut } = await settled();
  assert.equal(left, 1);
  assert.match(leftOut.join(), /kiln-club.*was removed/su, "a package that cannot be read is named, and does not stop the others");
});

test("what the owner signed stays as it is, whichever tool is called", async () => {
  const late = join(shop.factsFile, "../july.md");
  writeFileSync(late, "Studios that joined: 15.");
  const calls: [string, Record<string, unknown>][] = [
    ["gtm_start", { title: "Glaze Log", goal: "Go on", niche: "pottery-studios" }], ["gtm_capture", { url: shop.pageUrl, name: "again" }], ["gtm_supply", { file: late, name: "july", note: "Totals" }],
    ["gtm_claim", { claims: draft.claims }], ["gtm_layer", { layer: "market", fields: draft.fields.market }], ["gtm_metrics", draft.metrics], ["gtm_bets", { bets: draft.bets }],
    ["gtm_asset", { id: "a-next", channel: post.channel, text: "Come and see." }], ["gtm_review", { targets: ["asset:a-post"] }], ["gtm_propose", PROPOSAL],
    ["gtm_answer", { target: "asset:a-post", lens: "buyer", finding: "f-1", reason: "It is wrong.", evidence: "c-price" }],
  ];
  mkdirSync(join(shop.host.plugin, "niches/pottery-studios"), { recursive: true });
  writeFileSync(join(shop.host.plugin, "niches/pottery-studios/rules.json"), JSON.stringify({ channel: "niche", version: "1.0.0", checkedOn: "2026-06-01", expires: "2026-08-30", source: "https://forum.example/rules", words: ["pottery"], rules: [] }));
  for (const [name, input] of calls) await assert.rejects(shop.call(name, input), /signed.*gtm_start.*from "glaze-log"/su, name);
  rmSync(join(shop.host.plugin, "niches"), { recursive: true });
  await shop.call("gtm_start", { title: "Glaze Log", goal: "Go on", niche: "none" });
  await shop.call("gtm_bets");
  await shop.call("gtm_capture", { url: shop.pageUrl, name: "live", place: "results" });
  assert.equal((await cli("verify", "glaze-log")).code, 0);

  const { now } = shop.host;
  shop.host.now = () => new Date("2026-07-20T12:00:00Z");
  await assert.rejects(shop.call("gtm_metrics", draft.metrics as never), /signed/u, "thresholds cannot move after the launch either");
  shop.host.now = now;
});

test("a package whose signature no longer counts can be repaired", async () => {
  const wrong = { target: "asset:a-post", lens: "buyer", finding: "f-9", reason: "It is wrong.", evidence: "c-price" };
  for (const file of [join(root(), "assets/a-post.md"), `${signed}.sig`]) {
    const good = readFileSync(file, "utf8");
    writeFileSync(file, good.replace(/.$/mu, "?"));
    await assert.rejects(shop.call("gtm_answer", wrong), (error: Error) => !/owner signed/u.test(error.message), file);
    writeFileSync(file, good);
  }
  await assert.rejects(shop.call("gtm_answer", wrong), /owner signed/u);
});

test("the next phase starts as a copy, with its reviews and without the signature", async () => {
  const next = { product: "glaze-log-2", title: "Glaze Log", goal: "Forty paying studios", niche: "none" };
  await assert.rejects(shop.call("gtm_start", { ...next, from: "glaze-lag" }), /no launch package for "glaze-lag"/u);
  const state = await shop.call("gtm_start", { ...next, from: "glaze-log" });
  assert.deepEqual([...new Set(Object.values(state.gates))].sort(), ["pass", "pass-with-assumptions"]);
  assert.deepEqual([state.problems, state.approval.state, state.results], [[], "none", undefined]);
  const copy = join(shop.host.project, "launch/glaze-log-2");
  assert.match(readFileSync(join(copy, "decisions.tsv"), "utf8"), /Start as a copy of glaze-log: Forty paying studios/u);
  assert.equal(existsSync(join(copy, "brief.md")), false);
  await assert.rejects(shop.call("gtm_start", { ...next, from: "glaze-log" }), /already a package/u, "a copy never replaces work");
  await shop.call("gtm_propose", { ...PROPOSAL, product: "glaze-log-2" });
  assert.equal((await cli("verify", "glaze-log")).code, 0, "the first phase is still approved");
});

test("a failed test is recorded, and what rests on the guess closes", async () => {
  const failed = { ...draft.claims.find(({ id }) => id === "c-size")!, test: { method: "Count", kill: "Fewer than 1,000", decideBy: "2026-07-15", result: { outcome: "killed", on: "2026-06-14", evidence: "c-pilot" } } };
  const { nowClosed } = await shop.call("gtm_claim", { product: "glaze-log-2", claims: [failed] });
  assert.ok(nowClosed.includes("market"));
  const { problems } = await shop.call("gtm_check", { product: "glaze-log-2" });
  assert.match(problems.find((p: { rule: string }) => p.rule === "assumption-failed").message, /c-size.*failed its test on 2026-06-14/u);
  await shop.call("gtm_claim", { product: "glaze-log-2", claims: [draft.claims.find(({ id }) => id === "c-size")] });
});

test("a refused proposal leaves the package as it was, and one for a page without its quote is refused", async () => {
  const again = { ...PROPOSAL, product: "glaze-log-2" };
  const log = (): string => readFileSync(join(shop.host.project, "launch/glaze-log-2/sources/log.jsonl"), "utf8");
  const before = log();
  await assert.rejects(shop.call("gtm_propose", { ...again, spendCapUsd: 50 }), (error: Error) => /approval-match/u.test(error.message) && !/source-recheck/u.test(error.message));
  assert.equal(log(), before);
  shop.serve("<html><body><p>PotLedger now costs $39 per month for one studio, and the old page with the old price is gone for good.</p></body></html>");
  await assert.rejects(shop.call("gtm_propose", again), /source-recheck/u);
});

test("a folder that the signing command cannot name is refused at the start", async () => {
  const { project } = shop.host;
  shop.host.project = join(project, "Kiln 100%");
  await assert.rejects(shop.call("gtm_start", { title: "Glaze Log", goal: "Ten studios", niche: "none" }), /Kiln 100%.*Rename the folder/su);
  assert.equal(existsSync(join(shop.host.project, "launch")), false);
  shop.host.project = project;
});
