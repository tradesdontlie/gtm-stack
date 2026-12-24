import assert from "node:assert/strict";
import { test } from "node:test";
import { parseAsset, publishable } from "../../src/asset-text.ts";

const sentences = (text: string): string[] => parseAsset(text).sentences.map((s) => s.text);
const cited = (text: string): [string, string[]][] => parseAsset(text).sentences.map((s) => [s.text, s.claims]);

test("a marker belongs to the sentence it is in or directly after, and to no other", () => {
  assert.deepEqual(cited("Stop losing cards. It costs $19 per month. {claim:c-price} Best tool in town."), [
    ["Stop losing cards.", []],
    ["It costs $19 per month.", ["c-price"]],
    ["Best tool in town.", []],
  ]);
  assert.deepEqual(cited("It costs $19 {claim:c-price} and exports schedules {claim:c-export}."), [
    ["It costs $19 and exports schedules.", ["c-price", "c-export"]],
  ]);
  assert.deepEqual(cited("It costs $19.{claim:c-price}Best tool in town."), [["It costs $19.", ["c-price"]], ["Best tool in town.", []]]);
  assert.deepEqual(parseAsset("A. {claim:c-b}\nB. {claim:c-a} {claim:c-b}").claims, ["c-b", "c-a"]);
});

test("a sentence does not end at a decimal, a price, an abbreviation or an initial", () => {
  for (const one of [
    "One studio costs $2.40 per month.",
    "Version 1.0 exports schedules.",
    "Glaze Log vs. PotLedger: no contest.",
    "Use it for tests, e.g. new glazes.",
    "It takes approx. 12 minutes.",
    "Our pick is No. 1 for schedules.",
    "Ask Dr. Ruiz or A. Chen about it.",
    "Open until 5 p.m. on Fridays.",
    "Every Tuesday at 7:00 p.m. ET for 60 minutes.",
    "Doors open at 9a.m. Eastern time.",
    "See glazelog.example for more.",
  ]) assert.deepEqual(sentences(one), [one]);
});

test("a sentence ends at a price, and at an abbreviation that closes it", () => {
  assert.deepEqual(sentences("It costs $19. PotLedger costs $29. Choose!"), ["It costs $19.", "PotLedger costs $29.", "Choose!"]);
  assert.deepEqual(sentences("Track clay, slips, etc. Glaze Log does it all."), ["Track clay, slips, etc.", "Glaze Log does it all."]);
  assert.deepEqual(sentences("Is it hard? No. It takes minutes."), ["Is it hard?", "No.", "It takes minutes."]);
  assert.deepEqual(sentences("it costs $19. best tool in town."), ["it costs $19.", "best tool in town."]);
});

test("every line, list item, heading and table row stands alone", () => {
  assert.deepEqual(cited("# Glaze Log\nPrice: $19 {claim:c-price}\nBest in town\n\n1. Fire\n2. Glaze\n\n| Glaze Log | $19 {claim:c-price} |\n| --- | --- |"), [
    ["Glaze Log", []],
    ["Price: $19", ["c-price"]],
    ["Best in town", []],
    ["Fire", []],
    ["Glaze", []],
    ["Glaze Log $19", ["c-price"]],
  ]);
  assert.deepEqual(sentences("<p>It costs $19</p><p>Best <b>in town</b></p>"), ["It costs $19", "Best in town"]);
});

test("a sentence that is only wrapped onto the next line stays whole, and keeps its first line number", () => {
  assert.deepEqual(parseAsset("Hello.\n\nGlaze Log costs $19\nper month. {claim:c-price}").sentences, [
    { text: "Hello.", claims: [], terms: [], line: 1 },
    { text: "Glaze Log costs $19 per month.", claims: ["c-price"], terms: [], line: 3 },
  ]);
});

test("a list number is dropped only when it counts a list", () => {
  assert.deepEqual(sentences("1. Fire\n2. Glaze\n3) Sell"), ["Fire", "Glaze", "Sell"]);
  assert.deepEqual(sentences("500. That is how many studios use it."), ["500.", "That is how many studios use it."]);
});

test("a link shows its words, not its address", () => {
  assert.deepEqual(sentences("See [the pricing page](https://glazelog.example/2026/19-best-tools). Next."), ["See the pricing page.", "Next."]);
  assert.deepEqual(sentences("Go to https://glazelog.example/2026/best. Next."), ["Go to (link).", "Next."]);
  assert.deepEqual(sentences("![Rated 4.9 stars](stars.png)"), ["Rated 4.9 stars"]);
  assert.deepEqual(sentences('<img src="a.png" alt="Rated 4.9 stars">'), ["Rated 4.9 stars"]);
});

test("a quotation stays in one sentence with the person it is credited to", () => {
  const whole = '"It saved my class. I never lost a card." Ana Ruiz';
  assert.deepEqual(cited(`${whole} {claim:c-ana}`), [[whole, ["c-ana"]]]);
  assert.deepEqual(cited('“It saved my class.”\n— Ana Ruiz, studio owner {claim:c-ana}'), [['"It saved my class." - Ana Ruiz, studio owner', ["c-ana"]]]);
  assert.deepEqual(cited('"It saved my class!" says Ana Ruiz. {claim:c-ana}'), [['"It saved my class!" says Ana Ruiz.', ["c-ana"]]]);
  assert.deepEqual(cited('"It saved my class." {claim:c-paper} - Ana Ruiz'), [['"It saved my class." - Ana Ruiz', ["c-paper"]]]);
  assert.deepEqual(cited('"It saved my class." {claim:c-ana} Best tool in town.'), [['"It saved my class."', ["c-ana"]], ["Best tool in town.", []]]);
  assert.deepEqual(cited('"It saved my class." The best tool. {claim:c-ana}'), [['"It saved my class."', []], ["The best tool.", ["c-ana"]]]);
});

test("an inch mark is not a quotation mark", () => {
  assert.deepEqual(sentences('Shelves of 12" fit. Shelves of 14" fit.'), ['Shelves of 12" fit.', 'Shelves of 14" fit.']);
});

test("a block quote reads as a quotation", () => {
  assert.deepEqual(cited("> It saved my class.\n> I never lost a card.\n> - Ana Ruiz {claim:c-ana}"), [
    ['"It saved my class. I never lost a card." - Ana Ruiz', ["c-ana"]],
  ]);
});

test("the text to publish has no markers and is otherwise unchanged", () => {
  assert.equal(
    publishable("{claim:c-a} Glaze Log\n\n- $19 {claim:c-price}{claim:c-b} per month. {claim:c-price}\n- Kilns {claim:c-a}, clay.  \n| $2 {claim:c-a} |\n\"Yes. {claim:c-a}\"\nEnd. {claim:c-a} \"Go\" {claim:c-a}  \n"),
    "Glaze Log\n\n- $19 per month.\n- Kilns, clay.  \n| $2 |\n\"Yes.\"\nEnd. \"Go\"  \n",
  );
  const plain = "No markers  here.\r\n\tNot one {thing}.\r\n";
  assert.equal(publishable(plain), plain);
});
