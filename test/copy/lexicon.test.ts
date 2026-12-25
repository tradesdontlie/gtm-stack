import { readFileSync } from "node:fs";
import { ALARMS_FILE, patternOf, type Alarms } from "../../copy/evals/alarms.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { lint } from "../../copy/gates/lint.ts";
import { devicesFor, diagnostic, generative, readEntry, type Diagnostic } from "../../copy/lexicon/lexicon.ts";
import { CALIBRATION } from "./calibration.ts";

const entries = diagnostic();
const devices = generative();

test("there are fifty seeds, and none belongs to a brand", () => {
  assert.equal(entries.length + devices.length, 50);
  assert.equal(devices.filter(({ kind }) => kind === "rhetorical device").length, 12);
  assert.equal(new Set(entries.map(({ kind }) => kind)).size, 5);
});

test("the linter flags the example of every diagnostic entry and passes its counterexample", () => {
  for (const entry of entries.filter(({ detect }) => detect.type !== "reader")) {
    assert.ok(lint(entry.example, [entry]).length, `${entry.id} misses its own example`);
    assert.deepEqual(lint(entry.counterexample, [entry]).map(({ quote }) => quote), [], `${entry.id} flags its counterexample`);
  }
});

test("no counterexample and no strong device trips another entry that counts without a judge", () => {
  const strict = entries.filter(({ blocks }) => blocks);
  for (const { id, counterexample } of entries) assert.deepEqual(lint(counterexample, strict).map(({ entry }) => entry.id), [], id);
  for (const { id, example, permitted } of devices) assert.deepEqual(lint(example, strict, { voice: permitted[0]?.voice }).filter((hit) => !hit.permitted).map(({ entry }) => entry.id), [], id);
});

test("each approved calibration line passes in its own voice, and eight of them fail without the permit", () => {
  const tripped = CALIBRATION.filter(({ text }) => lint(text, entries).length > 0);
  assert.deepEqual(tripped.map(({ number }) => number), [7, 10, 12, 14, 15, 16, 17, 19]);
  for (const { voice, text } of CALIBRATION) assert.deepEqual(lint(text, entries, { voice }).filter(({ permitted }) => !permitted).map(({ entry }) => entry.id), [], voice);
});

const only = (id: string): Diagnostic[] => entries.filter((entry) => entry.id === `d-${id}`);

test("a permit has a limit, and a second voice brings only its attitude", () => {
  const twice = "It doesn't need a chart. It needs a button. It doesn't need a login. It needs a phone.";
  assert.deepEqual(lint(twice, only("negation-pivot"), { voice: "opinionated-builder" }).map(({ permitted }) => permitted), [true, false]);
  const line = "Every great restaurant has a secret.";
  assert.equal(lint(line, only("sweeping-universal"), { voice: "peer-note", second: "dry-wit" })[0]!.permitted, true);
  assert.equal(lint("Look, it works.", only("faux-candid-opener"), { voice: "peer-note", second: "kitchen-table-letter" })[0]!.permitted, false);
});

test("a customer's own words are exempt, and the same words in our mouth are not", () => {
  const said = "honestly, it gave me peace of mind";
  assert.equal(lint(`One owner wrote: "${said}."`, only("peace-of-mind"), {}, [said]).length, 0);
  assert.equal(lint(`One owner wrote: "${said}."`, only("peace-of-mind")).length, 1);
  assert.equal(lint("You get peace of mind.", only("peace-of-mind"), {}, [said]).length, 1);
});

test("curly quotes hide nothing", () => {
  assert.equal(lint("It\u2019s not just payroll. It\u2019s peace of mind.", only("negation-pivot")).length, 1);
});

test("a greeting, a signature and a list are no run of short sentences", () => {
  const triad = (text: string): number => lint(text, only("staccato-triad")).length;
  assert.equal(triad("Fast. Simple. Done."), 1);
  assert.equal(triad("No forms.\nNo calls.\nNo waiting."), 1);
  assert.equal(triad("Just reply with the number.\n\nThanks,\nAna"), 0);
  assert.equal(triad("What you get:\n\n- Hours\n- Tips\n- Taxes"), 0);
});

test("an entry with a mistake is refused", () => {
  const [entry] = only("teaser");
  const read = (more: object): Diagnostic => readEntry<Diagnostic>("diagnostic", JSON.stringify({ ...entry, ...more }), "x");
  assert.doesNotThrow(() => read({}));
  assert.throws(() => read({ severity: "awful" }), /severity/u);
  assert.throws(() => read({ detect: { type: "regex", pattern: "(((" } }), /regular expression/iu);
  assert.throws(() => read({ permitted: [{ max: 1, why: "x" }] }), /names one voice/u);
  assert.throws(() => read({ counterexample: undefined }), /counterexample/u);
});

test("a writer is offered only the devices of the voice", () => {
  assert.ok(devicesFor(devices, { voice: "peer-note" }).some(({ id }) => id === "g-one-question"));
  assert.ok(!devicesFor(devices, { voice: "peer-note" }).some(({ id }) => id === "g-borrowed-world"));
});

test("only an entry that flags no real copy may block a text by itself", () => {
  const { samples, entries: measured } = JSON.parse(readFileSync(ALARMS_FILE, "utf8")) as Alarms;
  assert.ok(samples >= 100);
  for (const entry of entries.filter(({ blocks }) => blocks)) {
    assert.deepEqual(measured[entry.id], { pattern: patternOf(entry), alarms: 0 }, `${entry.id} has to be measured again: node copy/evals/alarms.ts <samples>`);
  }
});
