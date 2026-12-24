import assert from "node:assert/strict";
import { test } from "node:test";
import { addressesIn, placeOf } from "../../src/addresses.ts";
import { sha256 } from "../../src/canonical.ts";
import type { Draft } from "../support/package.ts";
import { post, validated } from "../support/validate.ts";

/** The addresses that the rule refuses in a text. */
const refused = (text: string, change: (draft: Draft) => void = () => {}): string[] =>
  validated((draft) => { post(draft, `${text}\n`); change(draft); }).report.problems
    .filter(({ rule }) => rule === "asset-links").map(({ message }) => /(?:The address|the link) (.+?) (?:stands|leads)/u.exec(message)![1]!);
/** The owner's list with more lines. */
const owned = (...lines: string[]) => (draft: Draft): void => source(draft, "sources/facts.csv", (text) => `${text}${lines.join("\n")}\n`);
const onThePage = (html: string) => (draft: Draft): void => source(draft, "sources/rival.html", (text) => text.replace("</body>", `${html}</body>`));
function source(draft: Draft, file: string, change: (text: string) => string): void {
  draft.files[file] = change(draft.files[file]!);
  for (const entry of draft.sources) if (entry.kind === "source" && entry.file === file) entry.sha256 = sha256(draft.files[file]);
}

test("an address is known from a saved page, a link on it or a file of the owner", () => {
  for (const known of [
    "https://potledger.example/pricing", "https://potledger.example/pricing/?utm_source=mail#top", "https://PotLedger.example/pricing", "https://www.potledger.example/pricing",
    "https://potledger.example/sign-up", "https://forum.example/a", "https://glazelog.example/2026/7-best-kilns",
  ]) assert.deepEqual(refused(`Go to ${known}. [Read it](${known}) first.`), [], known);
  for (const unknown of [
    "https://potledger.example", "https://potledger.example/pric", "https://potledger.example/Pricing", "https://potledger.example/sign", "https://glazelog.example/sign-up",
    "https://forum.example/ab", "https://forum.example.evil.example/a", "https://potledger.example/pricing?next=https://evil.example/join", "https://potledger.example:8443/pricing",
  ]) assert.deepEqual(refused(`[Read it](${unknown}) first. Or go to ${unknown}.`), [unknown]);
});

test("no way to write an address hides it", () => {
  for (const [text, address] of [
    ["Join at evil.example/join today.", "https://evil.example/join"], ["Join at www.evil.studio today.", "https://www.evil.studio"], ["Join at evil.com.", "https://evil.com"],
    ["Join at evil.studio/join.", "https://evil.studio/join"], ["Join at evil.example:8080/join.", "https://evil.example:8080/join"],
    ["[Join](//evil.example/join)", "//evil.example/join"], ["[Join](https:evil.example/join)", "https:evil.example/join"], ["[Join](https:/evil.example/join)", "https:/evil.example/join"],
    ["[Join](https&#58;//evil.example/join)", "https://evil.example/join"], ["[Join](https&colon;//evil.example/join)", "https://evil.example/join"],
    ["[Join][1]\n\n[1]: //evil.example/join", "//evil.example/join"], ["![Join](//evil.example/a.png)", "//evil.example/a.png"],
    ['<a href="//evil.example/join">Join</a>', "//evil.example/join"], ["<a href='//evil.example/join'>Join</a>", "//evil.example/join"], ["<a href=//evil.example/join>Join</a>", "//evil.example/join"],
    ['<a href="&#104;ttps://evil.example/join">Join</a>', "https://evil.example/join"], ['<form action="//evil.example/join">', "//evil.example/join"],
    ['<img srcset="https://pots.example/ana.png 1x, //evil.example/ana.png 2x">', "//evil.example/ana.png"],
    ["Join at evil\u200B.example/join.", "https://evil.example/join"], ["Write to sales@evil.example.", "mailto:sales@evil.example"], ["[Write](mailto:sales@evil.example)", "mailto:sales@evil.example"],
    ["[Join](https\\://evil.example/join)", "https://evil.example/join"], ["<a href=\"ht\ttps://evil.example/join\">Join</a>", "ht\ttps://evil.example/join"],
    ['<a title=">" href="//evil.studio">Join</a>', "//evil.studio"], ['<meta http-equiv="refresh" content="0;url=//evil.studio">', "https://evil.studio"], ['<img data-src="//evil.studio/a.png">', "//evil.studio/a.png"],
    ["Join at https://pots.example'@evil.example/join.", "https://pots.example'@evil.example/join"], ['Join at https://pots.example"@evil.example/join.', 'https://pots.example"@evil.example/join'],
    ["Join at https://pots.example/ana.png@evil.example/join.", "https://pots.example/ana.png@evil.example/join"], ["Join at https://pots.example@evil.example/join.", "https://pots.example@evil.example/join"],
  ] as const) assert.ok(addressesIn(text).includes(address), `${text} gives ${addressesIn(text).join(" and ")}`);
  assert.deepEqual(refused("Join at https://pots.example/ana.png{claim:c-price}.evil.example/join."), ["https://pots.example/ana.png.evil.example/join"], "a marker is gone when the text goes out");
  assert.deepEqual(refused("[Join](//evil.example/join)"), ["//evil.example/join"]);
});

test("a link that nobody can follow in thought is refused", () => {
  for (const target of ["/join", "join.html", "javascript:go()", "ftp://pots.example/ana.png", "tel:5550100", "https://pots.example@evil.example/", "mailto:ana@pots.example?bcc=me@evil.example"]) {
    assert.equal(placeOf(target), null, target);
    assert.ok(refused(`<a href="${target}">Join</a>`, owned("mail,ana@pots.example", "me,me@evil.example")).includes(target), target);
  }
  assert.deepEqual(refused("[See the prices](#prices)"), []);
});

test("a blank is no address, but it does not hide the site before it", () => {
  assert.deepEqual(refused('[Join]({fill:the signup link}) or <a href="{fill:the signup link}">join</a> at {fill:the signup link}.'), []);
  assert.deepEqual(refused("Join at https://evil.example/{fill:the link of the group}."), ["https://evil.example/#blank"]);
});

test("what chooses the content of a page has to be the same", () => {
  const change = owned("film,https://videos.example/watch?v=OURS&list=2", "short,https://short.example/AbCd", "app,https://app.example/#/room/ours");
  for (const known of ["https://videos.example/watch?list=2&v=OURS&utm_medium=mail", "https://videos.example/watch", "https://short.example/AbCd", "https://app.example/#/room/ours"]) assert.deepEqual(refused(`See ${known}`, change), [], known);
  for (const other of ["https://videos.example/watch?v=STRANGER&list=2", "https://short.example/aBcD", "https://app.example/#/room/stranger"]) assert.deepEqual(refused(`See ${other}`, change), [other]);
});

test("an address counts however a source writes it", () => {
  const change = (draft: Draft): void => {
    owned("Our site is www.glazelog.example/signup and our start page is https://töpferei.example/über-uns!", "**https://glazelog.example/faq**, `https://glazelog.example/news`: read them", "mail,Hello@GlazeLog.example")(draft);
    onThePage('<a href="/">Home</a> <a href="https://shop.example:443/a">Shop</a> <a href="https://site.example/rock&amp;roll">Rock</a> <a href="https://kilns.example/wiki/Kiln_(pottery)">Kilns</a>')(draft);
    onThePage("<a href='join'>Join</a> <a href=\"./plans\">Plans</a> <script>{\"next\":\"\\/tour\",\"film\":\"https:\\/\\/films.example\\/kiln?a=1\\u0026b=2\"}</script>")(draft);
  };
  for (const known of [
    "https://www.glazelog.example/signup", "glazelog.example/signup", "https://töpferei.example/über-uns", "https://glazelog.example/faq", "https://glazelog.example/news", "hello@glazelog.example",
    "https://potledger.example/join", "https://potledger.example/plans", "https://potledger.example/", "https://shop.example/a", "https://site.example/rock&roll", "https://kilns.example/wiki/Kiln_(pottery)", "https://potledger.example/tour", "https://films.example/kiln?a=1&b=2",
  ]) assert.deepEqual(refused(`See ${known} (${known})${known.startsWith("https:") ? ` or [this](${known})` : ""}.`, change), [], known);
  assert.deepEqual(refused("See https://evil.example/join", onThePage("<!-- https://evil.example/join -->")), ["https://evil.example/join"], "nobody sees a comment");
});

test("words with a dot are no addresses", () => {
  for (const text of [
    '<button data-action="open-menu">Menu</button>', "Read notes.md and prices.csv first.", "It opens at 9 a.m./ET and costs $2.50/month.", "We use Node.js, e.g.this one.", "Ends at 5.Then it starts.", "Ask Mr.Lee and/or Ana.",
    '<!doctype html PUBLIC "-//W3C//DTD XHTML 1.0//EN" "http://www.w3.org/TR/xhtml1.dtd"><html xmlns="http://www.w3.org/1999/xhtml">',
  ]) assert.deepEqual(addressesIn(text), [], text);
});

test("a changed file, an error page and a page without encryption prove nothing more than they show", () => {
  const spare = (status: number, html = '<a href="https://spare.example/a">A</a>') => (draft: Draft): void => {
    draft.files["sources/spare.html"] = html;
    draft.sources.push({ kind: "source", origin: "captured", file: "sources/spare.html", url: "https://spare.example/", finalUrl: "https://spare.example/", status, at: "2026-06-10T09:00:00.000Z", sha256: sha256(html) });
  };
  assert.deepEqual(refused("See https://spare.example/ and https://spare.example/a", spare(200)), []);
  assert.deepEqual(refused("See https://spare.example/ and https://spare.example/a", spare(404)), ["https://spare.example/", "https://spare.example/a"]);
  assert.deepEqual(refused("See https://evil.example/join", (draft) => { spare(200)(draft); draft.files["sources/spare.html"] = '<a href="https://evil.example/join">Join</a>'; }), ["https://evil.example/join"]);
  assert.deepEqual(refused("See http://potledger.example/pricing"), ["http://potledger.example/pricing"]);
  const old = owned("old,http://old.example/shop");
  assert.deepEqual(refused("See http://old.example/shop or https://old.example/shop", old), []);
});
