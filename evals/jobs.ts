import { readFileSync } from "node:fs";
import { join } from "node:path";
import { askReviewer, REVIEWERS } from "../src/reviewers.ts";
import { jobTable } from "../src/jobs.ts";

// Does an agent that sees only the list of jobs in `gtm_go` name the right one?
// Run: node evals/jobs.ts <phone|blind|cases>... It asks a real model once for each file, with all requests in one prompt.

type Case = { request: string; job: string };
await Promise.all(process.argv.slice(2).map(async (name) => {
  const { cases } = JSON.parse(readFileSync(join(import.meta.dirname, `router.${name}.json`), "utf8")) as { cases: Case[] };
  const started = Date.now();
  const answer = await askReviewer(REVIEWERS.claude, `Each request below came from a different person. Judge each one alone. Name the job it asks for:\n\n${jobTable()}\nnone: Not about marketing, selling or launching something. Bookkeeping, law, code repairs, staff and devices are none, also when they mention customers or ads.\n\n${cases.map(({ request }, i) => `${i + 1}. ${request}`).join("\n")}\n\nAnswer with one line for each request: its number, a space and the name of the job. No explanation.`, 300_000);
  const named = new Map([...answer.matchAll(/^\s*(\d+)[.:)\s]+`?([a-z:-]+)/gmu)].map((m) => [Number(m[1]), m[2]]));
  const wrong = cases.flatMap(({ request, job }, i) => (named.get(i + 1) === job ? [] : [`  ${job} went to ${named.get(i + 1) ?? "nothing"}: ${request}`]));
  console.log(`${name}: ${cases.length - wrong.length} of ${cases.length} right (${(100 * (1 - wrong.length / cases.length)).toFixed(1)}%), in ${Math.round((Date.now() - started) / 1000)} s\n${wrong.join("\n")}`);
}));
