import assert from "node:assert/strict";
import { test } from "node:test";
import { applyFixes, draftPacket, needsRuling, OWN_WAY, PICKED, pickPacket, readColdReading, readPick, readRulings, tell, type Desk, withAgreement, withDoubts, withoutRepeats } from "../../copy/gates/review.ts";
import { numbered } from "../../copy/gates/exact.ts";
import { follows, numbersIn } from "../../copy/gates/sums.ts";
import { diagnostic, generative } from "../../copy/lexicon/lexicon.ts";
import { styles } from "../../copy/styles/style.ts";
import { finding, plan, request } from "./support.ts";
import { voice } from "./voices.ts";

const planned = plan({ angles: [{ idea: OWN_WAY, chance: 1 }, ...plan().angles] });
const desk: Desk = { request: request(), plan: planned, style: styles().get("sales-email")!, voice: voice({ moves: [{ name: "Own doubt", how: "Admit one." }], never: ["Never shouts."], limits: { question: "never" } }), diagnostic: diagnostic(), generative: generative() };

test("a first draft hears what a copywriter would ask for, and nothing that it could tick off", () => {
  const { prompt } = draftPacket(desk, "Idea 3");
  for (const wanted of [desk.request.reader, "start the free trial", "It never stops being Thursday.", desk.request.facts[0]!.text, desk.voice.summary, "no questions outside headings", "Idea 3"]) assert.ok(prompt.includes(wanted), wanted);
  for (const kept of [...planned.criteria, planned.promise, ...desk.style.structure, "Own doubt", "Never shouts.", ...desk.generative.map(({ name }) => name)]) assert.ok(!prompt.includes(kept), kept);
  assert.ok(!draftPacket(desk, OWN_WAY).prompt.includes("way in"), "one writer hears of no angle");
  assert.ok(draftPacket(desk, "Idea 3", desk.generative[0]).prompt.includes(desk.generative[0]!.name), "a device goes in where someone asks for it");
});

test("one writer always finds their own way in, and the judge picks the angles of the others", () => {
  assert.ok(!pickPacket(desk).prompt.includes(OWN_WAY));
  assert.deepEqual(readPick("[2, 4, 5, 7, 9]", planned), [0, 1, 3, 4, 6, 8]);
  for (const wrong of ["[1, 2, 3, 4, 5]", "[2, 3, 4, 5]", "[2, 2, 3, 4, 5]", "[2, 3, 4, 5, 10]", '{"a":1}']) assert.throws(() => readPick(wrong, planned), new RegExp(`did not pick ${PICKED} angles`, "u"), wrong);
});

test("two findings are one defect only when nothing gets lost", () => {
  const quotes = (...given: Parameters<typeof finding>[0][]): string[] => withoutRepeats(given.map(finding)).map(({ quote, severity }) => `${severity} ${quote}`);
  assert.deepEqual(quotes({ quote: "It saves time." }, { quote: "saves time" }), ["major It saves time."]);
  assert.deepEqual(quotes({ quote: "It saves time.", severity: "minor" }, { quote: "saves time", severity: "blocker" }), ["blocker saves time"], "the more serious one stays");
  assert.deepEqual(quotes({ gate: "veracity", quote: "$1,188" }, { gate: "veracity", quote: "$1,188, the lowest price of all" }), ["major $1,188", "major $1,188, the lowest price of all"], "a figure hides no second false statement");
  assert.deepEqual(quotes({ gate: "veracity", quote: "Nobody else does this." }, { gate: "veracity", quote: "nobody else does this" }), ["major Nobody else does this."]);
  assert.deepEqual(quotes({ quote: "It saves time." }, { gate: "voice", quote: "It saves time." }).length, 2, "each gate speaks for itself");
  assert.deepEqual(quotes({ quote: "", defect: "Too long." }, { quote: "", defect: "Another reason." }).length, 2);
  const [one, ...none] = withoutRepeats([finding({ gate: "veracity", quote: "It fixed our taxes.", ruling: "unclear" }), finding({ gate: "veracity", quote: "It fixed our taxes.", ruling: "upheld" })]);
  assert.deepEqual([one!.ruling, none.length], ["upheld", 0], "a doubt of the code takes nothing back from what a reviewer found");
});

test("a sentence cannot be cleared while a figure in it stands on nothing", () => {
  const figure = finding({ gate: "veracity", quote: "$1,188", from: "program", ruling: "unclear", sum: "", severity: "blocker" });
  const claim = finding({ gate: "veracity", quote: "You save $1,188 a year.", ruling: "upheld" });
  const other = finding({ gate: "veracity", quote: "Nobody else does this.", ruling: "upheld" });
  const doubted = withDoubts([figure, claim, other]);
  assert.deepEqual(doubted.map(needsRuling), [true, true, false], "only the sentence with the figure in it is asked about again");
  const asked = request({ facts: [{ id: "F1", text: "It costs $99 a month.", source: "site" }] });
  const texts = doubted.slice(0, 2).map((each) => ({ ...each, text: "T1" }));
  const rule = (sum: string): string[] => readRulings(JSON.stringify([{ n: 0, ruling: "dismissed", sum }, { n: 1, ruling: "dismissed" }]), texts, asked).map(({ ruling }) => ruling);
  assert.deepEqual(rule("99*12"), ["dismissed", "dismissed"]);
  assert.deepEqual(rule("100*12"), ["upheld", "upheld"]);
  const elsewhere = [texts[0]!, { ...texts[1]!, text: "T2" }];
  assert.deepEqual(readRulings('[{"n":0,"ruling":"upheld"},{"n":1,"ruling":"dismissed"}]', elsewhere, asked).map(({ ruling }) => ruling), ["upheld", "dismissed"], "another text answers for itself");
});

test("a sum needs a number of the same kind from the material", () => {
  const known = numbersIn(["It costs $49 a month.", "It takes 14 days.", "Filled 38 of 40 shifts."]);
  assert.ok(follows("$588", "49*12", known));
  assert.ok(!follows("$14", "14", known), "days are no dollars");
  assert.ok(!follows("$24", "24", known), "a constant alone proves nothing");
  assert.ok(!follows("14%", "14", known), "days are no share");
  assert.ok(follows("95%", "38/40*100", known), "one count over another is a share");
  assert.ok(follows("2 weeks", "14/7", known));
  assert.ok(!follows("3x", "3", numbersIn(["It has 3 rooms."])));
  assert.ok(follows("12 times", "12*1", numbersIn(["It needs cleaning once a month."])));
  assert.ok(follows("1 tablespoon", "1", numbersIn(["One tablespoon is enough."])));
  assert.ok(!follows("12 times", "12*1", numbersIn(["It needs cleaning often."])));
  assert.deepEqual([...numbersIn(["Launched 2026-03-15."]).keys()], [], "a date counts nothing");
});

test("a sum proves only what its numbers measure", () => {
  const known = numbersIn(["It costs $49 a month plus $5 per employee.", "The trial lasts 30 days.", "Filled 38 of 40 shifts by 6 a.m., open until 2 p.m."]);
  assert.ok(!follows("30", "30", known), "30 days are no 30 states");
  assert.ok(!follows("49", "49", known), "$49 is no 49 restaurants");
  assert.ok(!follows("$49 a year", "49", known), "a price for a month is none for a year");
  assert.ok(follows("$588 a year", "49*12", known));
  assert.ok(follows("$1,788 a year", "(49+5*20)*12", numbersIn(["It costs $49 a month plus $5 per employee.", "The shop has 20 employees."])));
  assert.ok(!follows("$588 a year", "49*2*6", numbersIn(["It costs $49 a month.", "6 of 2 shifts."])), "the sum has to name the 12 months");
  assert.ok(follows("8 hours", "14-6", numbersIn(["Open from 6 a.m. to 14:00."])));
  assert.ok(follows("2", "40-38", known));
  assert.ok(follows("720 hours", "30*24", known));
});

test("the 1 in \"a month\" counts nothing but time, and a price keeps its currency", () => {
  const known = numbersIn(["It costs $49 a month.", "It has 3 rooms."]);
  assert.ok(!follows("1", "1", known), "one a month is no one restaurant");
  assert.ok(!follows("100%", "1/1*100", known));
  assert.ok(!follows("300%", "3/1*100", known), "a ratio needs two numbers of the facts");
  assert.ok(!follows("\u20ac588", "49*12", known), "dollars are no euros");
  assert.ok(follows("$588", "49*12", known));
  assert.ok(follows("$0", "0", numbersIn(["Repairs are free."])));
  assert.ok(!follows("$0", "0", known));
  assert.ok(!follows("1099 forms", "1099", numbersIn(numbered(request({ facts: [{ id: "F1", text: "It fills in the 1099.", source: "site" }] })))), "the name of a form is no count");
});

test("a small figure does not stand inside a bigger one", () => {
  const small = finding({ gate: "veracity", quote: "$5", from: "program", ruling: "unclear", sum: "", severity: "blocker" });
  const claim = finding({ gate: "veracity", quote: "It costs $50 at first.", ruling: "upheld" });
  assert.deepEqual(withDoubts([small, claim]).map(needsRuling), [true, false]);
  assert.deepEqual(withoutRepeats([finding({ gate: "clarity", quote: "Make a deposit today." }), finding({ gate: "clarity", quote: "POS" })]).length, 2);
});

test("what the writer is told names no pattern, neither in the defect nor in the new wording", () => {
  const desk = { request: request(), diagnostic: diagnostic(), voice: voice(), style: styles().get("sales-email")! };
  const pattern = diagnostic().find(({ detect }) => detect.type === "reader")!;
  const told = (more: Parameters<typeof finding>[0]) => tell(finding({ gate: "clarity", quote: "It saves time.", defect: "It says nothing new.", replacement: "It splits the tips.", ...more }), desk);
  assert.deepEqual(told({}), { passage: "It saves time.", problem: "It says nothing new.", suggestion: "It splits the tips." });
  for (const secret of [pattern.id, pattern.name, pattern.definition, pattern.example]) {
    assert.doesNotMatch(told({ defect: `This is ${secret}` }).problem, new RegExp(secret.replace(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`), "iu"), secret);
    assert.equal(told({ replacement: `Avoid ${secret}` }).suggestion, undefined, secret);
  }
});

test("a judge clears a figure of a made-up example only where code sees one too", () => {
  const rule = (example: boolean, sum: string): string => {
    const figure = finding({ gate: "veracity", quote: "$600", from: "program", ruling: "unclear", sum: "", severity: "blocker", ...(example && { example }) });
    return readRulings(JSON.stringify([{ n: 0, ruling: "dismissed", sum }]), [figure], request())[0]!.ruling;
  };
  assert.deepEqual([rule(true, "example"), rule(false, "example"), rule(true, ""), rule(true, "600")], ["dismissed", "upheld", "upheld", "upheld"]);
});

test("a change finds its passage whatever the quotes and spaces look like, and moves nothing else", () => {
  const text = "Subject:  Thursday\n\n    Ana\u2019s list  is ready.  Press the button \u2013 once.\n\n- one\n- two";
  const change = (old: string, words: string): string => applyFixes(text, JSON.stringify([{ old, new: words }]));
  assert.equal(change("Ana's list is ready.", "The list is ready."), text.replace("Ana\u2019s list  is ready.", "The list is ready."));
  assert.equal(change("Press the button - once.", "Press it."), text.replace("Press the button \u2013 once.", "Press it."));
  assert.equal(change("- one\n", ""), text.replace("- one\n", ""));
  assert.equal(applyFixes("It works. It really works. Try it.", '[{"old":"It really works.","new":""}]'), "It works. Try it.");
  assert.equal(applyFixes("One.\n\nTwo.\n\nThree.", '[{"old":"Two.","new":""}]'), "One.\n\nThree.");
  assert.equal(applyFixes("It costs $5.", '[{"old":"$5","new":"$$ and $& stay"}]'), "It costs $$ and $& stay.", "a dollar sign is only a dollar sign");
  assert.throws(() => change("words nobody wrote", "x"), /None of the changes/u);
  assert.equal(applyFixes(text, "[]"), text);
});

test("a cold reader who names the action in short words has understood it", () => {
  const asked = request({ action: { do: "buy it", words: ["buy now"] } });
  const answer = (next: string): string => JSON.stringify({ offer: "a mug", for: "cooks", next, lost: [] });
  assert.deepEqual(readColdReading(answer("buy now"), "Buy now.", asked), { findings: [], took: "a mug, for cooks" });
  assert.equal(readColdReading(answer("nothing"), "Buy now.", asked).findings.length, 1);
  const planner = request({ action: { do: "buy the planner", words: ["buy now"] } });
  assert.equal(readColdReading(answer("buy it"), "Buy now.", planner).findings.length, 0);
  assert.equal(readColdReading(answer("nothing, it is only news"), "Buy it now.", request({ action: { do: "buy it now", words: ["buy it now"] } })).findings.length, 1);
});

test("a small thing that both reviewers mark goes to the judge", () => {
  const small = (gate: "density" | "voice" | "clarity", quote: string) => finding({ gate, quote, severity: "minor", ruling: "unclear" });
  const waits = (...given: ReturnType<typeof finding>[]): boolean[] => withAgreement(given).map(needsRuling);
  assert.deepEqual(waits(small("density", "It helps you."), small("voice", "it helps you")), [true, true]);
  assert.deepEqual(waits(small("clarity", "It helps you."), small("voice", "It helps you.")), [false, false], "one reviewer who says it twice is still one");
  assert.deepEqual(waits(small("density", "It helps you."), small("voice", "Try it now.")), [false, false]);
});

test("a strange term that the text brought in goes to the judge, and other lost words are a remark", () => {
  const text = "Imports hours from Square and Toast. It holds your files to a one-hour RPO. Fourteen have walked free. Start the free trial.";
  const lost = ["Square and Toast", "a one-hour RPO", "Fourteen have walked free."];
  const { findings } = readColdReading(JSON.stringify({ offer: "an app", for: "owners", next: "start the free trial", lost }), text, request());
  assert.deepEqual(findings.map((each) => [each.quote, each.severity, needsRuling(each)]), [[lost[0], "minor", false], [lost[1], "major", true], [lost[2], "minor", false]]);
});

test("what code has proven stays proven when a reviewer says it too", () => {
  const [one, ...others] = withoutRepeats([
    finding({ gate: "voice", quote: "Try it!", from: "program", ruling: "upheld", defect: "This voice never uses an exclamation mark." }), finding({ gate: "voice", quote: "Try it!", ruling: "unclear", severity: "blocker", defect: "Too loud." }),
  ]);
  assert.deepEqual([others.length, one!.severity, one!.ruling, needsRuling(one!)], [0, "blocker", "upheld", false]);
});
