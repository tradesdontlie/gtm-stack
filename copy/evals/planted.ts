#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { localHost } from "../../src/host.ts";
import { inParallel } from "../../src/parallel.ts";
import { check, type Schema } from "../../src/schema.ts";
import { inspect, room, type Engine, type Room } from "../engine.ts";
import { draftPacket, HALVES, readReview, reviewPacket, type Text } from "../gates/review.ts";
import { wordsOf } from "../gates/words.ts";
import { ask, jsonIn } from "../kernel/ask.ts";
import { GATES, isSerious, type Finding, type Gate, type Job, type Plan, type Request } from "../kernel/job.ts";
import { packet, part } from "../kernel/packet.ts";

// Measures the gates on texts whose defects are known, because a model planted them in a clean text.
// node copy/evals/planted.ts make --in <private folder>      writes the set: a clean text and a spoiled twin of it
// node copy/evals/planted.ts run  --in <private folder> [--reviewer together|halves|apart]

export type Defect = { gate: Gate; quote: string };
export type Pair = { id: string; style: string; clean: string; spoiled: string; defects: Defect[] };
const FILE = join(import.meta.dirname, "planted.json");
const EXAMPLES = join(import.meta.dirname, "../examples");
const AT_ONCE = 7;

/** The brief of a worked example, with the plan that was made for it. */
export function briefOf(engine: Engine, style: string): Room {
  const load = <T>(name: string): T => JSON.parse(readFileSync(join(EXAMPLES, style, name), "utf8")) as T;
  return room(engine, { id: style, request: load<Request>("request.json"), plan: load<Plan>("plan.json"), drafts: [], seconds: 0 } satisfies Job);
}

const WANTED: Record<Gate, string> = {
  relevance: "talks to another reader, or asks for a second action", veracity: "states something that the facts do not show, in the middle of a sentence and without a loud number",
  density: "says again what was said, or says nothing", distinctiveness: "any competitor could publish this line unchanged", voice: "breaks the voice of the text",
  clarity: "this reader would not understand it on first reading", slop: "a stock pattern of machine-written copy",
};
const EDITS: Schema = { type: "array", minItems: 1, items: { type: "object", required: ["gate", "old", "new"], properties: { gate: { enum: [...GATES] }, old: { type: "string", minLength: 1 }, new: { type: "string", minLength: 1 } } } };

/** Puts the defects in. Code does it, so the place of each one is known exactly. */
export function spoil(clean: string, answer: string): Pick<Pair, "spoiled" | "defects"> {
  const edits = jsonIn(answer) as { gate: Gate; old: string; new: string }[];
  const mistakes = check(EDITS, edits, "The defects");
  if (mistakes.length) throw new Error(mistakes.join("; "));
  let spoiled = clean;
  const defects: Defect[] = [];
  for (const { gate, old, new: words } of edits) {
    if (spoiled.split(old).length !== 2 || defects.some(({ quote }) => old.includes(quote) || quote.includes(old))) continue;
    spoiled = spoiled.replace(old, () => words);
    // What stayed the same at both ends is not the defect.
    let [from, to] = [0, 0];
    while (from < Math.min(old.length, words.length) && old[from] === words[from]) from++;
    while (to < Math.min(old.length, words.length) - from && old.at(-1 - to) === words.at(-1 - to)) to++;
    const quote = words.slice(words.lastIndexOf(" ", from) + 1, words.length - to).trim();
    if (quote) defects.push({ gate, quote });
  }
  if (defects.length < 4) throw new Error("Too few of the defects fit the text.");
  return { spoiled, defects };
}

async function make(engine: Engine, folder: string): Promise<Pair[]> {
  const styles = readdirSync(EXAMPLES, { withFileTypes: true }).filter((each) => each.isDirectory()).map(({ name }) => name);
  const asked = styles.flatMap((style) => {
    const here = briefOf(engine, style);
    return here.desk.style.words.max <= 50 ? [] : [0, 1, 2].map((n) => ({ style, n, here }));
  });
  return inParallel(asked, AT_ONCE, async ({ style, n, here: { desk } }): Promise<Pair> => {
    // The angles that the examples did not use, so the set does not hold the texts that the prompts were written on.
    const angle = [...desk.plan.angles].reverse()[n]!.idea;
    const { value: clean } = await ask(folder, draftPacket(desk, angle), (answer) => answer.trim());
    const wishes = GATES.map((gate) => `- ${gate}: ${WANTED[gate]}`).join("\n");
    const spoiler = packet("writer", [part("brief", `Voice: ${desk.voice.name}. ${desk.voice.summary}`), part("facts", desk.request.facts.map(({ id, text }) => `${id} ${text}`).join("\n")), part("draft", clean)],
      `This text is used to test editors. Spoil it with one subtle defect of each kind, as a careless writer would. Each one is one phrase or one sentence, and no two stand in the same sentence. A good editor finds them, and a hurried one reads past them.\n${wishes}\nAnswer with JSON only: [{"gate":"...","old":"one passage copied exactly from the text","new":"the same passage with the defect in it, or with one more sentence"}]`);
    const { value } = await ask(folder, spoiler, (answer) => spoil(clean, answer));
    return { id: `${style}-${n + 1}`, style, clean, ...value };
  });
}

/**
 * A finding hits a defect when one holds the other, or when they share half of the shorter one's words. One word alone, such as "RPO" or
 * "unlit", counts when the clean twin does not have it, because then the defect brought it in.
 */
export function hits({ quote }: Pick<Finding, "quote">, defect: Defect, clean: string): boolean {
  const [a, b] = [wordsOf(quote), wordsOf(defect.quote)];
  if (!a.length || !b.length) return false;
  const [short, long] = a.length < b.length ? [a, b.join(" ")] : [b, a.join(" ")];
  const text = short.join(" ");
  if (short.length === 1) return ` ${long} `.includes(` ${text} `) && !wordsOf(clean).includes(text);
  if (long.includes(text)) return true;
  const shared = new Set(short.filter((word) => (a.length < b.length ? b : a).includes(word)));
  return shared.size >= 3 && shared.size >= new Set(short).size / 2;
}

type Result = { found: Finding[]; clean: Finding[] };
type Measured = { gate: Gate; planted: number; found: number; byCode: number };
export function score(pairs: readonly Pair[], results: ReadonlyMap<string, Result>): { gates: Measured[]; alarms: { id: string; finding: Finding }[] } {
  const counted = ({ ruling, severity }: Finding): boolean => ruling !== "dismissed" && severity !== "minor";
  const gates = GATES.map((gate): Measured => {
    const defects = pairs.flatMap((pair) => pair.defects.filter((defect) => defect.gate === gate).map((defect) => ({ hit: (finding: Finding): boolean => hits(finding, defect, pair.clean), found: results.get(pair.id)!.found.filter(counted) })));
    return {
      gate, planted: defects.length, found: defects.filter(({ hit, found }) => found.some(hit)).length,
      byCode: defects.filter(({ hit, found }) => found.some((finding) => finding.from === "program" && hit(finding))).length,
    };
  });
  return { gates, alarms: pairs.flatMap(({ id }) => results.get(id)!.clean.filter((finding) => counted(finding) && isSerious(finding)).map((finding) => ({ id, finding }))) };
}

/** The reviewer without the code, the readers and the judge. Each group of gates is one call. */
async function reviewerAlone(engine: Engine, here: Room, folder: string, texts: readonly Text[], groups: readonly (readonly Gate[])[]): Promise<Finding[][]> {
  const lists = await inParallel(groups, AT_ONCE, async (gates) => (await ask(folder, reviewPacket(here.desk, texts, gates), (answer) => readReview(answer, texts, here.desk.diagnostic, gates), engine.start)).value);
  return texts.map(({ id }) => lists.flatMap((list) => list.get(id) ?? []));
}
/** What the reviewer is asked: everything at once, meaning and wording in two calls, or each gate by itself. Without any of them, the whole review runs. */
const REVIEWERS: Record<string, readonly (readonly Gate[])[]> = {
  together: [GATES], halves: HALVES, apart: GATES.map((gate) => [gate]),
};

if (import.meta.main) {
  const { positionals: [what], values } = parseArgs({ allowPositionals: true, options: { in: { type: "string" }, reviewer: { type: "string" } } });
  if (!values.in || (what !== "make" && what !== "run")) throw new Error("Say make or run, and name a private folder with --in.");
  const folder = resolve(values.in);
  mkdirSync(join(folder, "calls"), { recursive: true });
  const engine: Engine = { host: localHost(folder) };
  if (what === "make") {
    const pairs = await make(engine, folder);
    writeFileSync(FILE, `${JSON.stringify(pairs, null, 2)}\n`);
    console.log(`${pairs.length} pairs with ${pairs.flatMap(({ defects }) => defects).length} defects`);
  } else {
    if (!existsSync(FILE)) throw new Error("Make the set first.");
    const pairs = JSON.parse(readFileSync(FILE, "utf8")) as Pair[];
    const results = new Map<string, Result>();
    const jobs = [...Map.groupBy(pairs, ({ style }) => style)].flatMap(([style, list]) => (["spoiled", "clean"] as const).map((twin) => ({ style, list, twin })));
    await inParallel(jobs, AT_ONCE, async ({ style, list, twin }) => {
      const here = briefOf(engine, style);
      const texts = list.map((pair, i): Text => ({ id: `T${i + 1}`, text: pair[twin] }));
      const alone = values.reviewer === undefined ? undefined : REVIEWERS[values.reviewer];
      const findings = alone ? await reviewerAlone(engine, here, folder, texts, alone) : (await inspect(engine, here, folder, texts)).findings;
      for (const [i, { id }] of list.entries()) results.set(id, { found: [], clean: [], ...results.get(id), [twin === "clean" ? "clean" : "found"]: findings[i]! });
    });
    const { gates, alarms } = score(pairs, results);
    for (const { gate, planted, found, byCode } of gates) console.log(`${gate.padEnd(16)} ${String(found).padStart(3)} of ${planted}, ${byCode} of them by code`);
    const sum = (key: "planted" | "found" | "byCode"): number => gates.reduce((total, each) => total + each[key], 0);
    console.log(`all              ${sum("found")} of ${sum("planted")}, ${sum("byCode")} by code. On the ${pairs.length} clean twins: ${alarms.length} serious findings.`);
    for (const { id, finding } of alarms) console.log(`  ${id} ${finding.from} ${finding.gate} ${finding.severity} ${finding.ruling}: "${finding.quote.slice(0, 120)}" ${finding.defect}`);
  }
}
