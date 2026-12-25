#!/usr/bin/env node
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { localHost } from "../../src/host.ts";
import { inParallel } from "../../src/parallel.ts";
import { codeFindings } from "../engine.ts";
import { judgePacket, needsRuling, readRulings, type Text } from "../gates/review.ts";
import { ask } from "../kernel/ask.ts";
import { briefOf } from "./planted.ts";

// Asks the real judge what code cannot read: is this a made-up example or a promise that starts like one, a plain question or an invented testimonial?
// node copy/evals/examples.ts --in <private folder>

/** Examples and questions may stand. Claims and testimonials are made up and may not. */
const MAY_STAND = { example: true, question: true, claim: false, testimonial: false };
export type Case = { is: keyof typeof MAY_STAND; text: string };
export const cases = (): Case[] => JSON.parse(readFileSync(join(import.meta.dirname, "examples.json"), "utf8")) as Case[];
const TOGETHER = 3;

if (import.meta.main) {
  const { values } = parseArgs({ options: { in: { type: "string" } } });
  if (!values.in) throw new Error("Name a private folder with --in.");
  const folder = resolve(values.in);
  mkdirSync(join(folder, "calls"), { recursive: true });
  const here = briefOf({ host: localHost(folder) }, "direct-response");
  // A job shows the judge three texts at once. Examples and claims stand side by side, so one cannot give the other away.
  const all = cases().sort((a, b) => (a.text < b.text ? -1 : 1));
  const groups = Array.from({ length: Math.ceil(all.length / TOGETHER) }, (_, i) => all.slice(i * TOGETHER, (i + 1) * TOGETHER));
  const ruled = (await inParallel(groups, 6, async (group) => {
    const texts = group.map(({ text }, i): Text => ({ id: `T${i + 1}`, text }));
    const open = texts.flatMap(({ id, text }) => codeFindings(here, text).filter((finding) => finding.gate === "veracity" && needsRuling(finding)).map((finding) => ({ ...finding, text: id })));
    const rulings = open.length ? (await ask(folder, judgePacket(here.desk, texts, open), (answer) => readRulings(answer, open, here.desk.request))).value : [];
    return group.map((each, i) => ({ ...each, stopped: open.flatMap((finding, n) => (finding.text === `T${i + 1}` && rulings[n]!.ruling !== "dismissed" ? [finding.quote] : [])) }));
  })).flat();
  for (const [kind, mayStand] of Object.entries(MAY_STAND)) {
    const own = ruled.filter((each) => each.is === kind);
    const right = own.filter(({ stopped }) => mayStand === (stopped.length === 0));
    console.log(`${kind}: ${right.length} of ${own.length} ${mayStand ? "passed" : "stopped"}.`);
    for (const { text, stopped } of own.filter((each) => !right.includes(each))) console.log(`  ${stopped.join(", ") || "nothing stopped"}: ${text}`);
  }
}
