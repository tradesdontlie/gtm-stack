import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { before, test } from "node:test";
import { projectChannels, type Run } from "../src/autogtm.ts";
import { runCli } from "../src/cli.ts";
import { tools } from "../src/tools.ts";
import type { Host } from "../src/workspace.ts";
import { approvedPackage } from "./support/approved.ts";

let host: Host;
let root: string;
before(async () => { ({ host, root } = await approvedPackage()); });

const ZERO = { turns: 0, sends: 0, perTask: 0, daily: 0, monthly: 0, armed: false };
const REPORT = { simulated: true, asOf: Date.parse("2026-06-15T12:00:00Z"), totals: { delivered: 12, events: { signup: 8, sale: 0 } } };
/** Stands in for AutoGTM: keeps what it was sent and prints `answers`. */
function fake(answers: Record<string, unknown>): { run: Run; sent: { args: string[]; input: string | undefined }[] } {
  const sent: { args: string[]; input: string | undefined }[] = [];
  return { sent, run: (args, input) => { sent.push({ args, input }); return JSON.stringify(answers[args[0]!]); } };
}
const cli = (run: Run | undefined, ...args: string[]) => runCli(["autogtm", "--in", host.project, ...args], () => host, run ? { autogtm: run } : {});

test("an approved package goes over with every limit written out as zero", async () => {
  const { run, sent } = fake({ create: { product: { limits: ZERO } } });
  const { text, code } = await cli(run, "create", "glaze-log", "https://glazelog.example");
  assert.equal(code, 0, text);
  assert.deepEqual(sent[0]!.args, ["create", "-"]);
  const { brief, limits } = JSON.parse(sent[0]!.input!);
  assert.deepEqual(limits, ZERO);
  assert.deepEqual([brief.id, brief.url], ["glaze-log", "https://glazelog.example"]);
  assert.deepEqual(brief.channels, ["reddit"]);
});

test("the owner has to give the product's own address", async () => {
  const { run, sent } = fake({});
  for (const site of [[], ["glazelog"], ["https://user:secret@glazelog.example"]]) assert.equal((await cli(run, "create", "glaze-log", ...site)).code, 2);
  assert.deepEqual(sent, []);
});

test("limits that AutoGTM opened are reported as a failure", async () => {
  const { text, code } = await cli(fake({ create: { product: { limits: { ...ZERO, sends: 10 } } } }).run, "create", "glaze-log", "https://glazelog.example");
  assert.equal(code, 2);
  assert.match(text, /at zero: sends/u);
});

test("no other command is ever sent", async () => {
  const { run, sent } = fake({});
  for (const command of ["deliver", "approve", "limits", "mcp", "apply", "next-action", "toString", ""]) {
    const { text, code } = await cli(run, command, "glaze-log");
    assert.equal(code, 2, command);
    assert.match(text, /Only these are: create, status, outcomes/u);
  }
  assert.deepEqual(sent, []);
});

test("nothing is read from a ledger that is not a simulation", async () => {
  for (const command of ["status", "outcomes"]) {
    const { text, code } = await cli(fake({ [command]: { ...REPORT, simulated: false } }).run, command, "glaze-log");
    assert.equal(code, 2);
    assert.match(text, /not say that this ledger is a simulation/u);
  }
  assert.equal((await cli(undefined, "setup", "/tmp/x.sqlite", "--", "gtm", "--live")).code, 2);
});

test("a simulated outcome comes back as a sealed source, and can never be recorded as a market result", async () => {
  const { text, code } = await cli(fake({ outcomes: REPORT }).run, "outcomes", "glaze-log");
  assert.equal(code, 0, text);
  const file = /Saved (\S+):/u.exec(text)![1]!;
  assert.match(readFileSync(join(root, "results", file), "utf8"), /No real buyer did any of this/u);

  const record = (evidence: string) => tools(host).gtm_outcome!.run({
    product: "glaze-log",
    outcome: { kind: "metric", metric: "m-activated", numerator: 8, denominator: 12, day: "2026-06-15", evidence, source: { file, quote: "signup: 8 from 12 delivered" }, words: { numerator: "signup: 8", denominator: "12 delivered" } },
  });
  await assert.rejects(async () => record("market"), /came out of a rehearsal/u);
  await record("simulated");
  assert.match(readFileSync(join(root, "results/outcomes.jsonl"), "utf8"), /"evidence":"simulated"/u);
});

test("a rehearsal without outcomes saves nothing", async () => {
  const { text } = await cli(fake({ outcomes: { ...REPORT, totals: { delivered: 3, events: { signup: 0 } } } }).run, "outcomes", "glaze-log");
  assert.match(text, /nothing was saved/u);
});

test("a package that changed after the owner's yes is not handed over", async () => {
  const { run, sent } = fake({ create: { product: { limits: ZERO } } });
  const { host: other, root: changed } = await approvedPackage();
  writeFileSync(join(changed, "assets/a-post.md"), "Another text");
  const { text, code } = await runCli(["autogtm", "create", "glaze-log", "https://glazelog.example", "--in", other.project], () => other, { autogtm: run });
  assert.equal(code, 2);
  assert.match(text, /Only an approved package/u);
  assert.deepEqual(sent, []);
});

test("every channel we have rules for has a name in AutoGTM", () => {
  const ours = readdirSync(new URL("../channels", import.meta.url)).map((file) => file.replace(".json", ""));
  assert.equal(projectChannels(ours).length, ours.length);
  assert.throws(() => projectChannels(["studio-forum"]), /no channel for "studio-forum"/u);
});
