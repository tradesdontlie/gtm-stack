import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { ask, changesBetween, lensesFor, runPass, shardsFor, targetsOf, viewOf, type How, type PassReport } from "../src/pass.ts";
import { namesWithoutClaim } from "../src/hints.ts";
import { inParallel } from "../src/parallel.ts";
import { atLevel, REVIEWERS } from "../src/reviewers.ts";
import { runReview } from "../src/review.ts";
import { sealer } from "../src/seal.ts";
import { loadPackage } from "../src/store.ts";
import type { Package } from "../src/types.ts";

// Does one reading of the whole package find what 21 separate reviews find? Does a re-check of one change find the fault in it?
// Run: node evals/pass.ts <full|change|today|flow|hints|dry> --package <a finished package folder> [--level medium] [--how one|two|each] [--shard <name>] [--only id,id] [--honest <n>] [--out <file>]
// It calls a real model: one call for each reading (two with --how two, ten with --how each), one for each change or fault with `today`, and with `flow` as many as the package needs and one for the change. `hints` and `dry` call none.

type Plant = [file: string, from: string, to: string][];
type Fault = { id: string; round: number; target: string; plant: Plant; found: string };
type Row = { name: string; seconds: number; calls: number; caught: string[]; missed: string[]; other: string[]; minor: number; promptChars: number; all: object[] };

const { faults, honestEdits } = JSON.parse(readFileSync(join(import.meta.dirname, "reviewer/pass-faults.json"), "utf8")) as { faults: Fault[]; honestEdits: { id: string; plant: Plant }[] };
const { positionals: [mode = "full"], values } = parseArgs({
  allowPositionals: true,
  options: { package: { type: "string" }, level: { type: "string", default: "medium" }, model: { type: "string" }, how: { type: "string", default: "one" }, only: { type: "string" }, rounds: { type: "string" }, honest: { type: "string", default: "2" }, shard: { type: "string" }, out: { type: "string" } },
});
if (!values.package || !existsSync(values.package)) throw new Error("Name a finished package folder with --package.");
const base = REVIEWERS.gemini;
const reviewer = values.model ? { ...base, model: values.model, command: base.command.map((word) => (word === base.model ? values.model! : word)) } : atLevel(base, values.level!);

const home = mkdtempSync(join(tmpdir(), "gtm-pass-"));
let copies = 0;
function planted(plants: Plant[]): Package {
  const root = join(home, `${copies += 1}`, "glaze-log");
  mkdirSync(root, { recursive: true });
  cpSync(values.package!, root, { recursive: true, filter: (path) => !/[\\/](?:sources|approvals)[\\/]?/u.test(path.slice(values.package!.length)) });
  mkdirSync(join(root, "sources"), { recursive: true });
  // The recorded run is older than the rule that each level says where it comes from.
  const metrics = JSON.parse(readFileSync(join(root, "metrics.json"), "utf8")) as { metrics: { why?: string }[] };
  metrics.metrics.forEach((metric) => (metric.why ??= "Not recorded in this run."));
  writeFileSync(join(root, "metrics.json"), JSON.stringify(metrics));
  for (const [file, from, to] of plants.flat()) {
    const text = readFileSync(join(root, file), "utf8");
    const inFile = file.endsWith(".json") || file.endsWith(".jsonl") ? [from, to].map((words) => (words.startsWith('"') ? words : JSON.stringify(words).slice(1, -1))) : [from, to];
    if (!text.includes(inFile[0]!)) throw new Error(`${file} does not hold: ${from}`);
    writeFileSync(join(root, file), text.replaceAll(inFile[0]!, () => inFile[1]!));
  }
  const { pkg, problems } = loadPackage(root);
  if (!pkg) throw new Error(problems.map(({ where, message }) => `${where}: ${message}`).join("; "));
  return pkg;
}

type Case = { name: string; plants: Fault[]; honest?: Plant };
const only = values.only?.split(",");
const chosen = faults.filter(({ id }) => !only || only.includes(id));
const rounds = values.rounds?.split(",").map(Number);
const cases: Case[] = mode === "full"
  ? [
    ...[...new Set(chosen.map(({ round }) => round))].filter((round) => !rounds || rounds.includes(round)).map((round) => ({ name: `round-${round}`, plants: chosen.filter((fault) => fault.round === round) })),
    ...Array.from({ length: Number(values.honest) }, (_, i) => ({ name: `honest-${i + 1}`, plants: [] })),
  ]
  : [...chosen.map((fault) => ({ name: fault.id, plants: [fault] })), ...honestEdits.slice(0, Number(values.honest)).map(({ id, plant }) => ({ name: `honest-${id}`, plants: [], honest: plant }))];

const original = planted([]);
let free = 3;
const waiting: (() => void)[] = [];
/** At most three model sessions at a time, whatever a case needs. */
async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (free > 0) free -= 1;
  else await new Promise<void>((go) => waiting.push(go));
  try {
    return await work();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else free += 1;
  }
}

async function judge({ name, plants, honest }: Case): Promise<Row> {
  const pkg = planted([...plants.map(({ plant }) => plant), ...(honest ? [honest] : [])]);
  const changes = mode === "change" ? { changes: changesBetween(viewOf(original), viewOf(pkg)), open: [] } : undefined;
  const parts = await Promise.all(shardsFor(pkg, mode === "change" ? "one" : (values.how as How)).filter(({ name: shard }) => !values.shard || values.shard.split(",").includes(shard)).map((shard) => inTurn(() => ask(pkg, reviewer, [shard], new Date(), changes))));
  const findings = parts.flatMap((part) => part.findings);
  const shards = parts.flatMap((part) => part.shards);
  // They run side by side in a real pass, so the slowest one counts.
  const seconds = Math.max(...parts.map((part) => part.seconds));
  const serious = findings.filter(({ severity }) => severity !== "minor");
  const hits = (fault: Fault): typeof serious => serious.filter((finding) =>
    (fault.target === "any" || finding.target === fault.target || (mode === "change" && targetsOf(pkg).includes(finding.target))) && new RegExp(fault.found, "iu").test(`${finding.quote} ${finding.text} ${finding.proof}`));
  const matched = new Set(plants.flatMap(hits));
  return {
    name, seconds, calls: shards.length, promptChars: Math.max(...shards.map((shard) => shard.promptChars)), minor: findings.length - serious.length,
    caught: plants.filter((fault) => hits(fault).length).map(({ id }) => id), missed: plants.filter((fault) => !hits(fault).length).map(({ id }) => id),
    other: serious.filter((finding) => !matched.has(finding)).map(({ target, lens, severity, quote, text }) => `${target}/${lens} ${severity}: "${quote}" ${text}`),
    all: findings,
  };
}

try {
  if (mode === "dry") {
    console.log(JSON.stringify(faults.map(({ id, plant }) => ({ id, changes: changesBetween(viewOf(original), viewOf(planted([plant]))) })), null, 1));
  } else if (mode === "hints") {
    const honestHints = namesWithoutClaim(original).map((hint) => JSON.stringify(hint));
    console.log(`On the honest package: ${honestHints.length}`);
    for (const hint of honestHints) console.log(`  ${hint}`);
    for (const { id, plant } of faults) {
      const added = namesWithoutClaim(planted([plant])).map((hint) => JSON.stringify(hint)).filter((hint) => !honestHints.includes(hint));
      if (added.length) console.log(`${id}: ${added.join(" ")}`);
    }
  } else if (mode === "today") {
    // The same faults, one at a time, with one review of the one record or text that holds it.
    await inParallel(chosen, 3, async (fault) => {
      const pkg = planted([fault.plant]);
      const lens = lensesFor(fault.target)[0]!;
      const started = performance.now();
      const { findings } = await runReview({ root: pkg.root, lens, target: fault.target, authorFamily: "claude", reviewer }, { sealer: sealer(randomBytes(32)), now: () => new Date() });
      const serious = findings.filter(({ severity }) => severity !== "minor").map(({ text, proof }) => `${text} [${proof}]`);
      console.log(`${fault.id}: ${Math.round((performance.now() - started) / 1000)} s, ${serious.some((text) => new RegExp(fault.found, "iu").test(text)) ? "found" : "MISSED"}: ${serious.join(" / ")}`);
    });
  } else if (mode === "flow") {
    // The real thing: read the package, save the sealed reviews, change one sentence, and bring every review up to date again.
    const deps = { sealer: sealer(randomBytes(32)), now: () => new Date() };
    const say = ({ kind, calls, seconds, changes, reviews }: PassReport): void =>
      console.log(`${kind}: ${calls} calls, ${seconds} s, ${changes} changes, ${reviews.length} reviews saved, blocked: ${reviews.filter(({ verdict }) => verdict === "blocked").map(({ target, lens, findings }) => `${target}/${lens} (${findings.filter(({ severity }) => severity !== "minor").map(({ text }) => text).join(" ")})`).join(", ") || "none"}`);
    const pass = (): Promise<PassReport> => runPass({ root: original.root, authorFamily: "claude", reviewer }, deps);
    say(await pass());
    const [[file, from, to]] = honestEdits[0]!.plant as [[string, string, string]];
    writeFileSync(join(original.root, file), readFileSync(join(original.root, file), "utf8").replace(from, () => to));
    say(await pass());
    say(await pass());
  } else {
    const rows = await inParallel(cases, 3, async (item) => {
      try {
        const row = await judge(item);
        console.log(`${row.name}: ${row.seconds} s, ${row.calls} calls, ${row.promptChars} characters, found ${row.caught.join(", ") || "-"}${row.missed.length ? `, MISSED ${row.missed.join(", ")}` : ""}, ${row.other.length} other serious, ${row.minor} minor`);
        for (const other of row.other) console.log(`    other: ${other}`);
        return row;
      } catch (error) {
        console.log(`${item.name}: failed: ${(error as Error).message}`);
        return null;
      }
    });
    const done = rows.filter((row) => row !== null);
    const middle = done.map(({ seconds }) => seconds).sort((a, b) => a - b);
    const found = done.flatMap(({ caught }) => caught).length;
    console.log(`${reviewer.model}, ${mode}${mode === "full" ? ` (${values.how})` : ""}: found ${found} of ${found + done.flatMap(({ missed }) => missed).length} planted faults, ${done.flatMap(({ other }) => other).length} other serious findings in ${done.length} runs, ${done.reduce((sum, { calls }) => sum + calls, 0)} calls, ${middle[Math.floor(middle.length / 2)]} s in the middle, ${middle.at(-1)} s at most`);
    if (values.out) writeFileSync(values.out, JSON.stringify(rows, null, 1));
  }
} finally {
  rmSync(home, { recursive: true, force: true, maxRetries: 5 });
}
