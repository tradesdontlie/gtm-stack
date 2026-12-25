import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { firstBrokenRow, parseLedger } from "../src/ledger.ts";
import { tools } from "../src/tools.ts";
import { WRITER, writePlan } from "../src/writer.ts";
import { workshop, type Workshop } from "./support/workshop.ts";

// The writer is a small program here, which puts files into its folder and says nothing.

const REQUEST = "Take Glaze Log to market. It costs $19 a month, and $& is no pattern.";
const FILES = { "brief.md": "# Glaze Log\n\nGlaze Log costs $19 a month.\n", "1-studio-forum.md": "Glaze Log keeps your recipes.\n", "sources.md": "The price: your request.\n" };

let shop: Workshop;
let root: string;
/** Runs `then` in the folder of the writer, with the task in `task`. */
const writer = (then: string): void => {
  shop.host.writer = [process.execPath, "-e", `const { readFileSync, writeFileSync, appendFileSync } = require("node:fs"); let task = ""; process.stdin.on("data", (d) => (task += d)).on("end", () => { ${then} })`];
};
const puts = (files: Record<string, string>): string => `for (const [name, text] of Object.entries(${JSON.stringify(files)})) writeFileSync("launch/" + name, text);`;
const inPlan = (): string[] => (existsSync(join(root, "plan")) ? readdirSync(join(root, "plan")).sort() : []);

beforeEach(async () => {
  shop = await workshop();
  mkdirSync(join(shop.host.plugin, "skills/gtm-mode"), { recursive: true });
  writeFileSync(join(shop.host.plugin, "skills/gtm-mode/launch-writer.txt"), "The founder asks:\n\n{request}\n\nPut it into the launch folder.\n");
  // Finds the words of the brief in what the owner asked for, and calls everything else plain talk.
  shop.host.reviewers = { claude: { family: "claude", model: "fake", command: [process.execPath, "-e", `let t = ""; process.stdin.on("data", (d) => (t += d)).on("end", () => {
    if (t.includes("Report only mistakes")) return console.log("[]");
    const [, id] = /^### (S\\d+): request\\.txt/m.exec(t) ?? [];
    const facts = [], rest = [];
    for (const [, n, sentence] of t.matchAll(/^(\\d+) \\| (.*)$/gm)) sentence.includes("$19") ? facts.push({ n: +n, proof: [{ in: id, words: "It costs $19 a month" }] }) : rest.push(+n);
    console.log(JSON.stringify({ facts, rest }));
  })`] } };
  await shop.call("gtm_start", { title: "Glaze Log", goal: "3 paid studios by July", niche: "none" });
  root = join(shop.host.project, "launch/glaze-log");
  await shop.call("gtm_supply", { file: shop.factsFile, name: "facts", note: "Numbers from the owner" });
});
afterEach(() => shop.close());

test("the writer gets the request and the owner's files, and what it writes is checked in the same call", async () => {
  const seen = join(shop.host.project, "seen.txt");
  writer(`${puts(FILES)} writeFileSync(${JSON.stringify(seen)}, task + readFileSync("owner/facts.csv", "utf8"));`);
  const before = readdirSync(tmpdir()).filter((name) => name.startsWith("gtm-write-"));
  const { written, points, statements, folder } = await shop.call("gtm_write", { request: REQUEST });
  assert.deepEqual(written.files, ["1-studio-forum.md", "brief.md", "sources.md"]);
  assert.deepEqual(inPlan(), written.files);
  assert.equal(folder, join(root, "plan"));
  const notes = readFileSync(seen, "utf8");
  assert.ok(notes.includes(REQUEST) && notes.includes(readFileSync(shop.factsFile, "utf8")), notes);
  assert.equal(statements.unproven, 0, `the owner's own words in the request prove the price: ${JSON.stringify(points)}`);
  assert.ok(statements.proven >= 1);
  const log = parseLedger(readFileSync(join(root, "decisions.tsv"), "utf8"));
  assert.ok(firstBrokenRow(log) === null && log.some(({ actor, decision }) => actor === "program" && decision === "Write the first version"));
  assert.deepEqual(readdirSync(tmpdir()).filter((name) => name.startsWith("gtm-write-")).filter((name) => !before.includes(name)), []);
});

test("a package that is already written is never written over", async () => {
  writer(puts(FILES));
  await shop.call("gtm_write", { request: REQUEST });
  writer(puts({ "brief.md": "Another one.\n" }));
  await assert.rejects(async () => shop.call("gtm_write", { request: REQUEST }), /already has files, so nothing was written/u);
  assert.equal(readFileSync(join(root, "plan/brief.md"), "utf8"), FILES["brief.md"]);
});

test("when no writer can start or it writes nothing, the session gets the whole task for itself", async () => {
  shop.host.writer = ["no-such-program"];
  const { files, stopped, task, next } = await shop.call("gtm_write", { request: REQUEST });
  assert.deepEqual([files, inPlan()], [[], []]);
  assert.match(stopped, /writer program "no-such-program" is not installed/u);
  assert.ok(task.includes(REQUEST) && next.includes(join(root, "plan")) && next.includes(join(root, "sources")));

  writer("");
  assert.match((await shop.call("gtm_write", { request: REQUEST })).stopped, /without writing a file/u);
  assert.equal(readdirSync(join(root, "sources")).filter((name) => name.startsWith("request")).length, 1, "the same request is saved once");
});

test("what a writer finished before it stopped counts", async () => {
  writer(`${puts(FILES)} process.exit(1);`);
  const { written } = await shop.call("gtm_write", { request: REQUEST });
  assert.match(written.stopped, /stopped with code 1/u);
  assert.deepEqual(inPlan(), written.files);
});

test("the writer names its files as it likes, and what no reader can check goes to the owner under its own heading", async () => {
  writer(`require("node:fs").mkdirSync("launch/fix"); ${puts({ "0_BRIEF.md": FILES["brief.md"], "Messages.md": FILES["1-studio-forum.md"], "sums_and_sources.md": FILES["sources.md"], "sample.csv": "a,b\n", "fix/HOW-TO.md": "Run fix.py.\n" })}`);
  const { written, points } = await shop.call("gtm_write", { request: REQUEST });
  assert.deepEqual([written.files, written.extras], [["0_BRIEF.md", "Messages.md", "sums_and_sources.md"], ["extras/fix/HOW-TO.md", "extras/sample.csv"]]);
  assert.deepEqual(points, [], "the program knows which file is which");
  await shop.call("gtm_propose", {
    kind: "launch", spendCapUsd: 0, expires: "2026-07-20T12:00:00Z",
    actions: [{ id: "post", type: "publish", channel: "studio-forum", what: "Post the text once.", undo: "Delete the post.", asset: "messages", on: "2026-06-20" }],
    numbers: [{ name: "Paid studios", unit: "count", target: 3, stop: 1, on: "2026-07-10", readFrom: "the list of orders" }],
  });
  assert.match(readFileSync(join(root, "brief.md"), "utf8"), /Nobody checked these files\. They are for you, and no action may send them\n\n- extras\/fix\/HOW-TO\.md\n- extras\/sample\.csv/u);
});

test("a writer that takes too long is stopped", async () => {
  writer("setInterval(() => {}, 1000);");
  assert.match((await writePlan(shop.host, "glaze-log", REQUEST, 300)).stopped!, /gave no answer within 0 seconds/u);
});

test("a second call while the writer works waits for the same package", async () => {
  const count = join(shop.host.project, "count.txt");
  writer(`appendFileSync(${JSON.stringify(count)}, "x"); setTimeout(() => { ${puts(FILES)} }, 200);`);
  const { gtm_write } = tools(shop.host);
  const input = { product: "glaze-log", request: REQUEST };
  const [one, two] = await Promise.all([gtm_write!.run(input), gtm_write!.run(input)]);
  assert.equal(one, two);
  assert.equal(readFileSync(count, "utf8"), "x");
});

test("a failed check does not lose the files", async () => {
  writer(puts(FILES));
  shop.host.reviewers = { claude: { family: "claude", model: "fake", command: ["no-such-program"] } };
  const { written, next } = await shop.call("gtm_write", { request: REQUEST });
  assert.deepEqual(inPlan(), written.files);
  assert.match(next, /nobody has checked them yet: No reviewer could be asked.*Call gtm_check/su);
});

test("the real writer can start no program and gets none of the user's settings", () => {
  const after = (flag: string): string => WRITER[WRITER.indexOf(flag) + 1]!;
  assert.equal(WRITER.includes("--safe-mode") && WRITER.includes("--strict-mcp-config") && after("--setting-sources") === "", true);
  assert.equal(after("--permission-mode"), "acceptEdits");
  for (const shell of ["Bash", "PowerShell", "default"]) assert.ok(!after("--tools").split(",").includes(shell) && !after("--allowedTools").split(",").includes(shell));
});
