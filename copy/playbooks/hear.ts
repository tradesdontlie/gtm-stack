import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { digest } from "../../src/canonical.ts";
import { inParallel } from "../../src/parallel.ts";
import type { Instant, Sealed } from "../../src/types.ts";
import { saveJson, type Host } from "../../src/workspace.ts";
import { room, SHORT, type Engine } from "../engine.ts";
import { decoyPacket } from "../gates/review.ts";
import { holdsPhrase, sentencesOf, wordsOf } from "../gates/words.ts";
import { ask } from "../kernel/ask.ts";
import { latest, versions, type Job } from "../kernel/job.ts";
import { JOBS_FOLDER } from "../kernel/store.ts";
import type { Style } from "../styles/style.ts";
import { OWNER, voices, type Voice } from "../voices/voice.ts";
import { workFolder } from "./desk.ts";

// The owner confirms a voice once, by ear: they mark the passages that sound like it, and half of them come from other voices.

/** So many passages in the voice, and as many in others. Marking the right six by luck happens once in 924 tries. */
export const EACH = 6;
/** The voice counts as confirmed when luck alone would do as well in fewer than one of twenty tries. */
export const ENOUGH = 0.05;

const LONGEST = 45;
/** Some whole sentences from the middle of a text, without its subject line and without the sentence that asks for the action. */
export function passageOf(text: string, action: readonly string[] = []): string {
  const all = sentencesOf(text.replace(/^subject:.*$/imu, "")).filter((sentence) => !action.some((word) => holdsPhrase(sentence, word)) && !sentence.includes("[NEED PROOF"));
  const taken: string[] = [];
  for (const sentence of all.slice(Math.floor(all.length / 4))) {
    if (taken.length && wordsOf([...taken, sentence].join(" ")).length > LONGEST) break;
    taken.push(sentence);
  }
  return taken.join(" ") || text;
}

const choose = (n: number, k: number): number => (k < 0 || k > n ? 0 : Array.from({ length: k }, (_, i) => (n - i) / (i + 1)).reduce((a, b) => a * b, 1));
/** The chance that somebody who marks as many passages at random finds at least as many of the voice. */
export const byLuck = (marked: number, right: number): number =>
  Array.from({ length: marked - right + 1 }, (_, i) => choose(EACH, right + i) * choose(EACH, marked - right - i)).reduce((a, b) => a + b, 0) / choose(2 * EACH, marked);

/** Voices close to the chosen one, so that telling them apart takes an ear. */
export function neighbours(voice: Voice, style: Style, all: ReadonlyMap<string, Voice>, most = 3): Voice[] {
  const rest = [...all.values()].filter(({ id, moves }) => id !== voice.id && id !== OWNER && moves.length);
  const near = (other: Voice): number => 2 * Number(style.voices.includes(other.id)) + Number(other.family === voice.family);
  return rest.sort((a, b) => near(b) - near(a) || (a.id < b.id ? -1 : 1)).slice(0, most);
}

type Test = { voice: string; passages: { text: string; ours: boolean }[]; heard?: { marked: number[]; right: number; chance: number; confirmed: boolean; at: Instant } };
const known = (engine: Engine): ReadonlyMap<string, Voice> => engine.voices ?? voices(engine.host.home);
const FOLDER = join(JOBS_FOLDER, ".voices");
/** A voice that changed is another voice, so its test is another file. */
const fileOf = (voice: Voice): string => `${voice.id}-${digest(voice).slice(0, 8)}.json`;

function read({ host }: Pick<Engine, "host">, voice: Voice): Test | null {
  const file = join(host.project, FOLDER, fileOf(voice));
  if (!existsSync(file)) return null;
  const test = JSON.parse(readFileSync(file, "utf8")) as Sealed<Test>;
  if (!host.sealer.valid(test)) throw new Error(`The test of the voice "${voice.id}" was changed by something other than this program.`);
  // The old seal is no part of the test. If it stayed, the next seal would cover it and never hold.
  const { seal: _, ...rest } = test;
  return rest;
}
const keep = (host: Pick<Host, "project" | "sealer">, voice: Voice, test: Test): void => saveJson(join(host.project, FOLDER), fileOf(voice), host.sealer.seal<Test>(test));

export const isConfirmed = (engine: Engine, voice: Voice): boolean => read(engine, voice)?.heard?.confirmed ?? false;

/** Makes the test of each voice that has written enough and that the owner has not heard yet. It costs one call for each decoy, once for each voice. */
export async function prepareTests(engine: Engine, jobs: readonly Job[]): Promise<string[]> {
  const all = known(engine);
  const made = await inParallel([...all.values()], 1, async (voice): Promise<string[]> => {
    // One passage for each job, so that the owner hears a voice and not a subject.
    const texts = jobs.filter((job) => job.plan?.voice === voice.id && job.plan.second === undefined && versions(job)[0] && !versions(job)[0]!.byOwner && room(engine, job).desk.style.words.max > SHORT).slice(0, EACH);
    if (texts.length < EACH || read(engine, voice)) return [];
    const folder = workFolder(engine.host, "voice", digest(voice));
    const decoys = await inParallel(texts, EACH, async (job): Promise<string> => {
      const { desk } = room(engine, job);
      const near = neighbours(voice, desk.style, all);
      return (await ask(folder, decoyPacket(desk, near[texts.indexOf(job) % near.length]!), (answer) => answer.trim(), engine.start)).value;
    });
    const passages = [...texts.map((job) => ({ job, text: latest(versions(job)[0]!), ours: true })), ...texts.map((job, i) => ({ job, text: decoys[i]!, ours: false }))]
      .map(({ job, text, ours }) => ({ text: passageOf(text, job.request.action.words), ours }));
    keep(engine.host, voice, { voice: voice.id, passages: passages.sort((a, b) => (digest(a.text) < digest(b.text) ? -1 : 1)) });
    return [voice.id];
  });
  return made.flat();
}

/** What the owner still has to hear, without the answers. */
export const openTests = (engine: Engine): { voice: string; name: string; summary: string; passages: string[] }[] =>
  [...known(engine).values()].flatMap((voice) => {
    const test = read(engine, voice);
    return test && !test.heard ? [{ voice: voice.id, name: voice.name, summary: voice.summary, passages: test.passages.map(({ text }) => text) }] : [];
  });

/** Takes what the owner marked. Nobody hears the same passages twice, because the second time would not be blind. */
export function hear(engine: Engine, id: string, marked: readonly number[]): { confirmed: boolean; right: number; of: number } {
  const voice = known(engine).get(id);
  const test = voice && read(engine, voice);
  if (!voice || !test) throw new Error(`There is no test of the voice "${id}".`);
  if (test.heard) throw new Error(`The owner has heard the voice "${id}" already.`);
  const picked = [...new Set(marked)];
  if (!picked.length || !picked.every((n) => test.passages[n])) throw new Error("Mark at least one of the passages.");
  const right = picked.filter((n) => test.passages[n]!.ours).length;
  const chance = byLuck(picked.length, right);
  keep(engine.host, voice, { ...test, heard: { marked: picked, right, chance, confirmed: chance < ENOUGH, at: engine.host.now().toISOString() } });
  return { confirmed: chance < ENOUGH, right, of: picked.length };
}
