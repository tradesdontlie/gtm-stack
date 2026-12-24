import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { brokenChannelRules, loadChannelRules, type ChannelRules } from "../../src/channel-rules.ts";
import { tempFolder } from "../support/temp.ts";

const forum: ChannelRules = {
  channel: "studio-forum", checkedOn: "2026-06-01", expires: "2026-12-31", source: "https://forum.example/rules",
  rules: [
    { kind: "max-chars", max: 40, why: "The forum cuts longer posts." },
    { kind: "forbidden", pattern: "guaranteed results", why: "The forum bans promises of results." },
    { kind: "required", pattern: "^\\[vendor\\]", why: "Vendors must label their posts." },
  ],
};
const folderWith = (files: Record<string, unknown>): string => {
  const folder = tempFolder("channels-");
  for (const [name, content] of Object.entries(files)) writeFileSync(join(folder, name), typeof content === "string" ? content : JSON.stringify(content));
  return folder;
};

test("rules load by channel, and other files in the folder are ignored", () => {
  const loaded = loadChannelRules(folderWith({ "forum.json": forum, "README.md": "notes" }));
  assert.deepEqual([...loaded], [["studio-forum", forum]]);
});

test("a rule file with a mistake is refused with its name", () => {
  const cases: [string, unknown, RegExp][] = [
    ["not JSON", "{", /forum\.json.*not valid JSON/u],
    ["no source", { ...forum, source: undefined }, /forum\.json.*"source"/u],
    ["a day that does not exist", { ...forum, checkedOn: "2026-02-30" }, /forum\.json.*"checkedOn"/u],
    ["expires before it was checked", { ...forum, expires: "2026-05-01" }, /forum\.json.*"expires"/u],
    ["no rules list", { ...forum, rules: {} }, /forum\.json.*"rules"/u],
    ["an unknown kind", { ...forum, rules: [{ kind: "max-words", max: 3, why: "x" }] }, /forum\.json.*rule 1.*"kind"/u],
    ["no reason", { ...forum, rules: [{ kind: "forbidden", pattern: "x" }] }, /forum\.json.*rule 1.*"why"/u],
    ["a limit that is not a number", { ...forum, rules: [{ kind: "max-chars", max: "40", why: "x" }] }, /forum\.json.*rule 1.*"max"/u],
    ["a pattern that does not compile", { ...forum, rules: [{ kind: "required", pattern: "(", why: "x" }] }, /forum\.json.*rule 1.*"pattern"/u],
    ["a way to count that we do not know", { ...forum, rules: [{ kind: "max-chars", max: 40, counts: "words", why: "x" }] }, /forum\.json.*rule 1.*"counts"/u],
    ["a misspelled key", { ...forum, expirse: "2026-12-31" }, /forum\.json.*"expirse"/u],
  ];
  for (const [name, content, message] of cases) assert.throws(() => loadChannelRules(folderWith({ "forum.json": content })), message, name);
  assert.throws(() => loadChannelRules(folderWith({ "a.json": forum, "b.json": forum })), /b\.json.*studio-forum.*already/u);
});

test("each broken rule gives its reason", () => {
  const broken = (text: string): string[] => brokenChannelRules(forum, text).map((message) => forum.rules.findIndex((r) => message.includes(r.why)) + 1 + "");
  assert.deepEqual(broken("[Vendor] Kilns are ready.\n"), []);
  assert.deepEqual(broken(`[vendor] ${"x".repeat(31)}`), []);
  assert.deepEqual(broken(`[vendor] ${"x".repeat(32)}`), ["1"]);
  assert.deepEqual(broken("[vendor] \u{1F3FA}".padEnd(41, "x")), [], "an emoji counts as one character");
  assert.deepEqual(broken("[vendor] Guaranteed\n  results"), ["2"], "a line break does not hide a phrase");
  assert.deepEqual(broken("Kilns are ready. [vendor]"), ["3"]);
});

const PROMISE: ChannelRules = {
  ...forum, rules: [
    { kind: "forbidden", pattern: "guaranteed profits?", exceptDenied: true, why: "Nobody can guarantee profit." },
    { kind: "required", pattern: "risk of loss", why: "Say that trading can lose money." },
  ],
};
const NOTICE = "Trading has a risk of loss.";
const mistakes = (text: string): number[] => brokenChannelRules(PROMISE, text).map((message) => PROMISE.rules.findIndex((rule) => message.includes(rule.why)));

test("words that a reader sees are found, however they are marked", () => {
  for (const words of [
    "**Guaranteed** profits every week.", "Guar**anteed** pro_fits_ and guaranteed _profits_", "[Guaranteed](https://pots.example/a) profits every week.",
    "[Guaranteed profits](https://pots.example/a)", "`Guaranteed` profits", "<b>Guaranteed</b> profits", "Guaranteed<!-- so to speak --> profits",
    "# Guaranteed\n# Profits", "Guaranteed<br>Profits", "gua<!-- x -->ranteed profits", "guaranteed pro<!--\n-->fits", "Guaranteed&nbsp;profits", "guaran&shy;teed profits", "guaran\u200Bteed profits",
    "> We pay guaranteed\n> profits.", "![Guaranteed profits](https://pots.example/a.png)", "<!-- guaranteed profits -->", "guaranteed\r\nprofits",
  ]) assert.deepEqual(mistakes(`${words}\n\n${NOTICE}`), [0], words);
});

test("a denial excuses only its own part of its own line", () => {
  for (const words of [
    "# No experience needed\n\nGuaranteed profits every week.", "No experience needed\nGuaranteed profits every week.", "- Never late\n- Guaranteed profits",
    "<h2>Don't wait</h2><p>Guaranteed profits</p>", "No hype - guaranteed profits.", "No hype \u2014 guaranteed profits.", "No hype, guaranteed profits.",
    "No experience and guaranteed profits.", "There are no guaranteed profits. Join for guaranteed profits.",
  ]) assert.deepEqual(mistakes(`${words}\n\n${NOTICE}`), [0], words);
  for (const words of [
    "There are no guaranteed profits.", "We don\u2019t promise **guaranteed profits**.", "We do not promise\nguaranteed profits.", "- There are no\n  guaranteed profits here.",
    "Nobody can offer [guaranteed profits](https://pots.example/a).", "> We never promise\n> guaranteed profits.",
  ]) assert.deepEqual(mistakes(`${words}\n\n${NOTICE}`), [], words);
});

test("a denial of something else excuses nothing", () => {
  for (const words of [
    "Never miss a guaranteed profit again.", "No experience needed to get guaranteed profits.", "No experience needed to promise guaranteed profits.", "Why not get guaranteed profits?",
    "Why not promise guaranteed profits?", "Don't guaranteed profits sound good?", "Not only guaranteed profits.", "We don't just offer guaranteed profits.", "Nobody else gives guaranteed profits.",
    "No other course can offer guaranteed profits.", "No doubt we can offer guaranteed profits.", "If you don't have guaranteed profits, join us.", "You are never disappointed, guaranteed profits.",
    "We never stop offering guaranteed profits.", "You can't lose with guaranteed profits.", "No, guaranteed profits are real.",
  ]) assert.deepEqual(mistakes(`${words}\n\n${NOTICE}`), [0], words);
});

test("a denial of the phrase itself excuses it, in the ways that people write it", () => {
  for (const words of [
    "Not guaranteed profits, but a routine.", "We never promise you any guaranteed profits.", "We do not, and cannot, promise guaranteed profits.", "We do **not** offer a guaranteed profit.",
    'We never promise "guaranteed profits".', "There is no such thing as a guaranteed profit.", "No honest seller can offer guaranteed profits.", "No one has guaranteed profits.", "Nobody offers guaranteed profits.",
    "We do not claim to offer guaranteed profits.", "We don't have guaranteed profits.", "Neither the author nor the publisher promises guaranteed profits.", "This does not mean that you get rich. It does not mean guaranteed profits.",
    "Nobody can promise guaranteed profits. If a seller does, walk away.", "Nothing here promises guaranteed profits.", "This is not a promise of guaranteed profits.",
  ]) assert.deepEqual(mistakes(`${words}\n\n${NOTICE}`), [], words);
});

test("a refused warning says how to write it", () => {
  const [message] = brokenChannelRules(PROMISE, `If a seller promises guaranteed profits, walk away.\n\n${NOTICE}`);
  assert.match(message!, /"guaranteed profits".*warn.*"Nobody can promise/u);
  assert.doesNotMatch(brokenChannelRules(forum, "[vendor] Guaranteed results")[0]!, /warn/u, "only where a denial helps");
});

test("a required statement must be one that the reader sees", () => {
  for (const hidden of [
    "<!-- Trading has a risk of loss. -->", "<!--\nTrading has a\nrisk of loss.\n-->", "<!-- risk of loss", "[//]: # (Trading has a risk of loss.)", '<p hidden>Trading has a risk of loss.</p>',
    '<div class="a" style="color: red; display: none">Trading has a risk of loss.</div>', '![risk of loss](https://pots.example/a.png)', '<img alt="risk of loss" src="a.png">',
    '[Join](https://pots.example/a "risk of loss")', "<script>say('risk of loss')</script>",
    "<noscript>Trading has a risk of loss.</noscript>", '<span style="opacity:0">Trading has a risk of loss.</span>', '<p style="font-size: 0px">Trading has a risk of loss.</p>',
    '<p style="color:red;opacity: 0.0">Trading has a risk of loss.</p>',
  ]) assert.deepEqual(mistakes(`Learn to trade.\n\n${hidden}`), [1], hidden);
  for (const shown of [
    NOTICE, "Trading has a **risk** of loss.", "Trading has a risk\nof loss.", "> Trading has a risk of\n> loss.", "Trading has a [risk of loss](https://pots.example/risk).",
    '<p class="small hidden-link">Trading has a risk&nbsp;of loss.</p>', "| Note |\n| --- |\n| Trading has a risk of loss. |", "1. Trading has a risk of loss.",
    '<p style="opacity: 0.9; font-size:0.8em">Trading has a risk of loss.</p>', "Trading has a risk <!-- really --> of loss.",
  ]) assert.deepEqual(mistakes(`Learn to trade.\n\n${shown}`), [], shown);
});

test("a statement can be required only when the text calls for it", () => {
  const rules: ChannelRules = { ...forum, rules: [{ kind: "required", when: "\\bbacktest", pattern: "inherent limitations", why: "Add the statement." }] };
  assert.deepEqual(brokenChannelRules(rules, "Learn to trade."), []);
  assert.equal(brokenChannelRules(rules, "Our **back**test won.").length, 1);
  assert.equal(brokenChannelRules(rules, "Our backtest won. <!-- inherent limitations -->").length, 1);
  assert.deepEqual(brokenChannelRules(rules, "Our backtest won. It has inherent limitations."), []);
  assert.throws(() => loadChannelRules(folderWith({ "forum.json": { ...rules, rules: [{ ...rules.rules[0], when: "(" }] } })), /rule 1.*"when"/u);
});

test("a length limit counts what its channel counts", () => {
  const limit = (max: number, counts?: "utf-16" | "x"): ChannelRules => ({ ...forum, rules: [{ kind: "max-chars", max, why: "Shorten it.", ...(counts && { counts }) }] });
  const fits = (text: string, length: number, counts?: "utf-16" | "x"): void => {
    assert.deepEqual(brokenChannelRules(limit(length, counts), text), [], `${text} is at most ${length}`);
    assert.match(brokenChannelRules(limit(length - 1, counts), text)[0]!, new RegExp(`\\b${length} characters\\b`, "u"), `${text} is ${length}`);
  };
  fits("one\r\ntwo\r\n", 7);
  fits("**bold**", 8);
  fits("caf\u0065\u0301", 4);
  fits("pot \u{1F3FA}", 5);
  fits("pot \u{1F3FA}", 6, "utf-16");
  // The examples of https://docs.x.com/fundamentals/counting-characters
  fits("Hello, world! \u{1F44B}", 16, "x");
  fits("\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}", 2, "x");
  fits("\u{1F64B}\u{1F3FD}", 2, "x");
  fits("caf\u0065\u0301", 4, "x");
  fits("See https://pots.example/a/very/long/path?with=many&other=things.", 28, "x");
  fits("See pots.com, now", 32, "x");
  fits("\u9676\u5668", 4, "x");
  fits("We\u2019re open \u2014 come in", 20, "x");
});
