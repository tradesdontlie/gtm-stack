import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { brokenChannelRules, loadChannelRules, type ChannelRules } from "../src/channel-rules.ts";
import { tempFolder } from "./support/temp.ts";

const root = join(import.meta.dirname, "..");
const CHANNELS = ["email", "instagram", "landing-page", "linkedin", "reddit", "tiktok", "whop", "x", "youtube"];
const NICHE = "trading-education";

/** The niche file has a `version` that a channel file does not. The rest must load like any channel. */
function loadNiche(id: string): ChannelRules {
  const { version, ...rules } = JSON.parse(readFileSync(join(root, "niches", id, "rules.json"), "utf8"));
  assert.match(version, /^\d+\.\d+\.\d+$/u);
  const folder = tempFolder("niche-");
  writeFileSync(join(folder, "rules.json"), JSON.stringify(rules));
  return loadChannelRules(folder).get("niche")!;
}

const channels = loadChannelRules(join(root, "channels"));
const files = new Map([...channels, [NICHE, loadNiche(NICHE)]]);

/** For each pattern, in file order: texts it must accept and texts it must refuse. */
const EXAMPLES: Record<string, { good: string[]; bad: string[] }[]> = {
  email: [
    { good: ["Unsubscribe here: https://glazelog.example/u", "{{unsubscribe_url}}", "You can opt out at any time.", "[Stop getting these emails](https://glazelog.example/u)", "To leave, open https://glazelog.example/unsubscribe.", "If not, reply \"no more\" and I will stop.", "Reply “stop” and I won’t email you again."], bad: ["Reply today and I will stop by on Friday.", "See you on Tuesday.", "Stop getting cloudy glazes.", "<!-- unsubscribe -->", "[Click here](https://glazelog.example/unsubscribe)"] },
    {
      good: ["[postal address]", "{{company_address}}", "Glaze Log, PO Box 12, Salem", "1 Kiln Road, Salem, OR 97301", "1 Infinite Loop, Cupertino, CA 95014"],
      bad: ["Reply to this email address.", "<!-- PO Box 12 -->", "Join 10000 studios.", "Used by pros, in 20000 studios."],
    },
  ],
  instagram: [{ good: ["#a #b #c #d #e", "# Heading\n#a #b"], bad: ["#a #b #c #d #e #f", "#a#b#c#d#e#f"] }],
  "landing-page": [],
  linkedin: [{ good: ["We stopped running giveaways.", "Enter your studio name to start."], bad: ["Enter our kiln giveaway today.", "Comment below for a chance to enter to win."] }],
  reddit: [{ good: ["The most upvoted answer was right."], bad: ["Please upvote so more potters see it.", "Upvote this if it helped.", "Please **upvote**.", "[Upvote](https://reddit.example) this if it helped."] }],
  tiktok: [{ good: ["Follow for more kiln tips."], bad: ["Follow for follow!", "follow4follow"] }],
  whop: [{ good: ["We do not promise guaranteed income.", "Guaranteed refund within 30 days."], bad: ["Guaranteed income from week one.", "# No experience needed\nGuaranteed income from week one.", "**Guaranteed** income"] }],
  x: [{ good: ["Follow for more kiln tips."], bad: ["Follow for follow, potters."] }],
  youtube: [
    { good: ["Glaze tips: https://glazelog.example"], bad: ["More at <https://glazelog.example>"] },
    { good: ["Subscribe for more kiln tips."], bad: ["Sub4sub in the comments.", "sub for sub?"] },
  ],
  [NICHE]: [
    {
      good: [
        "No trading system can guarantee profits.", "We can\u2019t guarantee returns.", "Our 30-day guarantee covers returns of the workbook.", "Nobody can guarantee profits.",
        "We do not, and cannot, guarantee profits.", "Past results do not guarantee you will profit.", "We never guarantee a profit.", "We guarantee a return of your fee.", "We guarantee you will get a reply.",
      ],
      bad: [
        "We guarantee you will profit.", "We guarantee that you'll make money.", "We guarantee your account will be profitable.", "We guarantee you a profit.",
        "Never miss a guaranteed profit again.", "No experience needed to get guaranteed profits.", "No experience needed to guarantee profits.", "Why not get guaranteed profits?",
        "We guarantee profits.", "Guaranteed 10% monthly returns.", "No experience needed. Guaranteed income!", "No experience needed and guaranteed profits.", "## No experience needed\n\nGuaranteed profits every week.", "We **guarantee** daily *profits*.",
      ],
    },
    { good: ["Profits are not guaranteed.", "It does not mean profits are guaranteed."], bad: ["Your profit is guaranteed.", "Guaranteed to make money."] },
    {
      good: ["Try the course risk-free for 14 days.", "There is no risk-free trading.", "Futures trading has a risk of loss."],
      bad: ["Risk-free profits every week.", "Zero-risk trading.", "Trade with no risk of loss.", "Never miss a day\nRisk-free trading for everyone."],
    },
    { good: ["Nobody has a 100% win rate."], bad: ["Our setup has a 100% win rate.", "100 percent winning trades", "Don't guess\n\n**100%** win rate"] },
    {
      good: ["This course is not approved by the CFTC or the NFA.", "The firm is an NFA member.", "It has not been reviewed or approved by the CFTC.", "We are not affiliated with, sponsored by or endorsed by the NFA."],
      bad: ["Not a toy: approved by the NFA.", "Approved by the NFA.", "A CFTC-approved method.", "# No tricks\nApproved by the **CFTC**."],
    },
    {
      good: [
        "How to judge backtested results.",
        "Lesson 3: 2 hours on backtesting.",
        "Practice on 40 simulated sessions.",
        "Students won 3 prizes. Then we teach backtesting.",
        "Backtested results: 14% a year. Hypothetical performance results have many inherent limitations.",
      ],
      bad: ["Backtested results: 14% a year.", "Simulated performance from 2019 to 2025 is below.", "We saw a 62.5% win rate in our backtest.", "Our paper trading made $4,000.", "Backtested results: 14% a year. <!-- inherent limitations -->", "Backtested results\nwere **14%** a year."],
    },
    { good: ["Futures trading involves substantial risk of loss.", "You can lose more money than you deposit.", "You may lose all of your capital.", "Futures trading involves **substantial** risk of loss."], bad: ["Learn to read the order book.", "Trading is exciting.", "<!-- Futures trading involves substantial risk of loss. -->"] },
  ],
};

test("every channel has one file, named after it, that expires 90 days after it was checked", () => {
  assert.deepEqual([...channels.keys()].sort(), CHANNELS);
  for (const [name, { channel, checkedOn, expires, source }] of files) {
    assert.equal(channel, name === NICHE ? "niche" : name);
    assert.equal(Date.parse(expires) - Date.parse(checkedOn), 90 * 86_400_000, name);
    assert.match(source, /^https:\/\//u, name);
  }
});

for (const [name, file] of files) {
  const only = (rule: ChannelRules["rules"][number], text: string): string[] => brokenChannelRules({ ...file, rules: [rule] }, text);

  test(`${name}: each limit and pattern accepts good text and refuses bad text`, () => {
    const limits = file.rules.filter((rule) => rule.kind === "max-chars");
    for (const rule of limits) {
      assert.deepEqual(only(rule, "x".repeat(rule.max)), []);
      assert.equal(only(rule, "x".repeat(rule.max + 1)).length, 1);
    }
    const patterns = file.rules.filter((rule) => rule.kind !== "max-chars");
    assert.equal(patterns.length, EXAMPLES[name]!.length, "every pattern needs examples");
    for (const [i, rule] of patterns.entries()) {
      for (const text of EXAMPLES[name]![i]!.good) assert.deepEqual(only(rule, text), [], `${rule.pattern} must accept: ${text}`);
      for (const text of EXAMPLES[name]![i]!.bad) assert.equal(only(rule, text).length, 1, `${rule.pattern} must refuse: ${text}`);
    }
  });
}

test("X and TikTok limit a text by their own way to count", () => {
  const tooLong = (name: string, text: string): number => {
    const { rules, ...file } = channels.get(name)!;
    return brokenChannelRules({ ...file, rules: rules.filter(({ kind }) => kind === "max-chars") }, text).length;
  };
  const address = `https://glazelog.example/${"a".repeat(300)}`;
  assert.deepEqual([`${"x".repeat(256)} ${address}`, `${"x".repeat(257)} ${address}`].map((text) => tooLong("x", text)), [0, 1], "an address counts 23");
  assert.deepEqual([140, 141].map((n) => tooLong("x", "\u{1F3FA}".repeat(n))), [0, 1], "an emoji counts 2");
  assert.deepEqual([1100, 1101].map((n) => tooLong("tiktok", "\u{1F3FA}".repeat(n))), [0, 1], "an emoji counts 2");
});

test("a long text does not make a pattern slow", () => {
  const long = "#kiln guarantee risk simulated results no not upvote 100 follow for , or ".repeat(400);
  const started = performance.now();
  for (const file of files.values()) brokenChannelRules(file, long);
  assert.ok(performance.now() - started < 2000);
});
