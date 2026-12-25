import assert from "node:assert/strict";
import { test } from "node:test";
import { parseAsset, publishable } from "../../src/asset-text.ts";
import { renderBrief } from "../../src/brief.ts";
import { readWork } from "../../src/review.ts";
import { packageDigest } from "../../src/store.ts";
import type { Approval, Term } from "../../src/types.ts";
import { checkApproval, validate } from "../../src/validate.ts";
import { NOW, type Draft } from "../support/package.ts";
import { CONTEXT, post, rulesIn, validated } from "../support/validate.ts";

// What only the owner can settle: decisions that the owner's yes makes true, and blanks that the owner fills in.

const PRICE: Term = { id: "price", text: "The price is $24 a month for each studio.", why: "It is under PotLedger, which costs $29 per month. {claim:c-rival-price}" };
const START: Term = { id: "start", text: "Paid signup opens on July 1, 2026.", why: "The pilot ends the day before." };
const TEXT = "# Glaze Log\n\nIt costs $24 a month for each studio. {term:price}\nSign up from July 1, 2026. {term:start}\nSign up here: {fill:the signup link}\n";
const settled = (text = TEXT, terms = [PRICE, START]) => (draft: Draft): void => {
  draft.terms = terms;
  post(draft, text);
};
const launch = ({ pkg }: ReturnType<typeof validated>, change: Partial<Approval> = {}): Approval => ({
  kind: "launch", product: "glaze-log", packageDigest: packageDigest(pkg.root), spendCapUsd: 0, expires: "2026-07-15T00:00:00.000Z",
  actions: [{ id: "x-post", type: "publish", channel: "studio-forum", what: "Post on Friday", undo: "Delete it", asset: "a-post" }],
  prepared: NOW.toISOString(), log: pkg.decisions.at(-1)!.chain, brief: "0".repeat(64),
  why: { reason: "Studios lose cards. {claim:c-paper}", objection: "A rival is known already.", rejected: "Paid ads." },
  questions: [], steps: [{ on: "2026-06-20", what: "Ask the pilot studios first.", hours: 2 }], ...change,
});
const against = (made: ReturnType<typeof validated>, change: Partial<Approval> = {}) => {
  const approval = launch(made, change);
  return checkApproval(made.pkg, approval, validate(made.pkg, CONTEXT, approval), CONTEXT);
};
const said = (made: ReturnType<typeof validated>): string => made.report.problems.map(({ rule, where, message }) => `${rule} ${where} ${message}`).join("\n");

test("copy may state a price that no source has, when it cites the owner's decision", () => {
  const made = validated(settled());
  assert.deepEqual(made.report.problems, []);
  assert.deepEqual(against(made), []);
});

test("a decision settles its own numbers and nothing else", () => {
  for (const [text, message] of [
    ["It costs $19 a month for each studio. {term:price}", /\$19 a month.*the decision it cites does not say that/u],
    ["It costs $24 a year. {term:price}", /\$24/u],
    ["It costs $24 a month. {term:cost}", /cites the decision "cost", which does not exist/u],
    ["It costs $24 a month and is cheaper than PotLedger. {term:price}", /the comparison/u],
    ['"It saved my class," says Ana Ruiz. {term:price}', /the quotation/u],
  ] as const) {
    const made = validated(settled(`${text}\n`));
    assert.deepEqual(rulesIn(made.report.problems), ["asset-claims"], text);
    assert.match(said(made), message);
  }
  assert.deepEqual(validated(settled("At $24 a month it costs $5 less than PotLedger at $29 per month. {term:price} {claim:c-rival-price}\n", [{ ...PRICE, text: `${PRICE.text} That is $5 less.` }])).report.problems, []);
});

test("a fact cannot pass as a decision", () => {
  for (const [text, message] of [
    ["Glaze Log is cheaper than PotLedger.", /the comparison/u], ["Customers love Glaze Log.", /the testimonial/u],
    ['Ana Ruiz says "it saved my Tuesday class".', /the quotation/u], ["Thousands of studios join.", /the comparison/u],
  ] as const) {
    const made = validated(settled(TEXT, [{ ...PRICE, text: `${PRICE.text} ${text}` }, START]));
    assert.match(said(made), /owner-terms term:price/u, text);
    assert.match(said(made), message);
    assert.deepEqual(rulesIn(against(made)), ["owner-terms"], text);
    assert.deepEqual(rulesIn(against(made, { kind: "test", settles: "c-size" })), ["owner-terms"], "a test shows the text to real people too");
  }
});

test("the reason for a decision is checked like the other reasons that the owner reads", () => {
  const made = validated(settled(TEXT, [{ ...PRICE, why: "It brings 400 studios." }, START]));
  assert.match(said(made), /owner-terms term:price The reason has the number "400"/u);
  const old = validated((draft) => {
    settled()(draft);
    draft.claims.find(({ id }) => id === "c-rival-price")!.expires = "2026-07-01";
  });
  assert.match(against(old).map(({ message }) => message).join(), /reasons rest on "c-rival-price"/u);
});

test("a changed decision needs new reviews of the texts that cite it, and of no other", () => {
  const digest = (terms: Term[]) => readWork(validated(settled(TEXT, terms)).pkg, "claims", "asset:a-post").digest;
  const unused = { id: "refund", text: "The owner refunds within 30 days.", why: "It is a small risk." };
  assert.equal(digest([PRICE, START, unused]), digest([PRICE, START]));
  assert.notEqual(digest([{ ...PRICE, text: "The price is $24 a month." }, START]), digest([PRICE, START]));
});

test("a reviewer sees the decisions, and may point to one", () => {
  const work = readWork(validated(settled()).pkg, "cfo", "asset:a-post");
  assert.match(work.evidence, /## Decisions of the owner[^]*The price is \$24 a month/u);
  assert.ok(work.ids.has("price"));
  assert.doesNotMatch(readWork(validated().pkg, "cfo", "asset:a-post").evidence, /## Decisions of the owner/u);
});

test("the published text has no markers, and shows each blank in square brackets", () => {
  assert.equal(publishable("It costs $24. {term:price} {claim:c-a}\nMail {fill: your address }, please. {term:x}"), "It costs $24.\nMail [your address], please.");
  assert.deepEqual(parseAsset("{fill:the most recent 3 links}: go. {fill:the most recent 3 links} {term:price}").blanks, ["the most recent 3 links"]);
});

test("a blank needs no claim, and one that is made by hand is refused", () => {
  assert.deepEqual(validated(settled("Join the 1st group here: {fill:the best link of the 3} {claim:c-pilot}\nWrite to {fill:your email address}.\n".replace("the 1st group", "us"))).report.problems, []);
  assert.match(said(validated(settled("Sign up here: [SIGNUP LINK]\n"))), /the blank "\[SIGNUP LINK\]", which the owner would not be told about/u);
  assert.match(said(validated(settled("What studios say: {fill:a customer quote}\n"))), /"a customer quote" asks for something that must be checked/u);
  for (const needs of ["whether a beginner can start", "yes or no, and the format of the copy", "the total length of the lessons in hours"]) {
    assert.match(said(validated(settled(`Good to know: {fill:${needs}}\n`))), /asks for something that must be checked.*leave the sentence out/u, needs);
  }
  assert.match(said(validated(settled("Sign up here: {fill:}\n"))), /marker is not written correctly/u);
  assert.deepEqual(validated(settled("[Read the forum](https://forum.example/a) first.\n\n- [x] Done\n")).report.problems, []);
});

test("the brief names every decision and every blank of the texts that go out, and nothing of a draft", () => {
  const made = validated((draft) => {
    settled(TEXT, [PRICE, START, { id: "draft-only", text: "Schools pay half.", why: "They have little money." }])(draft);
    draft.assets.push({ id: "a-old", file: "old.md", channel: "studio-forum", text: "Schools pay less. {term:draft-only} {fill:the school link}\n" });
  });
  const show = (change: Partial<Approval> = {}): string => {
    const approval = launch(made, change);
    const { brief, record } = renderBrief({ pkg: made.pkg, approval, report: validate(made.pkg, CONTEXT, approval), ranking: null });
    return `${brief}\n${record}`;
  };
  const part = show().split("## What only you can settle\n")[1]!.split("\n## ")[0]!;
  assert.match(part, /With your yes you decide this\.[^]*- `price`: The price is \$24 a month for each studio\.\n- `start`: /u);
  assert.match(show(), /## Why these decisions\n\n- `price`: It is under PotLedger, which costs \$29 per month\.\n- `start`: /u);
  assert.match(part, /- the signup link \(`a-post`\)/u);
  assert.doesNotMatch(show(), /Schools|the school link/u);
  assert.match(show(), /It states your decisions `price`, `start`\./u);
  assert.match(show({ why: { ...launch(made).why, objection: "Schools get a low price. {term:draft-only}" } }), /- `draft-only`: Schools pay half\./u);
});

test("a package that leaves nothing to the owner says so", () => {
  const made = validated();
  const approval = launch(made);
  assert.match(renderBrief({ pkg: made.pkg, approval, report: validate(made.pkg, CONTEXT, approval), ranking: null }).brief, /## What only you can settle\n\nNothing\./u);
});

test("a decision with a blank is refused, because the owner would agree to something open", () => {
  assert.throws(() => validated(settled(TEXT, [PRICE, { ...START, text: "Paid signup opens on {fill:the date}." }])), /terms\[1\]\.text: does not match/u);
  assert.match(said(validated(settled(TEXT, [PRICE, { ...START, why: "It is {fill:the link to a reason}." }]))), /owner-terms term:start The reason has the blank "the link to a reason"/u);
});

test("the words of a link count, also when its address has no quotation marks", () => {
  assert.match(said(validated(settled(`${TEXT}\n<a href=https://potledger.example/pricing>99% of studios save $10,000</a>\n`))), /asset-claims asset:a-post Line 7 has the number "99%"/u);
});
