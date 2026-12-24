import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { sha256 } from "../../src/canonical.ts";
import { readChannelRules } from "../../src/channel-rules.ts";
import type { Claim } from "../../src/types.ts";
import { CONTEXT, FORUM, rulesIn, post, validated } from "../support/validate.ts";
import type { Draft } from "../support/package.ts";

/** A page that says what studio owners trust, and a word that only holds "love". */
const withTrust = (d: Draft): void => {
  d.files["sources/facts.csv"] += "survey,9 of 12 owners trust paper cards more than a phone\nsurvey,9 of 12 owners said that paper is hard\nsafety,wear a glove near the kiln\n";
  d.sources[1] = { ...d.sources[1]!, sha256: sha256(d.files["sources/facts.csv"]!) } as Draft["sources"][number];
  d.claims.push({ ...d.claims.find((c) => c.id === "c-pilot")!, id: "c-said", text: "Owners find paper hard.", source: { file: "sources/facts.csv", quote: "survey,9 of 12 owners said that paper is hard" } } as Claim);
  d.claims.push({ ...d.claims.find((c) => c.id === "c-pilot")!, id: "c-glove", text: "Wear a glove near the kiln.", source: { file: "sources/facts.csv", quote: "wear a glove near the kiln" } } as Claim);
  d.claims.push({ ...d.claims.find((c) => c.id === "c-pilot")!, id: "c-trust", text: "9 of 12 owners trust paper more.", source: { file: "sources/facts.csv", quote: "9 of 12 owners trust paper cards more than a phone" } } as Claim);
};

const accepted: [name: string, text: string][] = [
  ["no claim at all", "Stop losing glaze cards. Glaze Log exports your kiln schedules."],
  ["a number its claim has", "It costs $19 per month. {claim:c-price}"],
  ["a price at the end of a sentence", "PotLedger costs $29. {claim:c-rival-price}"],
  ["a number written as a word", "Twelve studios ran the pilot. {claim:c-pilot}"],
  ["two claims in one sentence", "It costs $19, and PotLedger costs $29. {claim:c-price} {claim:c-rival-price}"],
  ["a comparison with a claim", "It is cheaper than PotLedger. {claim:c-cheaper}"],
  ["a numbered list", "1. Save a schedule.\n2. Fire the kiln.\n3. Write it down."],
  ["a link with a number in its address", "Read [the guide](https://glazelog.example/2026/7-best-kilns)."],
  ["a common phrase that compares nothing", "Learn more about kilns. Use cards rather than paper."],
  ["a name with a digit in it", "Glaze Log is a B2B tool that exports MP3 notes."],
  ["a version and the small numbers of an instruction", "Now in v1.0. A zero-config log. Start from zero, and cancel in two clicks. Three steps, and 5 ways to use it."],
  ["what customers say, when the quote says who said it", "Owners say that paper is hard. {claim:c-said}"],
  ["two quoted words", 'Press "save schedule" to start.'],
  ["a quotation from a page", 'One review says: "We still track glazes on paper cards". {claim:c-paper}'],
  ["part of a quotation", 'It "saved my Tuesday class", says Ana Ruiz. {claim:c-ana}'],
  ["a quotation in bold, credited on the next line", '“Glaze Log **saved** my Tuesday class.”\n— Ana Ruiz {claim:c-ana}'],
  ["a quotation credited after an empty line", '"Glaze Log saved my Tuesday class."\n\n— Ana Ruiz {claim:c-ana}'],
  ["common words that compare nothing", "At most, wait a day. We say hello. It says so on the kiln."],
  ["what a rival says about itself", "PotLedger says it costs $29. {claim:c-rival-price}"],
  ["praise from the person whose words we have", "Ana Ruiz recommends Glaze Log. {claim:c-ana}"],
  ["praise from customers, with one of them behind it", "Our customers love it. {claim:c-ana}"],
  ["praise from customers at the start of a sentence", "Customers love it. {claim:c-ana}"],
  ["praise from a group that a page shows", "Potters say it, and studio owners trust paper cards. {claim:c-trust}"],
  ["what the product itself does", "Glaze Log recommends a test tile. {claim:c-export}"],
  ["nobody who praises", "Nobody loves a lost card. {claim:c-paper}"],
  ["what a person of a testimonial did, with their claim", "Ana Ruiz is thrilled with Glaze Log. {claim:c-ana}"],
  ["the name alone, as a caption", "![Ana Ruiz](https://pots.example/ana.png)"],
  ["a name that the package does not know", "Bo Chen drew the pictures."],
  ["a first name, which may be somebody else's", "Ana is a common name."],
  ["a block quote", "> Glaze Log saved my Tuesday class.\n> - Ana {claim:c-ana}"],
];
for (const [name, text] of accepted) {
  test(`accepted in an asset: ${name}`, () => {
    const { report } = validated((d) => {
      withTrust(d);
      post(d, text);
    });
    assert.deepEqual(report.problems, []);
  });
}

const refused: [name: string, text: string, message: RegExp][] = [
  ["a number without a marker", "It costs $19 per month.", /Line 1.*\$19/u],
  ["a number whose marker belongs to the next sentence", "12 studios ran it. It is on the forum. {claim:c-pilot}", /Line 1.*12/u],
  ["a number its claim does not have", "It costs $18 per month. {claim:c-price}", /\$18/u],
  ["a price at the end of a sentence that its claim does not have", "Stop.\n\nPotLedger costs $29.50. {claim:c-rival-price}", /Line 3.*\$29\.50/u],
  ["a percentage backed by a dollar amount", "It costs 10% less. {claim:c-cheaper}", /10%/u],
  ["thousands backed by a dozen", "12k studios ran the pilot. {claim:c-pilot}", /12k/u],
  ["a number written as a word", "Forty studios ran the pilot. {claim:c-pilot}", /Forty/u],
  ["a comparison without a marker", "Glaze Log is easier than paper.", /easier/u],
  ["a superlative in a heading", "# The best kiln log\n\nIt costs $19. {claim:c-price}", /Line 1.*best/u],
  ["a superlative after a marked sentence", "It costs $19. {claim:c-price} Nothing is faster.", /faster/u],
  ["a testimonial without a marker or quotation marks", "Our customers love it.", /customers love/u],
  ["a one-word testimonial without a marker", '"Brilliant!" - Ana Ruiz', /Ana Ruiz/u],
  ["praise at the start of a sentence", "Trusted by potters everywhere.", /Trusted by/u],
  ["a dozen", "It saves a dozen hours.", /dozen/u],
  ["a superlative after a marker inside a quotation", '"Glaze Log saved my Tuesday class. {claim:c-ana}" Best tool in town.', /Best/u],
  ["a quotation without a marker", 'They say "it saved my whole week".', /quot/iu],
  ["three quoted words without a marker", 'It is "never lost again".', /never lost again/u],
  ["a testimonial cited next to words from a page", '"We still track glazes on paper cards." Ana Ruiz {claim:c-paper} {claim:c-ana}', /word for word/u],
  ["a quotation that was changed", '"Glaze Log saved my Monday class." Ana Ruiz {claim:c-ana}', /word for word/u],
  ["a quotation with single marks that was changed", "'Glaze Log saved my Monday class.' Ana Ruiz {claim:c-ana}", /word for word/u],
  ["a quotation that cites a claim without a quote", '"Glaze Log costs $10 less per month than PotLedger" {claim:c-cheaper}', /word for word/u],
  ["a person's name put to words from a page", '"We still track glazes on paper cards." Ana Ruiz {claim:c-paper}', /testimonial/u],
  ["a speaker before words from a page", 'Ana Ruiz says: "We still track glazes on paper cards" {claim:c-paper}', /testimonial/u],
  ...["\n\n— Ana Ruiz", "\n- Ana Ruiz", "\nAna Ruiz, studio owner", " — Ana Ruiz"].map((credit): [string, string, RegExp] =>
    [`a person's name placed after the marker: ${JSON.stringify(credit)}`, `"We still track glazes on paper cards." {claim:c-paper}${credit}`, /testimonial/u]),
  ["a person's name under a block quote from a page", "> We still track glazes on paper cards. {claim:c-paper}\n\n— Ana Ruiz", /testimonial/u],
  ["a testimonial credited to somebody else", '"Glaze Log saved my Tuesday class." Bo Chen {claim:c-ana}', /Bo Chen.*Ana Ruiz/u],
  ["praise by a named person that no claim holds", "Ana Ruiz swears by Glaze Log. {claim:c-export}", /Ana Ruiz swears by.*testimonial/u],
  ["indirect praise by a named person that no claim holds", "Bo Chen says it saved a whole kiln. {claim:c-export}", /Bo Chen says.*testimonial/u],
  ["praise by somebody else than the person of the testimonial", "Bo Chen recommends Glaze Log. {claim:c-ana}", /Bo Chen.*Ana Ruiz/u],
  ["praise by a named person in the past", "Bo Chen loved it. {claim:c-pilot}", /Bo Chen loved.*testimonial/u],
  ["praise by a studio", "Trusted by Mud Club and others. {claim:c-pilot}", /Mud Club.*testimonial/u],
  ["praise by customers that no claim holds", "Customers love it. {claim:c-export}", /Customers love.*testimonial/u],
  ["what customers say, with a claim about the product", "Customers say Glaze Log saved their week! {claim:c-export}", /Customers say.*testimonial/u],
  ["praise by a person with their role in between", "Ana Ruiz, our first customer, swears by Glaze Log.", /Ana Ruiz/u],
  ["none of something, in digits", "We had 0 refunds.", /0/u],
  ["a count of people, however small", "Two studios switched.", /Two/u],
  ["trust where the claim counts studios", "Trusted by 12 studios. {claim:c-pilot}", /Trusted by.*used by/u],
  ["praise by customers, with only a glove in the quote", "Our customers love it. {claim:c-glove}", /customers love.*testimonial/u],
  ["a pronoun that praises", "She swears by it. {claim:c-export}", /She swears by.*testimonial/u],
  ...["Ana Ruiz calls Glaze Log life-changing.", "Ana Ruiz is thrilled with Glaze Log.", "Glaze Log doubled the bookings of **Ana Ruiz**."].map((text): [string, string, RegExp] =>
    [`a person of a testimonial without a marker: ${text}`, text, /Ana Ruiz.*\{claim:c-ana\}/u]),
  ["a person of a testimonial with a claim about something else", "Ana Ruiz is thrilled with Glaze Log. {claim:c-export}", /Ana Ruiz.*\{claim:c-ana\}/u],
  ["a claim that does not exist", "It costs $19. {claim:c-prise}", /"c-prise"/u],
  ["two claims in one marker", "It costs $19. {claim:c-price,c-cost}", /"c-price,c-cost"/u],
  ["a broken marker", "Kilns are ready. {claims: c-price}", /marker/u],
  ["a guess", "Many studios would consider this. {claim:c-size}", /guess/u],
];
for (const [name, text, message] of refused) {
  test(`refused in an asset: ${name}`, () => {
    const { report } = validated((d) => {
      withTrust(d);
      post(d, text);
    });
    assert.deepEqual(rulesIn(report.problems), ["asset-claims"], JSON.stringify(report.problems, null, 1));
    assert.ok(report.problems.every((p) => p.where === "asset:a-post"));
    assert.match(report.problems.map((p) => p.message).join("\n"), message);
    assert.notDeepEqual(report.blocks.test, [], "a test reaches real people too");
  });
}

// --- Text that a rule asks for --------------------------------------------------

const ROOT = join(import.meta.dirname, "../..");
const rulesOf = (path: string) => readChannelRules(join(ROOT, path)).rules;
const STRICT = { ...CONTEXT, channels: new Map([["studio-forum", { ...FORUM, rules: [...rulesOf("channels/email.json"), ...rulesOf("niches/trading-education/rules.json")] }]]) };
const FOOT = "Unsubscribe at any time.\nPostal address: PO Box 7\nFutures trading has a risk of loss.";
const mail = (text: string) => validated((d) => post(d, `${text}\n\n${FOOT}`), STRICT).report.problems;
const STATEMENT = "These results are based on simulated or hypothetical performance results that have certain inherent limitations. Unlike the results shown in an actual performance record, these results do not represent actual trading. Also, because these trades have not actually been executed, these results may have under-or over-compensated for the impact, if any, of certain market factors, such as lack of liquidity. Simulated or hypothetical trading programs in general are also subject to the fact that they are designed with the benefit of hindsight. No representation is being made that any account will or is likely to achieve profits or losses similar to these being shown.";

test("text that a rule asks for needs no claim", () => {
  for (const text of [
    "Glaze Log Inc., 420 Market St, San Francisco, CA 94105", "PO Box 123, Austin, TX 78701", "Glaze Log\n12 Kiln Road, Suite 5\nSalem, OR 97301-1234", "120 W 42nd St., New York, NY 10036, USA",
    "You can lose more than your initial deposit.", "You can lose more money than you deposit.", STATEMENT, STATEMENT.toUpperCase(), `> ${STATEMENT}`, `**Note:** ${STATEMENT}`,
  ]) assert.deepEqual(mail(text), [], text);
});

test("a price or a promise cannot hide in text that a rule asks for", () => {
  for (const [text, shown] of [
    ["Only $19 a year, Salem, OR 97301", /\$19/u], ["97 percent of studios on Market St, Salem, OR 97301", /97/u], ["Join 420 studios on Market St, San Francisco, CA 94105", /420/u],
    ["12 Kiln Road, the best log in town, OR 97301", /best/u], ["Used by pros, in 20000 studios", /20000/u], ["PO Box 123, 40 studios", /40/u], ["You can lose 90 percent less money.", /90/u],
    ["Unlike PotLedger, we export.", /Unlike/u], ["You can lose more money than with PotLedger.", /than/u], [`${STATEMENT} It is the best log.`, /best/u], [`We made 14% a year. ${STATEMENT}`, /14%/u],
  ] as const) {
    const problems = mail(text);
    assert.deepEqual(rulesIn(problems), ["asset-claims"], text);
    assert.match(problems[0]!.message, shown);
  }
});

test("a testimonial keeps its words, also when a rule asks for some of them", () => {
  const { report } = validated((d) => {
    const ana = d.claims.find((c) => c.id === "c-ana") as Extract<Claim, { class: "measured" }>;
    d.files["sources/facts.csv"] += "I know the risk of loss now.\n";
    d.sources[1] = { ...d.sources[1]!, sha256: sha256(d.files["sources/facts.csv"]!) } as Draft["sources"][number];
    d.claims.push({ ...ana, id: "c-risk", text: "Ana knows the risk.", source: { ...ana.source, quote: "I know the risk of loss now." } });
    post(d, `"I know the risk of loss now." Ana Ruiz {claim:c-risk}\n\n${FOOT}`);
  }, STRICT);
  assert.deepEqual(report.problems, []);
});

test("one mistake about a person is named once", () => {
  const { report } = validated((d) => post(d, "Ana Ruiz swears by Glaze Log. {claim:c-export}"));
  assert.equal(report.problems.length, 1);
});

test("copy may name a person when a cited claim is about them", () => {
  const { report } = validated((d) => {
    d.claims.push({ ...d.claims.find((c) => c.id === "c-pilot")!, id: "c-visit", text: "Ana Ruiz ran the pilot." } as Claim);
    post(d, "Ana Ruiz ran the pilot. {claim:c-visit}");
  });
  assert.deepEqual(report.problems, []);
});

test("a testimonial that is not measured is refused", () => {
  const { report } = validated((d: Draft) => {
    const { source: _, ...ana } = d.claims.find((c) => c.id === "c-ana") as Extract<Claim, { class: "measured" }>;
    d.claims[d.claims.findIndex((c) => c.id === "c-ana")] = { ...ana, class: "inferred", basis: ["c-pilot"], reasoning: "It fits." };
    post(d, "Kilns are ready. {claim:c-ana}");
  });
  assert.deepEqual(rulesIn(report.problems), ["asset-claims", "layer-order"]);
  assert.ok(report.problems.some((p) => p.where === "claim:c-ana"));
});

test("an asset whose file is missing or is not text is refused", () => {
  const missing = validated((d) => void (d.finish = (r) => void r.assets.push({ ...r.assets[0]!, id: "a-gone", file: "gone.md" }))).report;
  assert.deepEqual(missing.problems.map((p) => [p.rule, p.where]), [["asset-claims", "asset:a-gone"]]);
});

test("weak points name what the copy leans on, once each", () => {
  const { report } = validated((d) => post(d, 'Cheaper than PotLedger. {claim:c-cheaper}\nIt is cheaper than PotLedger. {claim:c-cheaper}\n"Glaze Log saved my Tuesday class." Ana {claim:c-ana}'));
  assert.deepEqual(report.problems, []);
  assert.deepEqual(report.weak.map((w) => w.id.replace(/@.*/u, "")).sort(), ["guess:c-size", "inferred:c-cheaper", "supplied:sources/facts.csv", "testimonial:c-ana", "zero-cost:b-forum"]);
});
