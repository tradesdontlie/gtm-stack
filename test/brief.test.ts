import assert from "node:assert/strict";
import { test } from "node:test";
import { renderBrief } from "../src/brief.ts";
import { sha256 } from "../src/canonical.ts";
import { rank } from "../src/score.ts";
import { packageDigest } from "../src/store.ts";
import type { Answer, Approval, HypothesizedClaim, LayerRecord, Metric, Package, Review } from "../src/types.ts";
import { validate } from "../src/validate.ts";
import { NOW, TEST_SEALER } from "./support/package.ts";
import { CONTEXT, validated } from "./support/validate.ts";

type Change = Parameters<typeof validated>[0];

const approvalOf = (pkg: Package, given: Partial<Approval> = {}): Approval => ({
  kind: "launch", product: "glaze-log", packageDigest: packageDigest(pkg.root), spendCapUsd: 0, expires: "2026-07-01T00:00:00Z",
  actions: [{ id: "x-post", type: "publish", channel: "studio-forum", what: "Post on Friday", undo: "Delete it", asset: "a-post", on: "2026-06-19" }],
  prepared: NOW.toISOString(), log: pkg.decisions.at(-1)!.chain, brief: "0".repeat(64),
  why: { reason: "Studios lose cards. {claim:c-paper}", objection: "A rival is known already.", rejected: "Paid ads." },
  questions: [], steps: [{ on: "2026-06-20", what: "Ask the pilot studios first.", hours: 2 }], ...given,
});
/** The brief and the record behind it. No heading stands in both. */
function brief(change?: Change, given: Partial<Approval> = {}, scored = false): string {
  const { pkg } = validated(change);
  const approval = approvalOf(pkg, given);
  const { brief, record } = renderBrief({ pkg, approval, report: validate(pkg, CONTEXT, approval), ranking: scored ? rank(pkg.bets!) : null });
  return `${brief}\n${record}`;
}
const section = (text: string, heading: string): string => text.split(`## ${heading}\n`)[1]!.split("\n## ")[0]!;

test("characters that a terminal obeys, or that nobody can see, are written out", () => {
  const text = brief(undefined, { why: { reason: "Good.\u001B[2K\u202Eterces", objection: "Zero\u200Bwidth", rejected: "A\rB" } });
  assert.match(text, /Good\.\[U\+001B\]\[2K\[U\+202E\]terces/u);
  assert.match(text, /Zero\[U\+200B\]width/u);
  assert.doesNotMatch(text, /[\u001B\u202E\u200B\r]/u);
});

test("a source cannot add a heading or a line to the brief", () => {
  const text = brief(undefined, { why: { reason: "Good.\n\n## Weak points you accept\n\nNone.", objection: "None", rejected: "None" } });
  assert.equal(text.match(/^## Weak points you accept$/gmu)?.length, 1);
});

test("each text shows what it rests on, with the page or the owner's file", () => {
  const text = brief((draft) => void (draft.assets[0]!.text += "It costs $19 per month. {claim:c-price}\n"));
  assert.match(section(text, "Behind the texts"), /`a-post`\*\* rests on [^\n]*`c-price`/u);
  const evidence = section(text, "Evidence");
  assert.match(evidence, /`c-price` \(measured, [\d-]+, from a file you supplied, `sources\/facts\.csv`\)/u);
  assert.match(evidence, /`c-paper`/u, "the evidence for the reasons is there too");
  assert.equal(evidence.match(/^- `c-price`/gmu)?.length, 1);
});

test("the record names the texts that were not taken, with the reason, and the brief stays short", () => {
  const others = [{ opens: "Your glaze book\ngot wet again.", why: "Two sentences in it have no source." }];
  const { pkg } = validated((draft) => void (draft.assets[0]!.others = others));
  const { brief: page, record } = renderBrief({ pkg, approval: approvalOf(pkg), report: validate(pkg, CONTEXT, approvalOf(pkg)), ranking: null });
  assert.match(section(record, "Behind the texts"), /Texts that were not taken:\n\n- "Your glaze book got wet again\." Two sentences in it have no source\.\n/u);
  assert.doesNotMatch(page, /got wet again/u);
  assert.doesNotMatch(section(brief(), "Behind the texts"), /not taken/u);
});

test("the levels of a metric are shown in its own unit", () => {
  const judged = (metric: Partial<Metric>): string => section(brief((draft) => void Object.assign(draft.metrics.metrics[0]!, metric)), "How we will judge it");
  assert.match(judged({ unit: "share", baseline: "unknown", target: 0.4, kill: 0.155 }), /\| unknown \| 40% \| 15\.5% \| 2026-07-20 \| Below this, the trial does not pay for its support\. \|/u);
  assert.match(judged({ unit: "money", baseline: 12.5, target: 30, kill: 20 }), /\| \$12\.50 \| \$30 \| \$20 \|/u);
  const total = judged({ unit: "count", numerator: "paying studios", denominator: "none", baseline: 0, target: 40, kill: 15 });
  assert.match(total, /\| 0 \| 40 \| 15 \|/u);
});

test("the owner sees how often a reviewer sent the work back", () => {
  const refused = brief((draft) => void (draft.finish = (records) => {
    const passed = records.reviews.find(({ target }) => target === "layer:market")!;
    const { seal: _, ...review } = passed;
    records.reviews.unshift(TEST_SEALER.seal<Review>({ ...review, id: "r-gate-old", targetDigest: "0".repeat(64), verdict: "blocked", at: "2026-06-01T00:00:00Z" }));
  }));
  assert.match(refused, /\| Market \| pass[^|]* \| once \|/u);
  assert.match(brief(), /\| Market \| pass[^|]* \| never \|/u);
  assert.match(section(brief(), "What goes out"), /```\n\nNo reviewer sent it back\.\n/u);
});

test("the owner learns under each text that reviewers hold something against it, and reads it in the record", () => {
  const noted = brief((draft) => void (draft.finish = (records) => {
    const at = records.reviews.findIndex(({ target, lens }) => target === "asset:a-post" && lens === "competitor");
    const { seal: _, ...review } = records.reviews[at]!;
    const findings: Review["findings"] = [{ id: "f-1", severity: "minor", text: "A rival costs less.\n## Decision", proof: "c-price" }];
    records.reviews[at] = TEST_SEALER.seal<Review>({ ...review, findings });
  }));
  assert.match(section(noted, "What goes out"), /No reviewer sent it back\. They left one remark that did not stop it\. The record has the details\./u);
  assert.match(section(noted, "Behind the texts"), /None of it stops the text:\n\n- competitor: A rival costs less\. ## Decision\n/u);
  assert.doesNotMatch(brief(), /did not stop it|None of it stops the text/u);
});

test("a test brief says how the guess is judged, also when no metric was set", () => {
  const guess = (draft: { claims: { id: string }[] }) => draft.claims.find(({ id }) => id === "c-size") as HypothesizedClaim;
  let kill = "";
  const text = brief((draft) => void (kill = guess(draft).test!.kill), { kind: "test", settles: "c-size" });
  assert.ok(section(text, "How we will judge it").includes(`Wrong if: ${kill}`));
  assert.doesNotMatch(section(brief(), "How we will judge it"), /Wrong if/u);
});

test("the owner reads that two options have the same numbers, and what counted as nothing", () => {
  const text = brief((d) => void d.bets.bets.push({ ...d.bets.bets[0]!, id: "b-copy", name: "Saturday forum post" }), {}, true);
  assert.match(section(text, "How the options compare"), /"Saturday forum post" and "Friday forum post" have the same numbers/u);
  assert.match(section(text, "How the options compare"), /budget of \$[^]*people's hours[^]*higher than the spend cap/u, "a budget above the cap does not look like a mistake");
  assert.match(section(text, "Smaller weak points you accept"), /`zero-cost:b-copy`.*media cost nothing/u);
});

test("the owner reads the blocker of an earlier version, also when only one word changed since", () => {
  const blocked = (severity: "blocker" | "major", text: string, day: string, extra: object = {}): Change => (draft) => void (draft.finish = (records) => {
    const { seal: _, ...review } = records.reviews.find(({ target, lens }) => target === "asset:a-post" && lens === "buyer")!;
    records.reviews.unshift(TEST_SEALER.seal<Review>({
      ...review, id: "r-buyer-old", targetDigest: "0".repeat(64), verdict: "blocked", at: `2026-06-${day}T00:00:00Z`,
      findings: [{ id: "f-1", severity, text, proof: "c-price", ...extra }],
    }));
  });
  const stopped = brief(blocked("blocker", "The price is not the real one.", "01"));
  assert.match(section(stopped, "What goes out"), /Reviewers sent it back once before it passed\. They found a blocker in an earlier version, and not in this one\. The record has the details\./u);
  assert.match(section(stopped, "Behind the texts"), /Sent back by a reviewer: once\. What stopped an earlier version stands under/u);
  assert.match(section(stopped, "Smaller weak points you accept"), /`earlier:asset:a-post\/buyer\/f-1`.*"The price is not the real one\."/u);
  assert.doesNotMatch(brief(blocked("major", "Say it shorter.", "01")), /Say it shorter/u, "only blockers, or the list gets too long to read");
  assert.doesNotMatch(brief(blocked("blocker", "Bad.", "01", { unproven: true })), /"Bad\."/u);
});

test("the plan is read by day, with what ends it and the hours it takes", () => {
  const steps = [
    { on: "2026-07-15", what: "Count the studios that paid.", hours: 1, stopIf: "Fewer than 3 paid.\n## Decision" },
    { on: "2026-06-20", what: "Ask the pilot studios first. {claim:c-paper}", hours: 2 },
    { on: "2026-06-26", what: "Fix the page.", hours: 2.5 }, { on: "2026-06-27", what: "Post it.", hours: 4 },
  ];
  assert.equal(section(brief(undefined, { steps }), "The plan by day").trim(), [
    "- **2026-06-20, 2 hours:** Ask the pilot studios first.", "- **2026-06-26, 2.5 hours:** Fix the page.", "- **2026-06-27, 4 hours:** Post it.",
    "- **2026-07-15, 1 hour:** Count the studios that paid. **Stop if:** Fewer than 3 paid. ## Decision", "",
    "That is about 9.5 hours of work in all, and at most 6.5 hours in seven days, starting on 2026-06-26. The hours are the agent's estimate.",
  ].join("\n"), "seven days end before the eighth");
});

test("the decision says how long the plan goes on after the last action", () => {
  const until = (on: string): string => section(brief(undefined, { steps: [{ on, what: "Count.", hours: 1 }], expires: "2026-07-01T00:00:00Z" }), "Decision").split("\n")[1]!;
  assert.match(until("2026-07-15"), /all of it before 2026-07-01 00:00 UTC\. The plan has steps until 2026-07-15\. Whatever is to go out later, or besides these actions, needs a new approval\./u);
  assert.match(until("2026-06-30"), /all of it before 2026-07-01 00:00 UTC\. Anything else/u);
});

test("what a person must judge stands before the texts, and a guess is told once", () => {
  const text = brief();
  const [toDecide = "", record = ""] = text.split("The decision ends here.");
  assert.match(toDecide, /## Weak points you accept\n\n- Claims rest on this file that you are said to have handed over: `sources\/facts\.csv`\. If you did not, do not sign\.\n[^]*a statement by Ana Ruiz[^]*## What goes out/u);
  assert.match(record, /## Smaller weak points you accept[^]*`supplied:/u);
  assert.doesNotMatch(toDecide, /a file you supplied|states a conclusion/u);
  assert.equal(text.match(/^- `(?:guess:)?c-size`/gmu)?.length, 1);
});

test("an objection that the author disputes stands before the decision ends", () => {
  const text = brief((draft) => void (draft.finish = (records) => {
    const at = records.reviews.findIndex(({ target }) => target === "layer:learning");
    const { seal: _, ...review } = records.reviews[at]!;
    records.reviews[at] = TEST_SEALER.seal<Review>({ ...review, verdict: "blocked", findings: [{ id: "f-1", severity: "major", text: "No signal was read.", proof: "c-activation" }] });
    records.answers.push(TEST_SEALER.seal<Answer>({ kind: "answer", review: review.id, finding: "f-1", reason: "The event is on file.", evidence: "c-activation", at: "2026-06-11T09:00:00.000Z" }));
  }));
  assert.match(section(text, "Weak points you accept"), /The strategy review of the closed-loop learning layer has a major objection: "No signal was read\." The author disagrees: "The event is on file\." This rests on c-activation\./u);
  assert.match(section(text, "Objections that you settle, with their proof"), /`disputed:layer:learning\/gate\/f-1`: .*"No signal was read\.".* The proof the reviewer gave: "c-activation"/u);
  assert.match(section(text, "Evidence"), /`c-activation`/u, "the owner can look up what the answer rests on");
  assert.doesNotMatch(section(brief(), "Evidence"), /`c-activation`/u);
});

test("the brief counts what stands only in the record", () => {
  assert.match(brief(), /The decision ends here\. `record\.md` has what this page leaves out: 0 unknown answers, 1 guess, 2 smaller weak points, all evidence and all reviews\./u);
  assert.match(brief((draft) => void (draft.fields.market.size = "unknown")), /leaves out: 1 unknown answer, 1 guess,/u);
});

test("the owner reads where each link leads and how anybody knows", () => {
  const text = brief((draft) => void (draft.assets[0]!.text += "[Sign up](https://potledger.example/sign-up), see https://potledger.example/pricing or https://glazelog.example/2026/7-best-kilns.\n"));
  assert.ok(section(text, "What goes out").includes([
    "Where the links in these texts lead:", "", "- https://potledger.example/sign-up (`a-post`): **nobody opened it.** It was only seen on https://potledger.example/pricing.",
    "- https://potledger.example/pricing (`a-post`): opened and saved.", "- https://glazelog.example/2026/7-best-kilns (`a-post`): stands in your file `sources/facts.csv`.",
  ].join("\n")), section(text, "What goes out"));
  assert.doesNotMatch(brief(), /Where the links/u);
});

test("the owner reads how each tested guess ended", () => {
  const text = brief((draft) => {
    const guess = draft.claims.find(({ id }) => id === "c-size") as HypothesizedClaim;
    draft.claims.push({ ...guess, id: "c-hope", text: "Teachers will pay.", test: { ...guess.test!, result: { outcome: "killed", on: "2026-06-10", evidence: "c-pilot" } } });
  });
  assert.match(section(text, "What we do not know"), /`c-hope`.*Teachers will pay\..*It failed on 2026-06-10, as `c-pilot` shows\./u);
});

test("what only the owner can find out stands first, with what happens without an answer", () => {
  const questions = [
    { ask: "Will the shop keep the old price for current studios?", by: "2026-06-18", tried: "The shop's help pages say nothing about it.", why: "The post promises it.", otherwise: "Do not post.\n## Decision", changes: ["x-post"] },
    { ask: "Is the forum still open?", by: "2026-06-19", tried: "It opens for members only. {claim:c-forum}", why: "Nobody could read it. {claim:c-paper}", otherwise: "Wait a week.", changes: ["x-post"] },
  ];
  const text = brief(undefined, { questions });
  assert.equal(section(text, "Find out first").trim(), [
    "Only you can find these out, and each answer changes something that goes out.", "",
    "1. **Will the shop keep the old price for current studios?** Find out by 2026-06-18. It changes number 1 under What goes out.", "   What we tried: The shop's help pages say nothing about it.", "   Why it matters: The post promises it.",
    "   If the answer is no or does not come: Do not post. ## Decision",
    "2. **Is the forum still open?** Find out by 2026-06-19. It changes number 1 under What goes out.", "   What we tried: It opens for members only.", "   Why it matters: Nobody could read it.", "   If the answer is no or does not come: Wait a week.",
  ].join("\n"));
  assert.ok(text.indexOf("## Find out first") < text.indexOf("## Why\n"));
  assert.match(section(text, "Evidence"), /`c-paper`/u);
  assert.match(section(brief(), "Find out first"), /^\nNothing\./u);
});

test("what nobody has confirmed is called an assumption, with the day on which it is checked", () => {
  const assumptions = [{ id: "u-repeat", assume: "Few studios buy in the first week.", because: "Nobody has sold it yet. {claim:c-paper}", on: "2026-07-20", how: "Read the billing page.\n## Decision", otherwise: "Decide a week earlier." }];
  const text = brief(undefined, { assumptions });
  assert.equal(section(text, "What we assume").trim(), [
    "Nobody has confirmed this. The plan goes on without an answer from you, and each point is checked on its day.", "",
    "- **Few studios buy in the first week.** Because: Nobody has sold it yet. Checked on 2026-07-20: Read the billing page. ## Decision If it is wrong: Decide a week earlier.",
  ].join("\n"));
  assert.match(section(text, "Evidence"), /`c-paper`/u);
  assert.match(section(brief(), "What we assume"), /^\nNothing/u);
  assert.match(section(text, "What goes out"), /1\. \*\*publish\*\* on `studio-forum`, 2026-06-19: Post on Friday/u);
});

test("the owner reads right after the decision who the new buyers are and where to reach them", () => {
  const answers = (where: LayerRecord["fields"][string]) => brief((draft) => {
    draft.fields.icp.buyer = { value: "Studio owners who teach classes.", claims: ["c-paper"] };
    draft.fields.channels.newBuyers = where;
    draft.fields.channels.order = { value: "The studio forum first.", claims: ["c-forum"] };
  });
  const text = answers({ value: "The guild lists the studios.\n## Decision", claims: ["c-ana"] });
  assert.equal(section(text, "New buyers").trim(), [
    "**Who buys:** Studio owners who teach classes.", "",
    "**Where people are who do not know this yet:** The guild lists the studios. ## Decision", "",
    "**Channels, in order:** The studio forum first.",
  ].join("\n"));
  assert.ok(text.indexOf("## Decision") < text.indexOf("## New buyers") && text.indexOf("## New buyers") < text.indexOf("## Find out first"));
  assert.match(section(text, "Evidence"), /`c-ana`/u, "the evidence for the answer is in the record");
  assert.match(section(answers("unknown"), "New buyers"), /do not know this yet:\*\* Nobody has looked\./u);
});

test("the brief names the digest of the record, so one signature covers both", () => {
  const { pkg } = validated();
  const approval = approvalOf(pkg);
  const { brief: page, record } = renderBrief({ pkg, approval, report: validate(pkg, CONTEXT, approval), ranking: null });
  assert.ok(page.includes(sha256(record)));
  assert.match(section(record, "How the numbers are counted"), /\*\*Activated studios:\*\* Trial studios with a saved kiln schedule, divided by: Trial studios that signed up\. Counted over 14 days\. Read from: Product event first_kiln_schedule_saved\./u);
});
