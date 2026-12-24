import assert from "node:assert/strict";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { check } from "../src/schema.ts";
import { tools } from "../src/tools.ts";
import { CONTEXT, post, validated } from "./support/validate.ts";
import { workshop, type Workshop } from "./support/workshop.ts";

const ROOT = join(import.meta.dirname, "..");
const MODULE = "trading-education";
const none = { id: "none", version: "0" };

let shop: Workshop;
before(async () => {
  shop = await workshop();
  cpSync(join(ROOT, "niches"), join(shop.host.plugin, "niches"), { recursive: true });
});
after(() => shop.close());

const file = (product: string): string => join(shop.host.project, "launch", product, "package.json");
const niche = (product: string): unknown => JSON.parse(readFileSync(file(product), "utf8")).niche;
const start = (product: string, change: object = {}): Promise<any> => shop.call("gtm_start", { product, title: "Order Book Course", goal: "Fifty students", niche: MODULE, ...change });
/** What is wrong with the package record. A new package always lacks its metrics. */
const wrong = (state: { problems: { rule: string; where: string; message: string }[] }): string[] =>
  state.problems.filter((p) => p.rule !== "metric-complete").map((p) => `${p.rule} ${p.where} ${p.message}`);
const weak = (state: { weakPoints: { id: string }[] }): string[] => state.weakPoints.map(({ id }) => id).filter((id) => id.startsWith("niche:"));

test("a start without a niche is asked for one", () => {
  const { description, input } = tools(shop.host)["gtm_start"]!;
  assert.match(check(input, { product: "course", title: "Course", goal: "Fifty students" }).join(), /niche/u);
  assert.deepEqual(check(input, { product: "course", title: "Course", goal: "Fifty students", niche: "none" }), []);
  assert.match(JSON.stringify([description, input]), /trading-education/u, "the modules there are");
});

test("a niche that does not exist is refused with the names of those that do", async () => {
  await assert.rejects(start("course", { niche: "traiding" }), /no niche module "traiding".*trading-education.*"none"/su);
});

test("a package without a niche says so, and names the module whose words it uses", async () => {
  assert.deepEqual(weak(await start("tiles", { title: "Tile Log", niche: "none" })), ["niche:none"]);
  const state = await start("futures-course", { title: "Futures Trading Course", niche: "none" });
  assert.deepEqual(weak(state), ["niche:none", `niche:${MODULE}`]);
  assert.match(state.weakPoints.find((point: { id: string }) => point.id === `niche:${MODULE}`).message, /"futures".*"trading".*gtm_start/isu);
  assert.deepEqual(weak(await start("named-course", { title: "Futures Trading Course" })), []);
});

test("the words count wherever the package says them", () => {
  const ids = (change: Parameters<typeof validated>[0]): string[] => validated(change).report.weak.map(({ id }) => id).filter((id) => id.startsWith("niche:"));
  assert.deepEqual(ids(() => {}), []);
  assert.deepEqual(ids((d) => void (d.meta.niche = none)), ["niche:none", "niche:pottery-studios"]);
  const quiet = (d: Parameters<typeof post>[0]): void => {
    d.meta.niche = none;
    for (const claim of d.claims) claim.text = claim.text.replaceAll("glazes", "colours").replaceAll("kiln schedules", "plans");
    post(d, "Lose no card.");
  };
  assert.deepEqual(ids(quiet), ["niche:none"]);
  assert.deepEqual(ids((d) => { quiet(d); post(d, "Lose no **Kiln\nschedules**."); }), ["niche:none", "niche:pottery-studios"]);
  assert.deepEqual(ids((d) => { quiet(d); d.fields.icp.buyer = { value: "Teachers of pottery", claims: ["c-paper"] }; }), ["niche:none", "niche:pottery-studios"]);
  assert.equal(CONTEXT.niches.size, 1);
});

test("returning with another niche changes it, and the log says so", async () => {
  await start("signals", { niche: "none" });
  const untouched = readFileSync(file("signals"), "utf8");
  await start("signals", { niche: "none", title: "Another name" });
  assert.equal(readFileSync(file("signals"), "utf8"), untouched);
  const state = await start("signals");
  assert.deepEqual(niche("signals"), { id: MODULE, version: JSON.parse(readFileSync(join(ROOT, "niches", MODULE, "rules.json"), "utf8")).version });
  assert.deepEqual(wrong(state), []);
  assert.match(readFileSync(join(file("signals"), "../decisions.tsv"), "utf8"), /niche from.*none.*trading-education/iu);
});

test("a niche that was changed by hand is noticed, and starting again repairs it", async () => {
  await start("mentoring");
  const meta = JSON.parse(readFileSync(file("mentoring"), "utf8"));
  writeFileSync(file("mentoring"), JSON.stringify({ ...meta, niche: none }));
  const state = await shop.call("gtm_check", { product: "mentoring" });
  assert.match(wrong(state).join("\n"), /^record-seal package\.json .*gtm_start.*$/u);
  assert.deepEqual(wrong(await start("mentoring")), []);
  assert.deepEqual(JSON.parse(readFileSync(file("mentoring"), "utf8")), meta);
});

test("a package from before the seal is taken over by starting again", async () => {
  await start("older", { niche: "none" });
  const { seal: _, ...meta } = JSON.parse(readFileSync(file("older"), "utf8"));
  writeFileSync(file("older"), JSON.stringify(meta));
  assert.equal(wrong(await shop.call("gtm_check", { product: "older" })).length, 1);
  assert.deepEqual(wrong(await start("older", { niche: "none" })), []);
});

test("a package whose niche module is gone says what to do", async () => {
  await start("orphan");
  const { seal: _, ...meta } = JSON.parse(readFileSync(file("orphan"), "utf8"));
  writeFileSync(file("orphan"), JSON.stringify(shop.host.sealer.seal({ ...meta, niche: { id: "bakery", version: "1.0.0" } })));
  await assert.rejects(shop.call("gtm_check", { product: "orphan" }), /"bakery".*gtm_start/su);
  assert.deepEqual(wrong(await start("orphan")), []);
});

test("a rule file may hold words, and an empty list is a mistake", async () => {
  const folder = join(shop.host.plugin, "niches", "bakery");
  mkdirSync(folder, { recursive: true });
  const rules = JSON.parse(readFileSync(join(ROOT, "niches", MODULE, "rules.json"), "utf8"));
  writeFileSync(join(folder, "rules.json"), JSON.stringify({ ...rules, words: [] }));
  assert.doesNotThrow(() => tools(shop.host), "a mistake in one module does not take the tools away");
  await assert.rejects(start("bread", { niche: "bakery" }), /"words"/u);
  writeFileSync(join(folder, "rules.json"), JSON.stringify({ ...rules, words: ["bread"] }));
  assert.deepEqual(weak(await start("bread", { title: "Bread and Trading", niche: "bakery" })), [`niche:${MODULE}`]);
});
