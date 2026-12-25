import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { digest, fileDigest } from "../src/canonical.ts";
import { loadChannelRules } from "../src/channel-rules.ts";
import { inParallel } from "../src/parallel.ts";
import { check, type Schema } from "../src/schema.ts";
import type { Digest } from "../src/types.ts";
import type { Host } from "../src/workspace.ts";
import { exactFindings, repeatable, type Held } from "./gates/exact.ts";
import { lint } from "./gates/lint.ts";
import {
  acceptancePacket, applyFixes, draftPacket, fixPacket, fromLint, HALVES, judgePacket, needsRuling, pickPacket, planPacket, rankPacket, readAcceptance, readColdReading, readerPacket, readPick, readPlan, readRanking, readReview,
  readRulings, reviewPacket, settingOf, tell, withAgreement, withDoubts, withoutRepeats, type Desk, type Text,
} from "./gates/review.ts";
import { ask, limited, type Launch } from "./kernel/ask.ts";
import { inOrder, isFixable, isSettled, latest, PERMISSIONS, Refused, stage, surplus, type Draft, type Event, type Finding, type Job, type Plan, type Request } from "./kernel/job.ts";
import { alone, isJob, jobFolder, nameOf, openJob, record } from "./kernel/store.ts";
import { diagnostic, generative, type Diagnostic } from "./lexicon/lexicon.ts";
import { AWARENESS, chooseStyle, styles, type Style } from "./styles/style.ts";
import { choices, jobsOf } from "./taste.ts";
import { clash, OWNER, voices, type Voice } from "./voices/voice.ts";

/** Tests pass stand-ins for the models, the voices and the reviewers' half of the lexicon. */
export type Engine = { host: Host; start?: Launch; voices?: ReadonlyMap<string, Voice>; diagnostic?: readonly Diagnostic[] };
const AT_ONCE = 6;
/** The review was measured on three texts in one call, so no call gets more. */
const TOGETHER = 3;
/** A button or a headline is too short for a cold reader. */
export const SHORT = 50;
const ROOT = import.meta.dirname;

// --- What a job needs before it starts --------------------------------------------------

const LINE: Schema = { type: "string", minLength: 1 };
const QUOTES: Schema = { type: "array", items: { type: "object", required: ["text", "source"], properties: { text: LINE, source: LINE }, additionalProperties: false } };
const PHRASES: Schema = { type: "array", items: { type: "object", required: ["text", "source", "permission"], properties: { text: LINE, source: LINE, permission: { enum: [...PERMISSIONS] } }, additionalProperties: false } };
export const REQUEST = {
  type: "object", additionalProperties: false, required: ["product", "what", "reader", "awareness", "channel", "action", "facts", "language", "rivals"],
  properties: {
    product: LINE, what: LINE, reader: LINE, awareness: { enum: [...AWARENESS] }, channel: LINE, sender: LINE, style: LINE, voice: LINE, second: LINE, footer: LINE, note: LINE, current: LINE, shorten: { const: true }, practice: { const: true },
    action: { type: "object", required: ["do", "words"], properties: { do: LINE, words: { type: "array", items: LINE }, link: { type: "string", pattern: "^https?://\\S+$" } }, additionalProperties: false },
    facts: { type: "array", items: { type: "object", required: ["id", "text", "source"], properties: { id: { type: "string", pattern: "^[A-Za-z][A-Za-z0-9-]*$" }, text: LINE, source: LINE }, additionalProperties: false } },
    language: PHRASES, rivals: QUOTES,
    occasion: { type: "object", required: ["text", "source", "date", "why"], properties: { text: LINE, source: LINE, date: LINE, why: LINE, idea: LINE, answer: { const: true } }, additionalProperties: false },
  },
} satisfies Schema;

const known = (engine: Engine): ReadonlyMap<string, Voice> => engine.voices ?? voices(engine.host.home);

/** The voices that the job may use, best first. The owner's own voice outranks every default. */
export function voicesFor(request: Request, style: Style, all: ReadonlyMap<string, Voice>): Voice[] {
  const named = request.voice ?? (all.has(OWNER) && !all.get(OWNER)!.missing ? OWNER : undefined);
  return (named !== undefined ? [named] : style.voices).flatMap((id) => all.get(id) ?? []).filter((voice) => request.practice || !voice.missing);
}

/** Everything that is missing or wrong, in sentences that a person can act on. An empty list means that the job can start. */
export function whatIsMissing(request: unknown, all: ReadonlyMap<string, Voice>): string[] {
  const mistakes = check(REQUEST, request, "request");
  if (mistakes.length) return mistakes;
  const asked = request as Request;
  const style = chooseStyle(styles(), asked);
  if (!style) return [asked.style ? `There is no kind of text called "${asked.style}".` : `No kind of text fits the channel "${asked.channel}". Name one with "style": ${[...styles().keys()].join(", ")}.`];
  const main = voicesFor(asked, style, all);
  const second = asked.second === undefined ? undefined : all.get(asked.second);
  return [
    ...(asked.facts.length ? [] : ["Verified facts. Give at least one, with its source."]),
    ...(asked.language.length ? [] : ["The customers' own words. Give at least one phrase, with its source."]),
    ...(new Set(asked.facts.map(({ id }) => id)).size < asked.facts.length ? ["Two facts have the same ID."] : []),
    ...(main.length ? [] : [asked.voice ? `The voice "${asked.voice}" does not exist or is not complete yet.${all.get(asked.voice)?.missing ? ` ${all.get(asked.voice)!.missing}` : ""}` : "No voice for this kind of text is complete yet."]),
    ...(main[0] && main[0].samples.length < 2 && !asked.practice ? [`Real samples of the voice "${main[0].name}". It has fewer than two.`] : []),
    ...(asked.second !== undefined && !second ? [`There is no voice called "${asked.second}".`] : []),
    ...(second && main.length ? [main.map((voice) => clash(voice, second)).every(Boolean) ? clash(main[0]!, second)! : ""].filter(Boolean) : []),
  ];
}

export function mustBeComplete(engine: Engine, request: Request): Request {
  const missing = whatIsMissing(request, known(engine));
  if (missing.length) throw new Error(`This cannot start. Something is missing or wrong:\n${missing.map((line) => `- ${line}`).join("\n")}`);
  return request;
}

export function begin(engine: Engine, asked: Request, from?: string): Job {
  const request = mustBeComplete(engine, asked);
  const id = nameOf(request, from);
  if (isJob(engine.host, id)) return openJob(engine.host, id).job;
  try {
    return record(engine.host, id, { kind: "requested", id, request, ...(from !== undefined && { from }) });
  } catch (error) {
    // Another program began the same job in the same moment, and its record is as good.
    if (error instanceof Refused && isJob(engine.host, id)) return openJob(engine.host, id).job;
    throw error;
  }
}

// --- The material of one job ---------------------------------------------------------------

/** The files that decide what the gates say: everything in their folder, all that these import, the contracts, and this file. */
export function madeOf(): string[] {
  const found = new Set(["gates", "kernel/contracts"].flatMap((folder) => readdirSync(join(ROOT, folder)).map((name) => join(ROOT, folder, name))));
  for (const file of found) {
    if (file.endsWith(".ts")) for (const [, from] of readFileSync(file, "utf8").matchAll(/^import (?!type )[^;]* from "(\.[^"]+)"/gmu)) found.add(join(file, "..", from!));
  }
  return [...found, join(ROOT, "engine.ts")].sort();
}
let version: Digest | undefined;
/** Changes whenever a check, a prompt or a contract does. The program that runs was loaded once, so it is worked out once. */
const gateVersion = (): Digest => version ??= digest(madeOf().map((file) => [relative(ROOT, file).replaceAll("\\", "/"), fileDigest(readFileSync(file))]));

export type Room = { desk: Desk; held: Held; basis: (text: string) => Digest };
export function room(engine: Engine, job: Job): Room {
  const { request, plan } = job;
  if (!plan) throw new Error("The job has no plan yet.");
  const all = known(engine);
  const [style, voice, second] = [styles().get(plan.style), all.get(plan.voice), plan.second === undefined ? undefined : all.get(plan.second)];
  if (!style || !voice || (plan.second !== undefined && !second)) throw new Error("The style or a voice of this job no longer exists.");
  const desk: Desk = { request, plan, style, voice, ...(second && { second }), diagnostic: engine.diagnostic ?? diagnostic(), generative: generative() };
  const channel = loadChannelRules(join(engine.host.plugin, "channels")).get(request.channel) ?? null;
  const stand = digest([request, plan, style, voice, second ?? null, channel, desk.diagnostic, gateVersion()]);
  const others = [...all.values()].filter((other) => other !== voice);
  return { desk, held: { request, style, voice, others, channel, today: engine.host.now().toISOString().slice(0, 10) }, basis: (text) => digest([stand, text]) };
}

/** What code finds in a text, without a model. */
export const codeFindings = ({ desk, held }: Room, text: string): Finding[] =>
  [...exactFindings(text, held), ...fromLint(lint(text, desk.diagnostic, settingOf(desk), repeatable(desk.request)))];

// --- The steps -------------------------------------------------------------------------------

async function write(engine: Engine, job: Job, folder: string): Promise<Event[]> {
  const { desk } = room(engine, job);
  const open = job.picks!.angles.filter((angle) => !job.drafts.some((draft) => draft.angle === angle));
  return inParallel(open, AT_ONCE, async (angle): Promise<Event> => {
    const { value } = await ask(folder, draftPacket(desk, desk.plan.angles[angle]!.idea), (answer) => answer.replace(/^```\w*\n|\n```$/gu, "").trim(), engine.start);
    return { kind: "drafted", draft: `d${job.picks!.angles.indexOf(angle) + 1}`, angle, text: value };
  });
}

export type Inspected = { findings: Finding[][]; took: (string | undefined)[]; reviewer: { model: string; weaker: boolean } };
/** Takes some texts on one brief through every gate: code first, then a reviewer for all of them, a cold reader for each, and a judge for what is in doubt. */
export async function inspect({ start }: Engine, here: Room, folder: string, texts: readonly Text[]): Promise<Inspected> {
  const { desk } = here;
  if (!texts.length) return { findings: [], took: [], reviewer: { model: "code only", weaker: true } };
  const [reviews, readings] = await Promise.all([
    Promise.all(HALVES.map((gates) => ask(folder, reviewPacket(desk, texts, gates), (answer) => readReview(answer, texts, desk.diagnostic, gates), start))),
    desk.style.words.max > SHORT ? inParallel(texts, AT_ONCE, async ({ text }) => (await ask(folder, readerPacket(text, desk.request), (answer) => readColdReading(answer, text, desk.request), start)).value) : [],
  ]);
  const findings = texts.map(({ id, text }, i) => withDoubts(withAgreement(withoutRepeats([...codeFindings(here, text), ...reviews.flatMap(({ value }) => value.get(id) ?? []), ...(readings[i]?.findings ?? [])]))));
  const open = findings.flatMap((list, i) => list.filter(needsRuling).map((finding) => ({ ...finding, text: texts[i]!.id, finding })));
  if (open.length) {
    const rulings = await ask(folder, judgePacket(desk, texts, open.map(({ finding: _, ...rest }) => rest)), (answer) => readRulings(answer, open, desk.request), start);
    for (const [i, { finding }] of open.entries()) Object.assign(finding, rulings.value[i]);
  }
  return { findings: findings.map(inOrder), took: texts.map((_, i) => readings[i]?.took), reviewer: { model: [...new Set(reviews.map(({ model }) => model))].join(" and "), weaker: reviews.some(({ weaker }) => weaker) } };
}

/** Reviews every text of a job that waits for it. */
async function review(engine: Engine, job: Job, folder: string): Promise<Event[]> {
  const here = room(engine, job);
  const waiting = job.drafts.filter(({ state }) => state === "in review");
  const groups = Array.from({ length: Math.ceil(waiting.length / TOGETHER) }, (_, i) => waiting.slice(i * TOGETHER, (i + 1) * TOGETHER));
  return (await inParallel(groups, groups.length, async (drafts) => {
    const { findings, took, reviewer } = await inspect(engine, here, folder, drafts.map((draft): Text => ({ id: draft.id.replace("d", "T"), text: latest(draft) })));
    return drafts.map((draft, i): Event => ({ kind: "judged", draft: draft.id, verdict: { basis: here.basis(latest(draft)), findings: findings[i]!, reviewer, ...(took[i] !== undefined && { took: took[i] }) } }));
  })).flat();
}

async function revise(engine: Engine, job: Job, folder: string): Promise<Event[]> {
  const { desk } = room(engine, job);
  return inParallel(job.drafts.filter(({ state }) => state === "revising"), AT_ONCE, async (draft: Draft): Promise<Event> => {
    const text = latest(draft);
    const fixes = draft.verdicts.at(-1)!.findings.filter(isFixable).map((finding) => tell(finding, desk));
    return { kind: "revised", draft: draft.id, text: (await ask(folder, fixPacket(desk, text, fixes), (answer) => applyFixes(text, answer), engine.start)).value };
  });
}

/** Puts the drafts that passed in the order in which the owner sees them. */
async function rank(engine: Engine, job: Job, folder: string): Promise<Event> {
  const { desk } = room(engine, job);
  // A model likes what it reads first, so the place of a text depends on nothing but its words.
  const passed = job.drafts.filter(({ state }) => state === "ready").map((draft) => ({ draft, key: digest([job.id, latest(draft)]) })).sort((a, b) => (a.key < b.key ? -1 : 1)).map(({ draft }) => draft);
  const texts = passed.map((draft, i): Text => ({ id: `T${i + 1}`, text: latest(draft) }));
  const known = passed.length > 1 ? choices(jobsOf(engine.host), desk.style.id) : [];
  const order = passed.length > 1 ? (await ask(folder, rankPacket(desk, texts, known), (answer) => readRanking(answer, texts), engine.start)).value : texts.map(({ id }) => id);
  return { kind: "ranked", order: order.map((id) => passed[texts.findIndex((text) => text.id === id)]!.id), learned: known.length };
}

/** A plan, with only the criteria that a weak text fails. */
export async function planFor(engine: Engine, request: Request, folder: string): Promise<Plan> {
  const style = chooseStyle(styles(), request)!;
  const choices = voicesFor(request, style, known(engine));
  const { value: plan } = await ask(folder, planPacket(request, style, choices), (answer) => readPlan(answer, request, style, choices), engine.start);
  const { value: criteria } = await ask(folder, acceptancePacket(request, plan.criteria), (answer) => readAcceptance(answer, plan.criteria), engine.start);
  return { ...plan, criteria };
}

/** The engine for the paid part of a job. What the owner starts on their desk is not limited. */
const metered = (engine: Engine, job: Job): Engine =>
  job.ranking ? engine : { ...engine, start: limited(jobFolder(engine.host, job.id), engine.start) };

/** Does every step that needs no person, and stops where one is needed. Run again after an interruption, it goes on where it stopped. */
export const advance = (engine: Engine, id: string): Promise<Job> => alone(engine.host, id, async () => {
  const paid = metered(engine, openJob(engine.host, id).job);
  for (;;) {
    const { job, folder } = openJob(engine.host, id);
    const now = stage(job);
    if (now !== "requested" && now !== "working") return job;
    const extra = surplus(job);
    const [first, ...others]: Event[] = now === "requested" ? [{ kind: "planned", plan: await planFor(paid, job.request, folder) }]
      : isSettled(job) ? [await rank(paid, job, folder)]
      : job.drafts.some(({ state }) => state === "in review") ? await review(paid, job, folder)
      : extra.length ? [{ kind: "set aside", drafts: extra }]
      : job.drafts.some(({ state }) => state === "revising") ? await revise(paid, job, folder)
      : await write(paid, job, folder);
    // Half a round would send the other half to the reviewer again, in another group of texts.
    if (first) record(engine.host, id, first, ...others);
  }
});

/** The angles that a person named, or the judge's when nobody did. */
export const confirm = (engine: Engine, id: string, angles?: readonly number[]): Promise<Job> => alone(engine.host, id, async () => {
  const { job, folder } = openJob(engine.host, id);
  const picked = angles?.map((n) => n - 1) ?? (await ask(folder, pickPacket(room(engine, job).desk), (answer) => readPick(answer, job.plan!), metered(engine, job).start)).value;
  return record(engine.host, id, { kind: "confirmed", angles: picked, by: angles ? "owner" : "judge" });
});

/** From a request to the owner's desk, without a person in between. */
export async function run(engine: Engine, id: string): Promise<Job> {
  const job = await advance(engine, id);
  if (stage(job) !== "planned") return job;
  await confirm(engine, id);
  return advance(engine, id);
}
