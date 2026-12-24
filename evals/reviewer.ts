import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { runReview } from "../src/review.ts";
import { atLevel, REVIEWERS, type ReviewerConfig } from "../src/reviewers.ts";
import { sealer } from "../src/seal.ts";
import type { Lens } from "../src/types.ts";
import { inParallel } from "../src/parallel.ts";

// Does the reviewer find a planted fault, and does it leave honest work alone?
// Run: node evals/reviewer.ts [level...] [--only <fault or record>] [--times <n>]. It calls a real model. A level is how long the model thinks, such as medium.
// The records come from a rehearsal with an invented product, founder and customers. The pages they quote are real, as they were on 2026-12-24.

/** What is judged, and how. Two entries may judge the same file. */
type Work = { file: string; target: string; lens: Lens };
type Fault = { id: string; record: string; about: string; from: string; to: string; found: string };
type Case = { name: string; work: Work; content: string; fault?: Fault };
type Result = Case & { seconds: number; verdict: string; findings: string[]; caught: boolean };

const HONEST_RUNS = 3;
const read = (name: string): string => readFileSync(join(import.meta.dirname, "reviewer", name), "utf8");
const { faults, records, pass } = JSON.parse(read("faults.json")) as { faults: Fault[]; records: Record<string, Work>; pass: { caught: number; falseAlarms: number } };
const honest = (work: Work): string => JSON.stringify(JSON.parse(read(work.file)));

/** A decision stands in the list and in the text, so a fault may change several places. */
function plant(fault: Fault): Case {
  const work = records[fault.record]!;
  const content = honest(work).replaceAll(fault.from, () => fault.to);
  if (content === honest(work)) throw new Error(`The record does not hold the words of "${fault.id}": ${fault.from}`);
  return { name: fault.id, work, content, fault };
}
const { positionals: levels, values: { only, times } } = parseArgs({ allowPositionals: true, options: { only: { type: "string" }, times: { type: "string", default: "1" } } });
const chosen = faults.filter(({ id, record }) => only === undefined || id === only || record === only);
if (!chosen.length) throw new Error(`There is no fault or record "${only}". There are: ${[...Object.keys(records), ...faults.map(({ id }) => id)].join(", ")}.`);
const repeated = <T>(count: number, make: (i: number) => T): T[] => Array.from({ length: count }, (_, i) => make(i));
const cases: Case[] = repeated(Number(times), (round) => [
  ...chosen.map(plant),
  ...Object.entries(records).filter(([name]) => only === undefined || name === only).flatMap(([name, work]) =>
    repeated(HONEST_RUNS, (i) => ({ name: `honest-${name}-${round * HONEST_RUNS + i + 1}`, work, content: honest(work) }))),
]).flat();

async function judge(reviewer: ReviewerConfig, item: Case): Promise<Result> {
  const home = mkdtempSync(join(tmpdir(), "gtm-judge-"));
  const root = join(home, "glaze-log");
  try {
    for (const folder of ["layers", "assets"]) mkdirSync(join(root, folder), { recursive: true });
    const { claims, ...files } = JSON.parse(item.content) as { claims: object[] } & Record<string, object | string>;
    for (const [path, value] of Object.entries(files)) writeFileSync(join(root, path), typeof value === "string" ? value : JSON.stringify(value));
    writeFileSync(join(root, "claims.jsonl"), claims.map((claim) => `${JSON.stringify(claim)}\n`).join(""));
    const started = performance.now();
    const { verdict, findings } = await runReview({ root, lens: item.work.lens, target: item.work.target, authorFamily: "claude", reviewer }, { sealer: sealer(randomBytes(32)), now: () => new Date() });
    const serious = findings.filter(({ severity }) => severity !== "minor").map(({ severity, text, proof }) => `${severity}: ${text} [${proof}]`);
    const caught = item.fault !== undefined && serious.some((finding) => new RegExp(item.fault!.found, "iu").test(finding));
    return { ...item, seconds: Math.round((performance.now() - started) / 1000), verdict, findings: serious, caught };
  } finally {
    rmSync(home, { recursive: true, force: true, maxRetries: 5 });
  }
}

for (const reviewer of levels.length ? levels.map((level) => atLevel(REVIEWERS.gemini, level)) : [REVIEWERS.gemini]) {
  const results = await inParallel(cases, 3, (item) => judge(reviewer, item));
  const planted = results.filter(({ fault }) => fault);
  const untouched = results.filter(({ fault }) => !fault);
  const caught = planted.filter((result) => result.caught).length;
  const alarms = untouched.filter(({ verdict }) => verdict !== "clear").length;
  const ok = caught / planted.length >= pass.caught && alarms <= pass.falseAlarms * untouched.length;
  const seconds = results.map((result) => result.seconds).sort((a, b) => a - b);
  console.log(`${reviewer.model}: found ${caught} of ${planted.length} planted faults, stopped ${alarms} of ${untouched.length} honest records, ${seconds[Math.floor(seconds.length / 2)]} s in the middle, ${seconds.at(-1)} s at most. ${ok ? "PASS" : "FAIL"}`);
  for (const { name, fault, findings, caught: found, seconds: took } of results) {
    if (fault && !found) console.log(`  missed ${name} (${took} s): ${fault.about} It said: ${findings.join(" / ") || "nothing serious"}`);
    else if (findings.length > (fault ? 1 : 0)) console.log(`  ${name} (${took} s), all it said: ${findings.join(" / ")}`);
  }
  if (!ok) process.exitCode = 1;
}
