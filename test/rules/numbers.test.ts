import assert from "node:assert/strict";
import { test } from "node:test";
import { sha256 } from "../../src/canonical.ts";
import type { Claim, SourceRecord } from "../../src/types.ts";
import type { Draft } from "../support/package.ts";
import { post, rulesIn, validated } from "../support/validate.ts";

/** Adds a measured claim whose quote stands in the owner's file. */
const claim = (draft: Draft, text: string, quote: string, more: Partial<Claim> = {}): void => {
  const sheet = `${draft.files["sources/facts.csv"]}${quote}\n`;
  draft.files["sources/facts.csv"] = sheet;
  (draft.sources[1] as SourceRecord).sha256 = sha256(sheet);
  draft.claims.push({ id: "c-new", text, class: "measured", date: "2026-06-01", expires: "2026-12-31", source: { file: "sources/facts.csv", quote }, ...more } as Claim);
};
const problemsOf = (change: (draft: Draft) => void): { rule: string; where: string; message: string }[] => validated(change).report.problems;

// --- A claim against its quote -------------------------------------------------

const HONEST: [name: string, text: string, quote: string][] = [
  ["a thousands separator", "The directory lists 2123 studios.", "2,123 studios across 41 states"],
  ["another way to group thousands", "The directory lists 12,000 studios.", "12 000 studios listed"],
  ["a currency word after the number", "The kiln costs $100.", "Kiln: 100 USD"],
  ["a currency spelled out", "The kiln costs €1,250.", "1250 euros for the kiln"],
  ["cents that are zero", "The kiln costs $1250.", "$1,250.00 for the kiln"],
  ["percent as a word", "4.5% of firings fail.", "4.5 percent of firings fail"],
  ["a percentage as words", "Ninety-seven percent of firings work.", "97% of firings work"],
  ["a number as words", "Two hundred and twelve people joined.", "212 people joined"],
  ["a short form for thousands", "12k people read it.", "12,000 readers"],
  ["a short form for millions", "The market is $1.1 million.", "$1,100,000 a year"],
  ["a price and its period run together", "The group plan costs $178.85 for 365 days.", "$99/182days $178.85/365days"],
  ["a range with one percent sign", "Between 20% and 30% of pots crack.", "20-30% of pots crack"],
  ["a range with one currency sign", "It costs $20 to $30.", "$20-30 a month"],
  ["a range written with a dash", "It takes 3 to 5 days.", "3\u20135 days"],
  ["a date in another form", "The fair is on 2027-03-10.", "The fair opens March 10\u201313, 2027"],
  ["a range of days", "The fair runs from March 10 to 13, 2027.", "10-13 March 2027"],
  ["the day the claim is dated", "On June 1, 2026 the page listed 41 states.", "studios across 41 states"],
  ["the unit in the head of a column", "The refund rate was 4.5%.", "month,refund_rate_percent June,4.5"],
  ["a plan name that the quote leaves out", "Plan 2 costs $29.", "$29 per month"],
  ["round the clock", "Support answers 24/7.", "Support answers around the clock"],
  ["an ordinal", "The 2nd firing is hotter.", "The second firing is hotter"],
  ["numbered points", "The page asks for two things: 1. a kiln log 2. a glaze list.", "send two things, a kiln log and a glaze list"],
  ["twice in words", "It is 3x faster.", "three times faster than by hand"],
  ["a price with its month right after it", "It costs $29.", "$29 month-to-month"],
  ["a currency on both sides", "It costs CAD 29.", "$29 CAD a month"],
  ["how often", "Post 3 times a week.", "3 posts a week"],
  ["one, which counts nothing", "One artist keeps a notebook.", "I keep a notebook"],
  ["the hour without its minutes", "Class starts at 7 PM.", "Tuesdays at 7:00 p.m. ET"],
  ["a clock of 24 hours", "Class starts at 7:30 pm.", "Tuesdays at 19:30"],
  ["an hour without its half of the day", "Class starts at 7:00.", "Tuesdays at 7 PM"],
  ["hours that share their half of the day", "Class is from 7 PM to 9 PM.", "Tuesdays, 7-9 p.m."],
  ["noon", "Doors open at 12 PM.", "open from 12:00"],
  ["an evening in words", "Class is from 7 to 9 PM.", "Tuesdays from 7 to 9 in the evening"],
  ["how a price names its month", "It costs $19 a month for each studio.", "$19/mo"],
  ["a price that is billed by the month", "It costs $19 monthly.", "$19, billed monthly"],
  ["a price per seat", "It costs $19 per seat each month.", "$19 per month"],
  ["a yearly price", "It costs $190 per year.", "$190 billed annually"],
  ["a single payment", "It costs $190 once.", "$190 for lifetime access"],
  ["a price whose quote names no period", "It costs $19 per month.", "price: $19"],
  ["the low end of a range with two currency signs", "Plans start at $10.", "$10 to $50k per year"],
  ["the low end of a range in thousands", "Plans start at $10,000.", "$10-50k per year"],
  ["both ends of a range with one currency sign", "It costs $19 or $29.", "$19-29"],
  ["a price before a dash", "29 studios pay $19.", "the price is $19 \u2014 29 studios use it"],
  ["another way to group millions", "The market is $1,250,000.", "a market of $1.250.000"],
  ["a price from a European page", "The kiln costs €1,250.", "1.250 € for the kiln"],
  ["a price under a head with its currency", "It costs $19.", "monthly price in USD: 19 per studio"],
  ["the name of a version", "The log ships in v1.0.", "ships in version 1.0"],
  ["a price beside a date", "It cost $19 a year ago.", "$19 per month"],
];
for (const [name, text, quote] of HONEST) {
  test(`a claim may differ from its quote in ${name}`, () => assert.deepEqual(problemsOf((d) => claim(d, text, quote)), []));
}

const INVENTED: [name: string, text: string, quote: string, shown: RegExp][] = [
  ["thousands for units", "12,000 studios ran it.", "12 studios ran it", /12,000/u],
  ["a short form for units", "12k studios ran it.", "12 studios ran it", /12k/u],
  ["a percentage for a count", "90% of studios renew.", "90 templates included", /90%/u],
  ["a percentage in words for a count", "Ninety percent of studios renew.", "90 templates included", /Ninety percent/u],
  ["a percentage in words that nothing shows", "Ninety-seven percent of studios renew.", "templates included", /Ninety-seven percent/u],
  ["money for a count", "It saves $90.", "90 templates included", /\$90/u],
  ["a count for money", "90 studios renew.", "templates for $90", /90/u],
  ["another currency", "It costs $29.", "29 EUR per month", /\$29/u],
  ["another dollar", "It costs $29.", "CA$29 per month", /\$29/u],
  ["a multiple for a count", "It is 10x faster.", "10 templates included", /10x/u],
  ["money for days", "It saves $30 days in.", "used for 30 days", /\$30/u],
  ["days for money", "It takes 30 days.", "$30 month-to-month", /30 days/u],
  ["another unit of time", "Setup takes 10 minutes.", "setup takes 10 hours", /10 minutes/u],
  ["a count for a day of the month", "13 studios joined.", "open until March 13", /13/u],
  ["a year", "The mine closed in 2022.", "the mine is no longer active", /2022/u],
  ["another month", "The fair is on March 10, 2027.", "10 May 2027", /March 10, 2027/u],
  ["a number in words", "Forty studios renew.", "some studios renew", /Forty/u],
  ["a number that only a plan name has", "2 studios renew.", "Plan 2 is for studios", /2/u],
  ["thousands from the other end of a range", "Plans start at $10,000.", "$10 to $50k per year", /\$10,000/u],
  ["hours from the end of a price range", "It saves 29 hours.", "$19-29", /29 hours/u],
  ["money from a currency elsewhere", "It costs $12.", "12 studios billed in USD", /\$12/u],
  ["a share from a word elsewhere", "90% of studios renew.", "90 templates, percentage of catalog", /90%/u],
  ["thousands from decimals", "It costs $2,400.", "$2.400 per month", /\$2,400/u],
  ["the other half of the day", "Class starts at 7 PM.", "Tuesdays at 7:00 a.m.", /7 PM/u],
  ["another hour", "Class starts at 7 PM.", "Tuesdays at 8:00 p.m.", /7 PM/u],
  ["a price for a year", "It costs $19 per year.", "$19 per month", /\$19 per year.*per month/u],
  ["one payment", "It costs $19 once.", "$19 a month", /\$19 once.*per month/u],
];
for (const [name, text, quote, shown] of INVENTED) {
  test(`a claim may not turn its quote into ${name}`, () => {
    const problems = problemsOf((d) => claim(d, text, quote));
    assert.deepEqual(problems.map((p) => [p.rule, p.where]), [["quote-in-source", "claim:c-new"]], JSON.stringify(problems));
    assert.match(problems[0]!.message, shown);
  });
}

// --- Copy against its claims ----------------------------------------------------

const copy = (text: string, claimed: string, quote = claimed) => problemsOf((d) => {
  claim(d, claimed, quote);
  post(d, text);
});

test("copy may say a number the way a reader expects it", () => {
  assert.deepEqual(copy("Meet us from March 10 to 13, 2027. {claim:c-new}", "The fair runs March 10\u201313, 2027."), []);
  assert.deepEqual(copy("97% of firings work. {claim:c-new}", "Ninety-seven percent of firings work."), []);
  assert.deepEqual(copy("Step 2 is easy, and we answer 24/7. On your 2nd firing, look again.", "Kilns are hot."), []);
});

test("copy may not change the size or the unit of a number", () => {
  for (const text of ["90% of studios stop losing glazes.", "It earns $90 a day.", "90k studios use it.", "Ninety percent of studios renew."]) {
    const problems = copy(`${text} {claim:c-new}`, "90 templates are included.");
    assert.deepEqual(rulesIn(problems), ["asset-claims"], text);
  }
});

test("a rank in copy needs a claim, however it is written", () => {
  for (const text of ["Ranked 1st by studios.", "The #1 kiln log."]) assert.deepEqual(rulesIn(problemsOf((d) => post(d, text))), ["asset-claims"], text);
});

test("copy may not give a price another period than all its claims do", () => {
  const month = "Glaze Log costs $19 per month.";
  for (const text of ["It costs $19 per year.", "It costs $19 for life.", "It costs $19 once, no subscription.", "It costs $19/yr.", "It costs $19 per studio per year.", "It costs $19, billed yearly.", "It costs $19 (billed yearly).", "It costs nineteen dollars a week."]) {
    const problems = copy(`${text} {claim:c-new}`, month, "price,$19");
    assert.deepEqual(rulesIn(problems), ["asset-claims"], text);
    assert.match(problems[0]!.message, /per month/u, text);
  }
  for (const text of [
    "It costs $19 a month for each studio.", "It costs $19/mo.", "Pay $19 monthly.", "Pay $19 each month.", "It costs $19 a month, billed yearly.", "It costs $19.", "Get a $19-a-month plan.",
    "Fire twice a week for $19.", "Pay $19 and fire twice a week.", "Pay $19 once you have saved a schedule.", "It cost $19 a year ago too.", "Lock in $19 a month for life.",
    "For $19 you get kiln tips every week.", "Get our $19 weekly planner.",
  ]) assert.deepEqual(copy(`${text} {claim:c-new}`, month, "price,$19"), [], text);
});

test("a price keeps its own period when a sentence holds two", () => {
  const both = "Glaze Log costs $19 per month or $190 per year.";
  for (const text of ["Pay $19 a month or $190 a year.", "Pay $190 yearly ($19 monthly)."]) assert.deepEqual(copy(`${text} {claim:c-new}`, both), [], text);
  assert.match(copy("Pay $19 a year or $190 a month. {claim:c-new}", both)[0]!.message, /\$19 a year.*\$190 a month/u);
  const two = (text: string) => problemsOf((d) => {
    claim(d, "A setup costs $19.", "setup,$19");
    post(d, text);
  });
  assert.deepEqual(two("It is $19 once for the setup, and $19 per month. {claim:c-price} {claim:c-new}"), [], "one of the claims names no period");
});

// --- A conclusion against what it rests on ------------------------------------------

const concluded = (text: string, reasoning: string) => problemsOf((d) => void d.claims.push({
  id: "c-sum", class: "inferred", text, date: "2026-06-01", expires: "2026-12-31", basis: ["c-pilot", "c-cheaper"], reasoning,
}));

test("a conclusion may only say numbers that its claims or its reasoning have", () => {
  for (const [text, reasoning, shown] of [
    ["97% of studios double their income.", "Studios lose cards, so they lose income.", /97%/u], ["Studios save $400 a year.", "They lose fewer cards.", /\$400/u],
    ["400 studios will come.", "Many exist.", /400/u], ["Studios work 3x faster.", "No cards to sort.", /3x/u], ["Studios save $10 a year.", "The price is lower.", /\$10 a year.*per month/u],
  ] as const) {
    const problems = concluded(text, reasoning);
    assert.deepEqual(problems.map((p) => [p.rule, p.where]), [["claim-strength", "claim:c-sum"]], text);
    assert.match(problems[0]!.message, shown);
    assert.match(problems[0]!.message, /reasoning/u, "it says where the sum goes");
  }
  for (const [text, reasoning] of [
    ["The 12 studios of the pilot save $10 each.", "They pay less."], ["The pilot studios save $29 minus $19 a month.", "These are the prices below."], ["Studios save $120 a year.", "12 months times $10 is $120."],
    ["24% of studios answered.", "40 / 165 = 0.242"], ["Studios can start in July 2026, in two weeks.", "The page is ready."],
  ] as const) assert.deepEqual(concluded(text, reasoning), [], text);
});

// --- A layer's answers against their claims ---------------------------------------

const answer = (value: string, claims: string[], change: (draft: Draft) => void = () => {}) => problemsOf((d) => {
  change(d);
  d.fields.learning.changeOurMind = { value, claims };
});
const goal = (d: Draft): void => {
  claim(d, "The goal is 40 paying studios.", "Goal: 40 paying studios");
  d.claims.push({ id: "c-share", class: "inferred", text: "The goal is 24% of the 165 studios on the first list.", date: "2026-06-01", expires: "2026-12-31", basis: ["c-new"], reasoning: "40 / 165 = 0.242, so 125 studios would say no." });
};

const FINE: [name: string, value: string, claims: string[]][] = [
  ["a share that its conclusion states", "The goal is 24% of the first list.", ["c-share"]],
  ["a number under its conclusion", "We need 40 studios, which is 24% of 165.", ["c-share"]],
  ["a number from the reasoning", "125 studios may say no.", ["c-share"]],
  ["a threshold of the metrics", "Fewer than 15% activated after 14 days, against a target of 40%.", ["c-pilot"]],
  ["a day, a year and a time in the plan", "First the forum on 2026-07-10 at 9:30, then the fair on March 10 to 13, 2027.", ["c-pilot"]],
  ["a season of an old article", "An article from late 2018 says the same, and the 2027 fair is next.", ["c-pilot"]],
  ["a name, an ordinal and a figure of speech", "Plan 2, on the 1st day, with help 24/7.", ["c-pilot"]],
  ["points in a list", "1. A post in the forum. 2. A letter to the 12 studios. 3. The fair.", ["c-pilot"]],
  ["a small number in words", "Two things: fewer posts, or three bad weeks.", ["c-pilot"]],
];
for (const [name, value, claims] of FINE) {
  test(`a layer may answer with ${name}`, () => assert.deepEqual(answer(value, claims, goal), []));
}

test("a layer may not answer with a number that none of its claims has", () => {
  for (const [value, shown] of [
    ["$199 per month, billed yearly.", /\$199/u], ["4 million studios.", /4 million/u], ["19% of studios.", /19%/u], ["Ninety percent stay.", /Ninety percent/u],
    ["$19 per year.", /\$19 per year.*per month/u], ["In March 12 thousand studios asked.", /12 thousand/u], ["Two percent leave.", /Two percent/u], ["2000 studios asked.", /2000/u],
  ] as const) {
    const problems = answer(value, ["c-price"]);
    assert.deepEqual(problems.map((p) => [p.rule, p.where]), [["layer-claims", "layer:learning.changeOurMind"]], value);
    assert.match(problems[0]!.message, shown);
    assert.match(problems[0]!.message, /inferred claim/u, "it says what to do with a sum");
  }
});

test("a threshold proves a number in the plan, and never one about the buyers of today", () => {
  const says = (layer: "icp" | "learning", key: string, value: string) => problemsOf((d) => {
    Object.assign(d.metrics.metrics[0]!, { unit: "count", target: 80, kill: 50 });
    d.fields[layer][key] = { value, claims: ["c-pilot"] };
  }).map((p) => p.where);
  assert.deepEqual(says("learning", "changeOurMind", "We stop if fewer than 80 activate."), []);
  assert.deepEqual(says("learning", "changeOurMind", "We stop if fewer than 8,000 activate."), ["layer:learning.changeOurMind"], "it proves its own size");
  assert.deepEqual(says("learning", "changeOurMind", "We stop if fewer than 80% activate."), ["layer:learning.changeOurMind"], "a count is no percentage");
  assert.deepEqual(says("learning", "changeOurMind", "We stop after 14 days with fewer than 50."), []);
  const earned = (value: string) => problemsOf((d) => {
    Object.assign(d.metrics.metrics[0]!, { unit: "money", target: 80, kill: 50 });
    d.fields.learning.changeOurMind = { value, claims: ["c-pilot"] };
  }).length;
  assert.deepEqual(["We stop below $50 a studio.", "We stop below 50% of studios."].map(earned), [0, 1]);
  assert.ok(says("icp", "buyer", "Studio owners: 80 studios use it.").includes("layer:icp.buyer"));
  const price = (value: string, metric: object) => problemsOf((d) => {
    Object.assign(d.metrics.metrics[0]!, metric);
    d.fields.monetization.price = { value, claims: ["c-price"] };
  }).filter((p) => p.rule === "layer-claims").length;
  const revenue = { unit: "money", target: 199, kill: 50 };
  assert.equal(price("$199 per month.", revenue), 1, "a goal is no price");
  assert.equal(price("$199 per month.", { numerator: "Studios that pay $199" }), 1);
  assert.equal(price("$19 per month, if 40% activate within 14 days.", {}), 0);
});

test("the price of one layer cannot differ from its claim, so it cannot differ from the copy unseen", () => {
  const { report } = validated((d) => void (d.fields.monetization.price = { value: "$199 per month, billed yearly.", claims: ["c-price"] }));
  assert.ok(report.problems.some((p) => p.rule === "layer-claims" && p.where === "layer:monetization.price"));
  assert.equal(report.gates.monetization.result, "fail");
  assert.deepEqual(validated((d) => void (d.fields.monetization.price = { value: "$19 per month.", claims: ["c-price"] })).report.problems, []);
});
