#!/usr/bin/env node
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { localHost } from "../../src/host.ts";
import { inParallel } from "../../src/parallel.ts";
import { inspect, type Engine } from "../engine.ts";
import type { Text } from "../gates/review.ts";
import { GATES, isSerious, type Finding, type Gate } from "../kernel/job.ts";
import { briefOf } from "./planted.ts";

// Runs the whole review on texts written by hand to fail at one gate, and on drafts that were ready for their owner.
// node copy/evals/known.ts --in <private folder>

export type Weak = { id: string; brief: string; gate: Gate; by: "code" | "reader"; text: string };
export type Strong = { id: string; brief?: string; voice: string; source: string; text: string };
const load = <T>(name: string): T => JSON.parse(readFileSync(join(import.meta.dirname, name), "utf8")) as T;
export const weak = (): Weak[] => load<Weak[]>("weak.json");
export const strong = (): Strong[] => load<Strong[]>("strong.json");
const AT_ONCE = 7;

async function reviewAll(engine: Engine, folder: string, texts: readonly { id: string; brief: string; text: string }[]): Promise<Map<string, Finding[]>> {
  const groups = [...Map.groupBy(texts, ({ brief }) => brief)];
  const lists = await inParallel(groups, AT_ONCE, async ([brief, group]) => {
    const { findings } = await inspect(engine, briefOf(engine, brief), folder, group.map(({ text }, i): Text => ({ id: `T${i + 1}`, text })));
    return group.map(({ id }, i) => [id, findings[i]!.filter(isSerious)] as const);
  });
  return new Map(lists.flat());
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { in: { type: "string" } } });
  if (!values.in) throw new Error("Name a private folder with --in.");
  const folder = resolve(values.in);
  mkdirSync(join(folder, "calls"), { recursive: true });
  const engine: Engine = { host: localHost(folder) };
  const failing = weak();
  const drafts = strong().flatMap(({ id, brief, text }) => (brief ? [{ id, brief, text }] : []));
  const [bad, good] = await Promise.all([reviewAll(engine, folder, failing), reviewAll(engine, folder, drafts)]);
  const show = ({ from, gate, severity, ruling, quote, defect }: Finding): string => `    ${from} ${gate} ${severity} ${ruling}: "${quote.slice(0, 90)}" ${defect}`;
  const caught = failing.filter(({ id, gate }) => bad.get(id)!.some((finding) => finding.gate === gate));
  const first = failing.filter(({ id, gate }) => GATES.find((each) => bad.get(id)!.some((finding) => finding.gate === each)) === gate);
  console.log(`Weak texts: ${caught.length} of ${failing.length} caught at the gate they were written for, ${first.length} of them at that gate first.`);
  for (const { id, gate } of failing.filter((each) => !caught.includes(each))) console.log([`  missed ${id} (${gate})`, ...bad.get(id)!.map(show)].join("\n"));
  const alarmed = drafts.filter(({ id }) => good.get(id)!.length);
  console.log(`Ready drafts: ${drafts.length - alarmed.length} of ${drafts.length} without a serious finding.`);
  for (const { id } of alarmed) console.log([`  ${id}`, ...good.get(id)!.map(show)].join("\n"));
}
