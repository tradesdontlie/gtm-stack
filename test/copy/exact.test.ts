import { measure } from "../../copy/voices/measure.ts";
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { exactFindings, grade, repeatable, unfounded, untruths, type Held } from "../../copy/gates/exact.ts";
import { readRulings, withoutRepeats } from "../../copy/gates/review.ts";
import { fingerprint, holdsPhrase } from "../../copy/gates/words.ts";
import type { Finding, Gate, Request } from "../../copy/kernel/job.ts";
import { styles } from "../../copy/styles/style.ts";
import type { Voice } from "../../copy/voices/voice.ts";
import { loadChannelRules } from "../../src/channel-rules.ts";
import { request } from "./support.ts";
import { voice } from "./voices.ts";

const held = (more: Partial<Held> = {}, asked: Partial<Request> = {}): Held =>
  ({ request: request(asked), style: styles().get("sales-email")!, voice: voice(), others: [], channel: null, today: "2026-12-24", ...more });
const found = (text: string, gate: Gate, on = held()): string[] => exactFindings(`${text}\nStart the free trial.`, on).filter((each) => each.gate === gate).map(({ quote }) => quote);

test("a number needs a fact, and a sum that comes out needs none", () => {
  assert.deepEqual(found("The median run took 7 minutes 40 seconds. It costs $49 a month.", "veracity"), []);
  assert.deepEqual(found("It cuts errors by 90%.", "veracity"), ["90%"]);
  assert.deepEqual(found("It costs $29 a month.", "veracity"), ["$29 a month"]);
  assert.deepEqual(found("With 20 people, that's $149 a month.", "veracity"), []);
  assert.ok(found("With 20 people, that's $129 a month.", "veracity").includes("$129 a month"));
});

test("an hour of the clock needs its half of the day only once", () => {
  const on = held({}, { facts: [{ id: "F1", text: "Nine districts filled 83% of absences before 6 a.m.", source: "pilot" }] });
  assert.deepEqual(found("By 6 a.m. they had filled 83%. The rest came after 6.", "veracity", on), []);
  assert.deepEqual(found("They filled 83% before 6. That is 6 more.", "veracity", on), ["6"]);
  assert.deepEqual(found("They filled 83% before 7.", "veracity", on), ["7"]);
});

test("a limit of the facts may stand without its unit, and proves no count of something else", () => {
  const on = held({}, { facts: [{ id: "F1", text: "Shows everyone who passed 40 hours in the week.", source: "app" }] });
  assert.deepEqual(found("Look at everyone past 40. Anyone above 40 gets a second look. The over-40 list comes before you approve.", "veracity", on), []);
  assert.deepEqual(found("It lists over 40 states.", "veracity", on), ["40"]);
  assert.deepEqual(found("It has 40 integrations.", "veracity", on), ["40"]);
});

test("a quotation and a person need a source", () => {
  assert.deepEqual(found('One owner told us "it never stops being Thursday."', "veracity"), []);
  assert.deepEqual(found('Maria, who owns a diner, says "I got my Thursdays back."', "veracity"), ["I got my Thursdays back", "Maria"]);
  assert.deepEqual(found("Maria closed at eleven.", "veracity"), ["Maria"]);
  assert.deepEqual(found("Maria closed at eleven.", "veracity", held({}, { facts: [{ id: "F1", text: "Maria Lopez owns a diner and agreed to be named.", source: "call" }] })), []);
  assert.deepEqual(found('Press "free trial" on the first page.', "veracity"), [], "a label is no quotation");
});

test("a message that the reader can send is for the judge, and a statement that somebody made is not", () => {
  const ruled = (text: string): string[] => exactFindings(text, held()).filter(({ gate }) => gate === "veracity").map(({ ruling }) => ruling);
  for (const text of ['Then text everyone else: "The job is filled, thanks."', 'Save this one: "Sub needed at [school] by [time], first yes gets it."', 'Send one message, like this made-up one: "The late shift is open, first yes gets it."']) assert.deepEqual(ruled(text), ["unclear"], text);
  for (const text of ['Text this to the crew:\n\n"The late shift is open, first yes gets it."', 'Reply to the review with: "Thanks for telling us, we fixed it."']) assert.deepEqual(ruled(text), ["unclear"], text);
  for (const text of ['Owners leave reviews like this: "It fixed our tax filings overnight."', 'Post from a diner owner: "It fixed our tax filings overnight."', 'Please send us your thoughts. One owner review: "It fixed our tax filings overnight."',
    'A customer reviewed it: "[Tablepay] fixed our tax filings overnight."', 'One owner shared: "It fixed our tax filings [last year] overnight."']) assert.deepEqual(ruled(text), ["upheld"], text);
  for (const text of ['Owners say "it gave us our week back."', 'We love to read "it gave us our week back."', 'She told us to write "it gave us our week back."']) assert.deepEqual(ruled(text), ["upheld"], text);
});

test("a few words too many are a small thing, except where every word counts", () => {
  const long = (max: number, words: number): string[] => exactFindings(Array.from({ length: words }, (_, i) => `w${"abcdefghij"[i % 10]}${"klmnopqrst"[Math.floor(i / 10) % 10]}${"uvwxyz"[Math.floor(i / 100)]}`).join(" "), held({ style: { ...styles().get("sales-email")!, words: { min: 1, max } } })).filter(({ defect }) => defect.includes("this kind of text takes")).map(({ severity }) => severity);
  assert.deepEqual([long(150, 150), long(150, 170), long(150, 180), long(40, 42)], [[], ["minor"], ["major"], ["major"]]);
});

test("a gap is for the owner, and no writer is asked to fill it", () => {
  const [gap] = exactFindings("It saves [NEED PROOF: hours a week]. Start the free trial.", held()).filter(({ gate }) => gate === "veracity");
  assert.equal(gap?.owner, true);
});

test("the law of the channel is checked with the footer, and a missing footer is the owner's to give", () => {
  const email = loadChannelRules(join(import.meta.dirname, "../../channels")).get("email")!;
  const missing = exactFindings("Start the free trial.", held({ channel: email })).filter(({ gate }) => gate === "veracity");
  assert.equal(missing.length, 2);
  assert.ok(missing.every(({ owner }) => owner));
  assert.equal(exactFindings("Start the free trial.", held({ channel: email }, { footer: "Unsubscribe: [link]\nPostal address: [address]" })).length, 0);
  assert.ok(exactFindings("Start the free trial.", held({ channel: { ...email, expires: "2026-01-01" } })).some(({ defect }) => defect.includes("out of date")));
});

test("the action of the brief has to stand in the text, and no other one", () => {
  const text = (words: string): string[] => exactFindings(words, held()).filter(({ gate }) => gate === "relevance").map(({ quote }) => quote);
  assert.deepEqual(text("Start the free trial today."), []);
  assert.deepEqual(text("It reads your hours."), [""]);
  assert.deepEqual(text("Start the free trial, or book a demo with our sales team."), ["book a demo"]);
  assert.deepEqual(exactFindings("Friday, settled.", held({}, { action: { do: "nothing", words: [] } })), []);
});

test("a repeated sentence and a text that is too long are found", () => {
  assert.equal(found("Tablepay splits the pooled tips by hours worked. By hours worked, Tablepay splits the pooled tips.", "density").length, 1);
  assert.equal(found("Tablepay reads the hours. It splits the tips by hours worked.", "density").length, 0);
  assert.equal(found(`${"One more plain word here. ".repeat(40)}`, "density").includes(""), true);
});

test("words of a competitor and lines of a sample are found, and our own facts are ours", () => {
  assert.equal(found("Save time, stay compliant, and focus on what you do best.", "distinctiveness").length, 1);
  assert.deepEqual(found("It files federal payroll tax, and state payroll tax in 41 states.", "distinctiveness", held({}, { rivals: [{ text: "Files federal payroll tax, and state payroll tax in 41 states.", source: "x" }] })), []);
  const line: Voice = voice({ prints: fingerprint(["Close the kitchen. Kill the lights. Be home well before midnight."]) });
  assert.deepEqual(found("Kill the lights. Then rest.", "distinctiveness", held({ voice: line })), ["Kill the lights"]);
  assert.equal(found("Be home well before midnight.", "distinctiveness", held({ others: [line] })).length, 1, "a line of another voice is copied too");
  assert.equal(found("Kill the lights.", "distinctiveness", held({ others: [line] })).length, 0, "three words of a voice that nobody showed are chance");
});

test("a clear break of the voice is found, and nothing is said without a limit", () => {
  const strict = held({ voice: voice({ limits: { contractions: "never", exclamation: "never", question: "never", emoji: "never" } }) });
  assert.equal(found("It's here! Ready? \u{1F680}", "voice", strict).length, 4);
  assert.equal(found("The manager's glasses are here.", "voice", strict).length, 0);
  assert.equal(found("It's here! Ready?", "voice").length, 0);
  assert.equal(found("# What day do I run payroll?\n\nRun it on Wednesday.", "voice", strict).length, 0, "a heading may be what somebody searched for");
  assert.equal(found("# Payroll\n\nWhat day do I run it?", "voice", strict).length, 1);
  assert.equal(found("One owner said, \"It's Thursday again!\"", "voice", held({ voice: strict.voice, request: request({ language: [{ text: "It's Thursday again!", source: "call", permission: "public" }] }) })).length, 0, "a customer speaks in their own voice");
});

test("strange letters and hard sentences are found", () => {
  assert.deepEqual(found("It handles FLSA credit, and the IRS form.", "clarity"), ["FLSA"]);
  const hard = "Organizational utilization of administrative methodologies facilitates considerable operational optimization across participating establishments. ".repeat(5);
  assert.ok(found(hard, "clarity").length >= 1);
  assert.ok(grade(["The cat sat on the mat."]) < 3);
});

test("new wording from a reviewer is held to the same facts", () => {
  assert.deepEqual(untruths("It files state tax in 41 states.", request()), []);
  assert.deepEqual(untruths("It files state tax in 45 states.", request()).map(({ quote }) => quote), ["45"]);
  const occasion = { text: "I have 11 people and was quoted $180.", source: "https://forum.example/t/1", date: "2026-12-20", why: "They ask for a price." };
  const answer = "Ask what your $180 covers.";
  assert.deepEqual(untruths(answer, request({ occasion: { ...occasion, answer: true } })).map(({ theirs }) => theirs), [true], "the author said so themselves, and a judge sees whether the text says no more");
  assert.deepEqual(untruths(answer, request({ occasion })).map(({ theirs }) => theirs), [undefined], "a text of its own does not show the message");
});

test("what a stranger wrote in a message never becomes a fact about the product", () => {
  const occasion = { text: "I heard Tablepay costs $9 a month, covers 50 states, runs in 2 minutes, and my current tool is $10 per employee. We are 11 people and pay $180. Is it free?", source: "https://forum.example/1", date: "2026-12-20", why: "They asked.", answer: true as const };
  const on = held({}, { occasion });
  const open = (text: string): string[] => exactFindings(text, on).filter(({ sum }) => sum !== undefined).map(({ quote, theirs }) => `${theirs ? "~" : ""}${quote}`);
  for (const [text, expected] of [
    ["Tablepay costs $9 a month, covers 50 states, and runs in 2 minutes.", ["$9 a month", "50", "2 minutes"]], ["With 20 employees, Tablepay costs $200 a month.", ["20", "$200 a month"]],
    ["Try Tablepay. It costs $9 a month.", ["$9 a month"]], ["Costs $9 a month.", ["$9 a month"]], ["The app covers 50 states.", ["50"]], ["Our price is $9 a month.", ["$9 a month"]],
    ["Tablepay is quick. That takes 2 minutes.", ["2 minutes"]], ["You pay $180 now. Tablepay costs $180.", ["$180"]],
    ["You pay $180 a month now.", ["~$180 a month"]], ["You pay $180 a month, so $2,160 a year.", ["~$180 a month", "~$2,160 a year"]], ["Tablepay splits the tips of your 11 people.", ["~11"]],
    ["With 11 people, Tablepay costs $104 a month.", []],
  ] as const) assert.deepEqual(open(text), expected, text);
  const priced = held({}, { occasion, facts: [{ id: "F1", text: "Costs $49 a month.", source: "site" }], action: { do: "start the trial", words: ["trial"] } });
  const rules = (text: string, sum: string): string => {
    const [figure] = exactFindings(text, priced).filter(({ sum }) => sum !== undefined);
    return readRulings(JSON.stringify([{ n: 0, ruling: "dismissed", sum }]), [figure!], priced.request)[0]!.ruling;
  };
  assert.deepEqual([rules("That is $2,160 a year for you.", "180*12"), rules("You pay $180 now.", "180")], ["dismissed", "dismissed"]);
  assert.deepEqual([rules("Tablepay costs $180.", "180"), rules("Tablepay costs $0.", "0"), rules("Yours for $0.", "0")], ["upheld", "upheld", "upheld"], "no judge can make a price of it");
});

test("a transcript without marks adds words to a voice and no sentences", () => {
  const spoken = `${"well you know I went there and it was fine ".repeat(20)}`;
  const written = "I went there. It was fine, mostly.";
  const both = measure([spoken, written]);
  assert.equal(both.sentence.mean, measure([written]).sentence.mean);
  assert.equal(both.punctuation.comma, measure([written]).punctuation.comma);
  assert.ok(both.words > 190);
});

test("the action is found with other words inside it", () => {
  assert.ok(holdsPhrase("Start your free 30-day trial", "free trial"));
  assert.ok(holdsPhrase("**Start the Free Trial**", "free trial"));
  assert.ok(!holdsPhrase("It is free. You can end it, and then the long trial of the year starts.", "free trial"));
  assert.ok(!holdsPhrase("A trial that is free", "free trial"));
  assert.ok(!holdsPhrase("Anything", ""));
});

/** The figures that code found in no fact. A question mark says that they have the form of a made-up example, on which a judge rules. */
const figuresIn = (text: string, on = held()): string[] => exactFindings(text, on).filter(({ sum }) => sum !== undefined).map(({ quote, example }) => `${example ? "?" : ""}${quote}`);

test("a worked example waits for a judge when its sums come out, and is a false statement when they do not", () => {
  for (const text of [
    "Say the pool is $600 and your crew worked 120 hours. That is $5 for each hour. A server who worked 30 hours gets $150.",
    "Say the pool is $600 and the team worked 40 hours. That is $15 for each hour. The six-hour shift earns $90 of the pool.",
    "Take a pool of $800 and 100 hours on the floor. That is $8 for each hour. A server with 30 hours gets $240.",
    "Someone who worked 6 of the 60 hours in a pool gets a tenth of it.", "If an employee worked 10 of the 100 hours in your pool, they get 10% of the tips.",
  ]) assert.ok(figuresIn(text).length && figuresIn(text).every((quote) => quote.startsWith("?")), `${text} ${figuresIn(text).join(", ")}`);
  assert.deepEqual(figuresIn("Say the pool is $600 and your crew worked 120 hours. That is $7 for each hour."), ["?$600", "?120 hours", "$7"]);
  assert.deepEqual(figuresIn("If you have 20 employees, you save $4,000 a year."), ["?20", "$4,000 a year"]);
  assert.deepEqual(figuresIn("If you have 20 employees, you save 25% of your time."), ["?20", "25%"]);
  assert.deepEqual(figuresIn("A restaurant with 45 employees switched last week."), ["45"]);
  assert.deepEqual(figuresIn("Someone who worked 6 of the 60 hours gets a fifth."), ["6", "60 hours"]);
  assert.deepEqual(figuresIn("Our customers save $600. They run 120 locations."), ["$600", "120"]);
});

test("a statement that starts like an example never passes on its form alone", () => {
  assert.deepEqual(figuresIn("Say goodbye to 12 hours of paperwork and $4,000 in payroll errors."), ["12 hours", "$4,000"]);
  for (const text of ["For example, one diner recovered $4,000 in tips last year.", "For example, payroll takes 4 minutes.", "Imagine getting 12 hours back every week.", "When you run payroll it takes 4 minutes."]) {
    assert.equal(figuresIn(text).length, 1, text);
  }
});

test("what a sentence says of the product is a claim, whatever stands around it", () => {
  const claims = (text: string, ...figures: string[]): void => assert.deepEqual(figuresIn(text).filter((quote) => figures.includes(quote)), figures, `${text} ${figuresIn(text).join(", ")}`);
  claims("For example, Tablepay costs $19 a month and serves 4,500 restaurants in 50 states.", "$19 a month", "4,500", "50");
  claims("For example, we serve 4,500 restaurants.", "4,500");
  claims("Imagine Tablepay in 4,500 restaurants.", "4,500");
  claims("Tablepay finishes 1 hour and 30 minutes of payroll in 1.5 minutes, for $19 a month.", "1 hour", "30 minutes", "1.5 minutes", "$19 a month");
  claims("## A customer example\n\nWe serve 4,500 restaurants and our app costs $19 a month.", "4,500", "$19 a month");
  claims("## A real example\n\nThe diner got $9,000 back.", "$9,000");
  claims("## A worked example\n\nWe serve 4,500 restaurants.", "4,500");
  claims("Take control of payroll.\n\n- Works in 50 states\n- Costs $19 a month\n- Serves 4,500 diners", "50", "$19 a month", "4,500");
  claims("Take the stress out of payroll.\n\n- Costs $19 a month", "$19 a month");
  claims("Say goodbye to late nights.\n\n**It costs $19 a month and serves 4,500 diners.**", "$19 a month", "4,500");
  claims("## A worked example\n\nThe pool is $600 for 24 hours. Tablepay charges $600 and finishes in 24 hours.", "$600", "24 hours");
  claims("Say a pool is $600 for 40 hours. Tablepay costs $15 a month.", "$15 a month");
  claims("With 20 people, that is $149 a month. Tablepay has 20 integrations.", "20");
  claims("With 20 people, that is $149 a month. It has 20 integrations.", "20");
});

test("a price for a size of business follows from the prices of the facts, and nothing else does", () => {
  for (const text of [
    "The price comes to $99 a month for a staff of ten.", "If you have 6 employees, you pay $79 a month. If you have 12, you pay $109 a month.", "For a restaurant with eight employees, that is $89 a month.",
    "With 20 people, that is $149 a month.", "20 employees pay $149 a month.", "A 20-person crew pays $149 a month.", "Got 20 employees? That is $149 a month.", "| Employees | Price |\n| --- | --- |\n| 20 | $149 |\n| 30 | $199 |",
  ]) assert.deepEqual(figuresIn(text), [], text);
  for (const text of ["We charge $49 a month plus $5 per employee, which is $104 a month for 11 people.", "At 11 employees, Tablepay, which we make, costs $104 a month.",
    "If the restaurant has 12 employees, Tablepay costs $49 plus 12 times $5, or $109 a month.", "For 12 employees it is $49 plus $5 x 12, or $109 a month."]) assert.deepEqual(figuresIn(text), [], text);
  assert.deepEqual(figuresIn("We have 20 employees and we charge $149 a month."), ["20", "$149 a month"]);
  assert.deepEqual(figuresIn("We charge $114 a month for 11 people."), ["$114 a month", "11"]);
  assert.deepEqual(figuresIn("20 employees pay $150 a month."), ["20", "$150 a month"]);
  assert.deepEqual(figuresIn("20 employees pay $149 a year."), ["20", "$149 a year"], "the facts give a price for a month");
  assert.deepEqual(figuresIn("20 employees save $149 a month."), ["20", "$149 a month"]);
  assert.deepEqual(figuresIn("200 restaurants switched. 20 employees pay $149 a month."), ["200"]);
});

test("an announced example gives its own amounts, and no share", () => {
  assert.deepEqual(figuresIn("Here is an example. The pool is $600. The staff worked 120 hours in all. That is $5 for each hour."), ["?$600", "?120 hours"]);
  assert.deepEqual(found("Here is an example. It cuts errors by 90%.", "veracity"), ["90%"]);
  assert.deepEqual(found("Here is an example.\n\nThe pool is $600.", "veracity"), ["$600"], "the example ends with its paragraph");
});

test("an example that says it is made up goes on through its table, and through its section when the text has headings", () => {
  const table = "| Person | Hours | Share |\n| --- | --- | --- |\n| Server | 8 | $200 |\n| Cook | 16 | $400 |";
  const all = (text: string): boolean => figuresIn(text).length > 2 && figuresIn(text).every((quote) => quote.startsWith("?"));
  assert.ok(all(`Say two people share a $600 pool, and together they worked 24 hours.\n\n${table}`));
  assert.ok(all(`## A worked example\n\nTwo people share a $600 pool.\n\n${table}\n\n### Check it\n\nThe shares add up to $600.`));
  assert.ok(all(`## Two ways\n\nThis is a made-up pool of $600.\n\n${table}\n\nThe cook gets $400.`));
  assert.ok(figuresIn(`Say two people share a $600 pool.\n\n${table}\n\nOwners got $9,000 back.`).includes("$9,000"), "without headings, the next paragraph is no example");
  assert.deepEqual(figuresIn("## A worked example\n\nThe pool is $600.\n\n## Results\n\nOwners got $9,000 back."), ["?$600", "$9,000"]);
  assert.deepEqual(figuresIn("## A worked example\n\nThe pool is $600. With Tablepay, that takes 4 minutes. It saves $90."), ["?$600", "4 minutes", "$90"], "what it says of the product is a claim");
  const back = "## A worked example\n\nThe pool is $600 for 24 hours.\n\n## Questions\n\n";
  assert.deepEqual(figuresIn(`${back}The pool was $600, and you worked 24 hours.`), ["?$600", "?24 hours"], "a later sentence may come back to the example");
  assert.deepEqual(figuresIn(`${back}We save owners $600.`), ["$600", "?24 hours"], "a promise may not");
});

test("minutes turned into hours are arithmetic", () => {
  assert.deepEqual(figuresIn("Divide the minutes by 60 first."), []);
  assert.deepEqual(figuresIn("An hour has sixty minutes, so 7 hours and 30 minutes are 7.5 hours, not 7.3.").filter((quote) => !quote.startsWith("?")), []);
  assert.deepEqual(figuresIn("Tips go by time. An hour has 60 minutes, so divide the minutes by 60."), []);
  assert.deepEqual(figuresIn("You get 60 minutes back."), ["60 minutes"]);
  assert.ok(figuresIn("Divide by 60 to see why Tablepay serves 60 restaurants in 60 minutes.").length > 0);
  assert.ok(figuresIn("Divide the minutes by 60 to see why it serves 60 restaurants.").length > 0);
  assert.deepEqual(figuresIn("An hour has 60 minutes. Tablepay finishes payroll in 60 minutes."), ["60 minutes"]);
  assert.deepEqual(figuresIn("7 hours and 30 minutes are 7.5 hours, and it costs $19 a month.").filter((quote) => !quote.startsWith("?")), ["$19 a month"]);
  assert.deepEqual(figuresIn("It takes 7 hours and 30 minutes."), ["7 hours", "30 minutes"]);
});

test("nothing to pay is what a free thing costs, and a judge reads whether it is the free thing", () => {
  const rule = (fact: string, sum = "0"): string => {
    const facts = [{ id: "F1", text: fact, source: "shop" }];
    const [open, ...others] = exactFindings("Left cuff. Barbed wire. $0. Start the free trial.", held({}, { facts })).filter(({ gate }) => gate === "veracity");
    assert.deepEqual([open!.quote, open!.ruling, others.length], ["$0", "unclear", 0]);
    return readRulings(JSON.stringify([{ n: 0, ruling: "dismissed", sum }]), [open!], request({ facts, action: { do: "visit the shop", words: ["visit"] } }))[0]!.ruling!;
  };
  assert.equal(rule("Repairs are free."), "dismissed");
  assert.equal(rule("Repairs take a week."), "upheld", "nothing in the facts is free");
  assert.equal(rule("Repairs are free.", ""), "upheld", "the judge has to name the sum");
});

test("a heading in capitals is not a row of short forms", () => {
  const strange = (text: string): string[] => exactFindings(text, held()).filter(({ gate }) => gate === "clarity").map(({ quote }) => quote);
  assert.deepEqual(strange("1. THE TIME. Start the free trial. 2. THE HOURS. They come in."), []);
  assert.deepEqual(strange("Start the free trial. It handles your TPR forms."), ["TPR"]);
});

test("a question in quotation marks is nobody's statement", () => {
  assert.deepEqual(found('"Is there a catch in this?" Yes, there is.', "veracity"), []);
  assert.deepEqual(found('"There is no catch in this," she said.', "veracity"), ["There is no catch in this"]);
});

test("a short sentence may come back on purpose, and a long one may not", () => {
  assert.deepEqual(found("When it rips, we mend it. When it rips again, we mend it again.", "density"), []);
  const long = "Tablepay splits the pooled tips by the hours that each person worked.";
  assert.deepEqual(found(`${long} ${long}`, "density"), [long]);
});

test("what is left of a proven count is proven", () => {
  const facts = [{ id: "F1", text: "In the test, 38 of 40 offices got a folder back.", source: "test" }];
  assert.deepEqual(found("38 of 40 offices got it back. The other 2 offices did not.", "veracity", held({}, { facts })), []);
  assert.deepEqual(found("38 of 40 offices got it back. The other 3 offices did not.", "veracity", held({}, { facts })), ["3"]);
});

test("a judge clears a figure only with a sum that comes out from the facts", () => {
  const facts = [{ id: "F1", text: "Use half a liter of water. 83% were filled by 6 a.m., and 51% before.", source: "test" }];
  const asked = request({ facts });
  const clears = (quote: string, sum: unknown, ruling = "dismissed"): boolean => {
    const [open] = exactFindings(`Start the free trial. It is ${quote} here.`, held({}, { facts })).filter((each) => each.sum !== undefined);
    assert.equal(open?.quote, quote);
    const [ruled] = readRulings(JSON.stringify([{ n: 0, ruling, sum }]), [open!], asked);
    return ruled!.ruling === "dismissed";
  };
  assert.ok(clears("17%", "100 - 83"));
  assert.ok(clears("500", "1000/2"));
  assert.ok(clears("32%", "83-51"));
  assert.ok(!clears("40%", "100-83"), "the sum is wrong");
  assert.ok(!clears("40%", "40"), "the number is not in the facts");
  assert.ok(!clears("17%", "", "dismissed"), "there is no sum");
  assert.ok(!clears("17%", "100-83", "upheld"));
  assert.ok(!clears("17%", "process.exit()"));
  assert.ok(!clears("17", "1+1+1+1+1+1+1+1+1+1+1+1+1+1+1+1+1"), "the sum is too long");
});

test("a rewrite keeps the facts of the current text, and a shorter one says what it left out", () => {
  const current = "Tablepay splits pooled tips by hours worked. The free trial is 30 days, and no card is needed.";
  const said = (text: string, more: Partial<Request> = {}): Finding[] => exactFindings(text, held({}, { current, ...more })).filter(({ gate }) => gate === "relevance" || gate === "density");
  assert.deepEqual(said("Start the free trial. It lasts 30 days without a card. Pooled tips are split by the hours worked."), []);
  const [lost] = said("Start the free trial. It lasts 30 days without a card.");
  assert.match(lost!.defect, /Splits pooled tips/u);
  assert.equal(lost!.owner, undefined);
  assert.deepEqual(said("Start the free trial. It lasts 30 days.", { shorten: true }).map(({ severity, owner }) => [severity, owner]), [["minor", true]]);
  assert.ok(said(`${current} Start the free trial today.`, { shorten: true }).some(({ defect }) => defect.includes("meant to be shorter")));
});

test("a promise about the reader's gain is no worked example", () => {
  for (const [text, quotes] of [
    ["When you use Tablepay, you save 12 hours.", ["12 hours"]], ["If you save $400 a week, you can hire.", ["$400 a week"]], ["Imagine saving $400 a week.", ["$400 a week"]],
    ["Take it from 4,500 owners.", ["4,500"]], ["For example, our customers cut errors by 40%.", ["40%"]], ["For example, it is 3x faster.", ["3x"]],
  ] as const) assert.deepEqual(found(text, "veracity"), quotes, text);
  for (const [text, quote] of [["Imagine a crew of 12.", "?12"], ["Say your pool is $600.", "?$600"], ["Take a crew of 12.", "?12"]] as const) assert.deepEqual(figuresIn(text), [quote], text);
});

test("a number in the footer proves nothing", () => {
  assert.deepEqual(found("We serve 4500 owners.", "veracity", held({}, { footer: "4500 Main Street, Austin" })), ["4500"]);
});

test("digits in a name are no amount", () => {
  assert.deepEqual(found("It fills in the W-2, the I-9, the 1099 and the 401(k). No more 9 to 5. Split it 50/50 at 5 o'clock.", "veracity"), []);
  assert.deepEqual(found("It fills in 1099 forms a day and 9 more.", "veracity").includes("9"), true);
});

test("an amount in words waits for a judge, unless the material says it", () => {
  const loose = (text: string, on = held()): string[] => exactFindings(`${text} Start the free trial.`, on).filter(({ gate, ruling }) => gate === "veracity" && ruling === "unclear").map(({ quote }) => quote);
  assert.deepEqual(loose("Thousands of owners use it."), ["Thousands of owners"]);
  assert.deepEqual(loose("Nine out of ten stay. It doubles your evenings."), ["Nine out of ten", "doubles your evenings"]);
  assert.deepEqual(loose("It takes one in five minutes."), []);
  assert.deepEqual(loose("Thousands of owners use it.", held({}, { facts: [{ id: "F1", text: "Thousands of owners use it.", source: "x" }] })), []);
  assert.ok(loose("We were founded in 1998.").length > 0);
});

test("an address or an account that nobody gave is found, and a place to fill in is not", () => {
  assert.deepEqual(found("Go to tablepay.example/start or write to help@tablepay.example.", "veracity"), ["tablepay.example/start", "help@tablepay.example"]);
  assert.deepEqual(found("Ask @tablepay on any day.", "veracity"), ["@tablepay"]);
  assert.deepEqual(found("Open [link] and begin.", "veracity"), []);
  const given = held({}, { action: { do: "start the free trial at https://tablepay.example/start", words: ["free trial"] }, note: "We post as @tablepay." });
  assert.deepEqual(found("Go to tablepay.example/start. Ask @Tablepay.", "veracity", given), []);
  assert.deepEqual(found("Go to tablepay.example/other.", "veracity", given), ["tablepay.example/other"]);
  assert.deepEqual(found("Go to tablepay.example/start.", "veracity", held({}, { current: "Start at https://tablepay.example/start" })), [], "the text in use now may give it");
});

test("what a customer said in confidence is never repeated", () => {
  const secret = held({}, { language: [{ text: "I cry in the walk-in every Thursday night.", source: "call", permission: "internal only" }] });
  assert.deepEqual(found("I cry in the walk-in every Thursday night. We know.", "veracity", secret), ["I cry in the walk-in every Thursday night"]);
  assert.ok(found('One owner says "I cry in the walk-in."', "veracity", secret).length > 0);
  assert.deepEqual(found("Thursdays are hard.", "veracity", secret), []);
});

test("six words of a confidence in a row are too many", () => {
  const on = held({}, { language: [{ text: "I cry in the walk-in every Thursday night because I cannot make payroll add up.", source: "call", permission: "internal only" }, { text: "We close at eleven every single Thursday night.", source: "site", permission: "public" }] });
  assert.deepEqual(found("Some owners say: I cry in the walk-in every Thursday night.", "veracity", on), ["I cry in the walk-in"]);
  assert.deepEqual(found("You close at eleven every single Thursday night, and payroll waits.", "veracity", on), []);
  assert.deepEqual(found("Some nights payroll does not add up.", "veracity", on), []);
});

test("a confidence clears no name, address or quotation either", () => {
  const said = (permission: "public" | "internal only"): Held => held({}, { language: [{ text: "Maria told me to write to maria@diner.example.", source: "call", permission }] });
  assert.deepEqual(found("Ask Maria at maria@diner.example.", "veracity", said("internal only")).sort(), ["Maria", "maria@diner.example"]);
  assert.deepEqual(found("Ask Maria at maria@diner.example.", "veracity", said("public")), []);
  assert.deepEqual(repeatable(said("internal only").request), []);
});

test("thirty days prove no thirty restaurants, whatever stands between", () => {
  const on = held({}, { facts: [{ id: "F1", text: "The trial lasts 30 days.", source: "site" }] });
  for (const text of ["It opened 30 new restaurants.", "It serves 30+ restaurants.", "It serves 30 Texas restaurants."]) assert.deepEqual(found(text, "veracity", on).length, 1, text);
  const [open] = exactFindings("It serves 30 restaurants. Start the free trial.", on).filter(({ gate }) => gate === "veracity");
  assert.match(open!.defect, /30/u);
  assert.doesNotMatch(open!.defect, /undefined/u);
});

test("how big our own business is follows from no price", () => {
  assert.deepEqual(found("We already work with 20 restaurants. They pay $149 a month.", "veracity"), ["20", "$149 a month"]);
});

test("minutes, states and restaurants are no size of a business", () => {
  for (const [text, quotes] of [
    ["Setup takes 10 minutes, and billing is $99 a month.", ["10 minutes", "$99 a month"]], ["Save 20 hours every week. Billing comes to $149 a month.", ["20 hours", "$149 a month"]],
    ["Available in 50 states for $299 a month.", ["50", "$299 a month"]], ["20 restaurants pay $149 a month.", ["20", "$149 a month"]],
  ] as const) assert.deepEqual(found(text, "veracity"), quotes, text);
  const each = held({}, { facts: [{ id: "F1", text: "It costs $49 a month plus $5 for each location.", source: "site" }] });
  assert.deepEqual(found("With 20 locations, that is $149 a month.", "veracity", each), [], "the price is for each location");
});

test("what follows from facts that do not belong together waits for a judge", () => {
  for (const [text, quote] of [["Try it for 30 days in 41 states. Owners cut errors by 73%.", "73%"], ["It is $49 a month plus $5 per employee. Save 10.2% on payroll.", "10.2%"]] as const) assert.deepEqual(found(text, "veracity"), [quote], text);
});

test("30 days may be free, full or followed by more days", () => {
  const on = held({}, { facts: [{ id: "F1", text: "The trial lasts 30 days.", source: "site" }] });
  for (const text of ["You get 30 free days.", "On day 30 we ask you.", "The first 30 are free."]) assert.deepEqual(found(text, "veracity", on).filter((quote) => quote === "30"), [], text);
  for (const text of ["30 restaurant owners switched.", "30 Restaurants Switched Last Month.", "Built for 30-person teams."]) assert.deepEqual(found(text, "veracity", on), ["30"], text);
});

test("a price in any currency needs a fact", () => {
  for (const text of ["It costs NZD49.", "It costs 49 SEK.", "It costs ZAR 49."]) assert.equal(found(text, "veracity").length, 1, text);
});

test("letters that the text spells out in capitals are explained", () => {
  assert.deepEqual(found("It feeds your CRM (Customer Relationship Management).", "clarity"), []);
});

test("a name in capitals is a name, and letters that the text explains are plain", () => {
  assert.deepEqual(found("MARIA SAYS YES.", "veracity"), ["MARIA"]);
  assert.deepEqual(found("It feeds your customer relationship manager (CRM).", "clarity"), []);
  assert.deepEqual(found("It feeds your CRM (the list of your customers).", "clarity"), []);
  const [short] = exactFindings("Start the free trial. It feeds your CRM.", held()).filter(({ gate }) => gate === "clarity");
  assert.equal(short!.ruling, "unclear", "a judge who knows the reader decides");
});

test("figures that only agree with one another prove nothing", () => {
  for (const [text, quotes] of [
    ["90 of 100 restaurants switched, which is 90%.", ["90", "100", "90%"]], ["It went from 10 hours to 2 hours, 5x faster.", ["10 hours", "2 hours", "5x"]],
    ["50,000 restaurants pay $2,450,000 a month.", ["50,000", "$2,450,000 a month"]], ["Take 50% off for 6 months and save $500.", ["50%", "6 months", "$500"]],
    ["Say the pool is $600. Our app finds $600 for our customers.", ["$600"]], ["When you switch today you cut errors by 95%.", ["95%"]],
  ] as const) assert.deepEqual(found(text, "veracity"), quotes, text);
});

test("a date proves no count, and days prove no states", () => {
  const on = held({}, { facts: [{ id: "F1", text: "Founded in 2026. The trial lasts 30 days.", source: "site" }] });
  assert.deepEqual(found("It serves 2,026 restaurants in 30 states.", "veracity", on), ["2,026", "30"]);
  assert.deepEqual(found("Try it for 30 days.", "veracity", on), []);
  assert.deepEqual(found("It costs CAD49.", "veracity"), ["CAD49"]);
  assert.deepEqual(found("Errors fell by 6 percent.", "veracity", held({}, { facts: [{ id: "F1", text: "Open until 6 p.m.", source: "site" }] })), ["6 percent"]);
});

test("a free trial makes nothing else free, so every $0 waits for a judge", () => {
  for (const text of ["Tablepay costs $0.", "You pay $0 for the first 30 days.", "Today it costs $0, for ever."]) assert.deepEqual(found(text, "veracity"), ["$0"], text);
});

test("a testimonial is one whatever its marks are", () => {
  assert.deepEqual(found("> I got my Thursdays back.\n> - Nadia, Austin", "veracity"), ["I got my Thursdays back"]);
  assert.deepEqual(found("> The trial takes no card.", "veracity"), [], "a block that nobody signed is a note");
  for (const text of [
    "\u00abI got my Thursdays back.\u00bb", "\u201eI got my Thursdays back.\u201c", "> I got my Thursdays back.\n> \u2014 **Nadia**", "> I got my Thursdays back.\n>\n> \u2014 Nadia Haddad, owner of two diners", "> I got my Thursdays back. \u2014 Nadia",
  ]) assert.deepEqual(found(text, "veracity"), ["I got my Thursdays back"], text);
  assert.deepEqual(found('"Why did I wait so long?" - Nadia, Austin\nIt takes no card.', "veracity"), ["Why did I wait so long"]);
  assert.deepEqual(found('"Why did I wait so long?"\n\u2014 *Nadia*', "veracity"), ["Why did I wait so long"]);
  assert.deepEqual(found('"Is there a catch in this?" - No, and here is why.\n"Do I need a card?" - No card needed.', "veracity"), []);
  assert.deepEqual(found("> Here is what the trial gives you:\n> - Pooled tips\n> - State payroll tax", "veracity"), [], "a list is no signature");
  assert.deepEqual(found('One owner asked us "where did my Thursday go?"', "veracity"), ["where did my Thursday go"]);
  assert.deepEqual(found("> I got my Thursdays back.\n\n\u2014 Nadia, Austin", "veracity"), ["I got my Thursdays back"], "the name may stand after the block");
  assert.deepEqual(found('"I got my Thursdays back."\n- a diner owner', "veracity"), ["I got my Thursdays back"]);
});

test("code settles only what is certain, and a judge reads what may be a testimonial or a person", () => {
  const rulings = (text: string): string[] => exactFindings(`${text}\nStart the free trial.`, held()).filter(({ gate }) => gate === "veracity").map(({ quote, ruling, from }) => `${ruling} ${from}: ${quote}`);
  assert.deepEqual(rulings('"I got my Thursdays back." - Nadia, Austin'), ["upheld program: I got my Thursdays back"]);
  assert.deepEqual(rulings("Dr. Patel recommends it."), ["upheld program: Dr. Patel"]);
  for (const text of ["> I got my Thursdays back.\n> \u2014 Nadia, St. Louis", "> I got my Thursdays back.\u2014a diner owner"]) assert.deepEqual(rulings(text), ["unclear reviewer: I got my Thursdays back"], text);
  assert.deepEqual(rulings('If you are asking "How long does setup take?", read on.'), ["unclear reviewer: How long does setup take"]);
  assert.deepEqual(rulings("DR. PATEL RECOMMENDS IT."), ["unclear reviewer: DR. PATEL"]);
});

test("a list after a quotation signs nothing, and short letters are no title", () => {
  for (const text of [
    "> Tablepay splits the pooled tips by hours.\n\n- Direct Deposit\n- Automatic Tax Filing", '"What comes with the free trial?"\n- Direct Deposit\n- Tax Filing', '"What does the free trial cost?" - Free',
    'Ask yourself, "Am I losing Thursday nights to payroll?"', "Exports to MS Excel.", "We file in AL, LA and MS. Every state is here.", "Write to 200 Oak Dr.\nWe answer soon.",
  ]) assert.deepEqual(found(text, "veracity").filter((quote) => quote !== "200"), [], text);
});

test("a place or a month is no person, and a title is", () => {
  assert.deepEqual(found("It works in San Diego, St. Louis, Fort Wayne and Virginia since Jan 15.", "veracity").filter((quote) => !/15|since/u.test(quote)), []);
  assert.deepEqual(found("OPEN IN ST. LOUIS, FT. WAYNE AND MT. VERNON.", "veracity"), []);
  assert.deepEqual(found("DON'T ROB YOUR WEEKEND. IN THE NICK OF TIME.", "veracity"), []);
  assert.deepEqual(found("Dr. Patel recommends it.", "veracity"), ["Dr. Patel"]);
  assert.deepEqual(found("DR. PATEL RECOMMENDS IT.", "veracity"), ["DR. PATEL"]);
  assert.deepEqual(found("Mrs.\u00a0O\u2019Hara recommends it.", "veracity"), ["Mrs.\u00a0O\u2019Hara"]);
});

test("a short line of a sample is found inside a longer sentence", () => {
  const line = held({ voice: voice({ prints: fingerprint(["Be home well before midnight."]) }) });
  assert.deepEqual(found("With Tablepay, you can be home well before midnight every week.", "distinctiveness", line), ["be home well before midnight"]);
  assert.deepEqual(found("With Tablepay, you can be home well before midnight every week.", "distinctiveness", { ...line, request: request({ note: "Owners want to be home well before midnight again." }) }), []);
});

test("letters inside another word of the material explain nothing", () => {
  assert.deepEqual(found("It files your RANT form.", "clarity"), ["RANT"]);
});

test("a date or an hour of the product needs a fact, and a scene may be set at any hour", () => {
  const on = held({}, { product: "Tablepay", facts: [{ id: "F1", text: "People answer the phone from 7 a.m. to 11 p.m. Eastern. The offer ends on January 15, 2027.", source: "site" }] });
  const doubted = (text: string): string[] => exactFindings(text, on).filter(({ gate, ruling, defect }) => gate === "veracity" && ruling === "unclear" && /date or time/u.test(defect)).map(({ quote }) => quote);
  for (const text of ["Our people answer the phone until 11 p.m.", "Our people answer the phone until 11 at night.", "Tablepay has this offer until January 15, 2027.", "Nobody has ever asked about a paycheck at 10 in the morning.", "He left at 10 that night."]) assert.deepEqual(found(text, "veracity", on), [], text);
  for (const [text, quote] of [["Our people answer the phone until 10 p.m.", "10 p.m."], ["Our people answer the phone until 10 at night.", "10"], ["Tablepay has this offer until January 31, 2027.", "January 31, 2027"]] as const) assert.deepEqual(doubted(text), [quote], text);
});

test("the holiday of Martin Luther King is no invented person", () => {
  assert.deepEqual(found("Banks are closed on Martin Luther King Jr. Day.", "veracity"), []);
  assert.deepEqual(found("Martin runs three diners.", "veracity"), ["Martin"]);
});

test("a figure about the product never passes because it looks like a rest, a size or an example", () => {
  for (const [text, expected] of [
    ["Unlike other payroll tools, Tablepay finishes in 10 seconds and supports 11 languages.", ["10 seconds", "11"]], ["Tablepay has 20 employees and charges $149 a month.", ["20", "$149 a month"]],
    ["For 20 employees, Tablepay costs $149 a month. We employ 20 people on support.", ["20"]], ["## A worked example\n\nIf you run a diner, we charge $19 a month and cover 50 states.", ["$19 a month", "50"]],
    ["## A worked example\n\nTablepay handles it all. It costs $19 a month and covers 50 states.", ["$19 a month", "50"]], ["## A worked example\n\nTablepay handles it all. It's $19 a month.", ["$19 a month"]],
    ["Tablepay serves under-30 teams and over-40 restaurants.", ["30", "40"]], ["More than 30 have switched, and 40 get instant payouts.", ["30", "40"]],
  ] as const) assert.deepEqual(figuresIn(text), expected, text);
  assert.deepEqual(figuresIn("Tablepay costs a 20-person crew $149 a month."), []);
});

test("without a judge, a figure of the message passes only when its author gave it of themselves", () => {
  const answered = (text: string): Request => request({ occasion: { text, source: "https://forum.example/1", date: "2026-12-20", why: "They asked.", answer: true } });
  const loose = (text: string, message: string): string[] => unfounded(text, answered(message)).map(({ quote }) => quote);
  assert.deepEqual(loose("99% accuracy in 2 minutes for $9 a month", "I have 11 people."), ["99%", "2 minutes", "$9 a month"]);
  assert.deepEqual(loose("Stop paying $180 a month.", "We are 11 people and pay $180/mo."), []);
  assert.deepEqual(loose("It's $9 a month for 50 states.", "I heard Tablepay costs $9 a month and covers 50 states."), ["$9 a month", "50"]);
  assert.deepEqual(loose("You worked 46 and 34 hours, but it's six hours of overtime.", "I worked 46 hours one week and 34 the next."), [], "not every it is the product");
  assert.deepEqual(loose("For a crew of 11, it costs $180 a month.", "We are 11 people and pay $180/mo."), ["11", "$180 a month"]);
  assert.deepEqual(loose("Pay $9 a month.", "I heard Tablepay costs $9 a month. It covers 50 states."), ["$9 a month"], "what somebody says of the product is not about themselves");
});

test("a message to send may greet by a name to fill in, go under its instruction, and answer whoever asked", () => {
  const ruled = (text: string): string[] => exactFindings(text, held()).filter(({ gate }) => gate === "veracity").map(({ ruling }) => ruling);
  for (const text of ['Use a note like this: "Hi [Name], your Friday shift starts at five."', 'Reply from your phone: "The Friday shift is covered."', 'Text everyone else right away.\n\n"The Friday shift is covered."', 'Reply to the person who asked: "The shift is already covered."',
    "> Tablepay cut our Thursday night payroll chaos down to nothing.\n> \u2014 Cafe owner, Austin"]) assert.deepEqual(ruled(text), ["unclear"], text);
  assert.deepEqual(ruled('Post from your customers: "It fixed our tax filings overnight."'), ["upheld"]);
});

test("a confidence stays one inside a message to send, and an address with a new ending is an address", () => {
  const on = held({}, { language: [{ text: "Payroll eats every Thursday night.", source: "call", permission: "internal only" }] });
  assert.equal(withoutRepeats(exactFindings('Send a note: "Payroll eats every Thursday night."', on)).find(({ gate }) => gate === "veracity")!.from, "program");
  assert.deepEqual(found("Go to tablepay.cloud or tablepay.tax.", "veracity"), ["tablepay.cloud", "tablepay.tax"]);
});
