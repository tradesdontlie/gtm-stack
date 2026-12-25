#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { localHost } from "../../src/host.ts";
import { save, saveJson } from "../../src/workspace.ts";
import { begin, run } from "../engine.ts";
import { OWN_WAY } from "../gates/review.ts";
import { latest, versions, type Draft, type Finding, type Plan, type Request } from "../kernel/job.ts";
import { listJobs, openJob, record, type Opened } from "../kernel/store.ts";
import { costOf } from "../submission.ts";

// Runs the practice request of each style with real models, and writes down what happened as a worked example.
// A plan that is there already stays, because the test sets were written for it. Delete it to get a new one.
// node copy/examples/make.ts --in <private folder> [style ...]

const ROOT = import.meta.dirname;
const cell = (text: string): string => text.replace(/\s*\n\s*/gu, " / ").replaceAll("|", "\\|");
const row = ({ gate, severity, quote, defect, from, ruling }: Finding): string =>
  `| ${from} | ${gate} | ${severity} | ${cell(quote) || "the whole text"} | ${cell(defect)} | ${ruling} |`;

function round(draft: Draft, i: number): string {
  const { findings } = draft.verdicts[i]!;
  const title = i ? `After revision ${i}` : "First review";
  if (!findings.length) return `${title}: no findings.`;
  return `${title}:\n\n| Found by | Gate | Severity | Passage | Defect | Ruling |\n| --- | --- | --- | --- | --- | --- |\n${findings.map(row).join("\n")}`;
}

const quoted = (text: string): string => text.split("\n").map((line) => `> ${line}`.trimEnd()).join("\n");
const list = (lines: readonly string[]): string => lines.map((line) => `- ${line}`).join("\n");

export function workedExample({ job, folder }: Opened): string {
  const { request, plan, picks } = job;
  const drafts = [...versions(job), ...job.drafts.filter((draft) => !versions(job).includes(draft))];
  const { calls, seconds, usd } = costOf(folder);
  const angles = plan!.angles.map(({ idea, chance }, i) => `${i + 1}. ${picks!.angles.includes(i) ? "**Picked.** " : ""}${idea}${idea === OWN_WAY ? "" : ` (${Math.round(chance * 100)}%)`}`);
  const parts = [
    `# Worked example: ${request.style}`,
    `This is a practice job. ${request.product} does not exist, and the facts are made up. The texts below came from the models, and nobody edited them.`,
    `## The request\n\n${request.product}, ${request.what}. For ${request.reader}. Channel: ${request.channel}. Action: ${request.action.do}.\n\n${list(request.facts.map(({ id, text }) => `${id}: ${text}`))}`,
    `## The plan\n\n- Reader: ${plan!.reader}\n- Promise: ${plan!.promise}\n- Voice: ${plan!.voice}. ${plan!.why}\n\nCriteria:\n\n${list(plan!.criteria)}`,
    `Angles, with how likely a writer is to take each one. The judge picked the marked ones, and the first writer got none.\n\n${angles.join("\n")}`,
    ...drafts.map((draft) => [
      `## Draft ${draft.id}`, `Angle: ${plan!.angles[draft.angle]!.idea}`, ...draft.verdicts.map((_, i) => round(draft, i)),
      `The text as it reaches the owner${draft.state === "ready" ? "" : ", with its open findings"}:\n\n${quoted(latest(draft))}`,
    ].join("\n\n")),
    `## Cost\n\n${calls} model calls, ${seconds} seconds of model time and $${usd.toFixed(2)} at list price. The reviewer reports no price, so its calls are not in the sum.`,
  ];
  return `${parts.join("\n\n")}\n`;
}

async function make(style: string, project: string): Promise<string> {
  const engine = { host: localHost(project) };
  const request = JSON.parse(readFileSync(join(ROOT, style, "request.json"), "utf8")) as Request;
  const from = Date.now();
  const known = listJobs(engine.host).find((each) => openJob(engine.host, each).job.request.style === style);
  const id = known ?? begin(engine, request).id;
  const file = join(ROOT, style, "plan.json");
  if (!known && existsSync(file)) {
    const plan = JSON.parse(readFileSync(file, "utf8")) as Plan;
    const angles = plan.angles.some(({ idea }) => idea === OWN_WAY) ? plan.angles : [{ idea: OWN_WAY, chance: 1 }, ...plan.angles];
    record(engine.host, id, { kind: "planned", plan: { ...plan, angles } });
  }
  await run(engine, id);
  const opened = openJob(engine.host, id);
  save(join(ROOT, style), "example.md", workedExample(opened));
  saveJson(join(ROOT, style), "plan.json", opened.job.plan);
  const states = opened.job.drafts.map((draft) => `${draft.id} ${draft.state} ${draft.rounds}`).join(", ");
  return `${style}: ${states}, ${costOf(opened.folder).calls} calls, ${Math.round((Date.now() - from) / 1000)} s`;
}

const JOBS_AT_ONCE = 3;
if (import.meta.main) {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { in: { type: "string" } } });
  if (!values.in) throw new Error("Name a private folder for the jobs with --in.");
  const project = resolve(values.in);
  const folders = readdirSync(ROOT, { withFileTypes: true }).filter((each) => each.isDirectory()).map(({ name }) => name);
  const open = positionals.length ? [...positionals] : folders;
  await Promise.all(Array.from({ length: JOBS_AT_ONCE }, async () => {
    for (let style = open.shift(); style; style = open.shift()) {
      const name = style;
      console.log(await make(name, project).catch((error: Error) => `${name}: ${error.message}`));
    }
  }));
}
