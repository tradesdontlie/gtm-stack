import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { digest } from "../../src/canonical.ts";
import { inParallel } from "../../src/parallel.ts";
import { save, saveJson, type Host } from "../../src/workspace.ts";
import type { Engine } from "../engine.ts";
import { briefOf } from "../evals/planted.ts";
import { strong, weak } from "../evals/known.ts";
import { ANGLES, draftPacket, type Desk } from "../gates/review.ts";
import { lint } from "../gates/lint.ts";
import { sentencesOf } from "../gates/words.ts";
import { ask } from "../kernel/ask.ts";
import type { Packet } from "../kernel/packet.ts";
import type { Finding } from "../kernel/job.ts";
import { JOBS_FOLDER } from "../kernel/store.ts";
import { diagnostic, readEntry, type Diagnostic, type Generative } from "../lexicon/lexicon.ts";
import { styles, type Style } from "../styles/style.ts";
import { jobsOf } from "../taste.ts";
import { voices, type Voice } from "../voices/voice.ts";
import { PAIRS, savePairs, type Pair } from "./compare.ts";

// --- What the owner changed ------------------------------------------------------------

export type Edit = { job: string; voice: string; out: string[]; in: string[] };
/** The sentences that the owner took out of a text and put into it, after the engine was done with it. */
export function edits(host: Host): Edit[] {
  return jobsOf(host).flatMap((job) => job.drafts.filter(({ byOwner }) => byOwner).map(({ texts, rounds }) => {
    // The first text and one for each revision are the writer's. All others are the owner's.
    const [before, after] = [texts[rounds]!, texts.at(-1)!].map(sentencesOf) as [string[], string[]];
    return { job: job.id, voice: job.plan!.voice, out: before.filter((sentence) => !after.includes(sentence)), in: after.filter((sentence) => !before.includes(sentence)) };
  })).filter((edit) => edit.out.length || edit.in.length);
}

// --- What a change would do --------------------------------------------------------------

type Why = { why: string };
export type Proposal =
  | ({ kind: "pattern"; entry: Diagnostic; evidence: string[] } & Why)
  | ({ kind: "device"; entry: Generative } & Why)
  | ({ kind: "voice"; id: string; change: Partial<Voice> } & Why)
  | ({ kind: "style"; id: string; change: Partial<Style> } & Why);

export const proposalFolder = (host: Pick<Host, "project">, id: string): string => {
  if (!/^[a-z0-9][a-z0-9-]{0,79}$/u.test(id)) throw new Error(`"${id}" is not the name of a proposal.`);
  return join(host.project, JOBS_FOLDER, "proposals", id);
};

/** Why a new or changed pattern is no improvement. The old linter has to miss the evidence first, or there is nothing to repair. */
export function mistakesInPattern(entry: Diagnostic, evidence: readonly string[], known: readonly Diagnostic[] = diagnostic()): string[] {
  const flags = (entries: readonly Diagnostic[], text: string, voice?: string): boolean => lint(text, entries, { voice }).some((hit) => hit.entry.id === entry.id && !hit.permitted);
  const byReader = entry.detect.type === "reader";
  const before = known.filter(({ id }) => id === entry.id);
  const alarms = strong().filter(({ text, voice }) => flags([entry], text, voice) && !flags(before, text, voice));
  return [
    ...(evidence.length ? [] : ["It needs at least one text that shows the defect."]),
    ...(byReader || flags([entry], entry.example) ? [] : ["It misses its own example."]),
    ...(flags([entry], entry.counterexample) ? ["It flags its own counterexample."] : []),
    ...evidence.flatMap((text) => {
      const caught = lint(text, known, {}).find(({ permitted }) => !permitted);
      return caught ? [`The pattern ${caught.entry.id} catches this already: "${text.slice(0, 80)}"`] : [];
    }),
    ...(byReader ? [] : evidence.filter((text) => !flags([entry], text)).map((text) => `It misses the evidence: "${text.slice(0, 80)}"`)),
    ...alarms.map(({ id, text }) => `It flags a strong text, ${id}: "${lint(text, [entry])[0]?.quote}"`),
    ...(entry.blocks ? ["A new pattern cannot block a text by itself. It has to be measured on real copy first."] : []),
  ];
}

/** Briefs for which a change can matter, each with an angle that the worked examples did not use. The ones that fit best come first. */
function freshBriefs(engine: Engine, fits: (desk: Desk) => boolean): { desk: Desk; angle: string }[] {
  const desks = [...styles().keys()].map((id) => briefOf(engine, id).desk);
  const each = (some: readonly Desk[]) => Array.from({ length: ANGLES }, (_, i) => some.map((desk) => ({ desk, angle: desk.plan.angles.at(-1 - i)!.idea }))).flat();
  return [...each(desks.filter(fits)), ...each(desks.filter((desk) => !fits(desk)))].slice(0, PAIRS);
}

/** Writes the same twelve briefs with and without the change. A person then compares them blind. */
async function pairsFor(engine: Engine, folder: string, fits: (desk: Desk) => boolean, set: (desk: Desk, angle: string) => { old: Packet; new: Packet }): Promise<Pair[]> {
  const write = async (packet: Packet): Promise<string> => (await ask(folder, packet, (answer) => answer.trim(), engine.start)).value;
  return inParallel(freshBriefs(engine, fits), 4, async ({ desk, angle }) => {
    const both = set(desk, angle);
    if (both.old.prompt === both.new.prompt) throw new Error("No writer reads what this changes, so nobody can compare texts for it. A person changes it in its file and signs the protected list again.");
    const [old, changed] = await Promise.all([write(both.old), write(both.new)]);
    return { brief: `${desk.request.product}, for ${desk.request.reader}`, old, new: changed };
  });
}

/** Tests a proposed change and keeps it with its result. It never puts the change in, because agents may not alter what judges them. */
export async function propose(engine: Engine, proposal: Proposal): Promise<{ id: string; folder: string; mistakes: string[]; compare: boolean }> {
  if (!proposal.why?.trim()) throw new Error("Say why the change is needed.");
  const subject = "entry" in proposal ? proposal.entry.id : proposal.id;
  const id = `${subject}-${digest(proposal).slice(0, 8)}`;
  const folder = proposalFolder(engine.host, id);
  mkdirSync(join(folder, "calls"), { recursive: true });
  const keep = (mistakes: string[], compare: boolean) => {
    saveJson(folder, "proposal.json", proposal);
    save(folder, "report.md", `# Proposal ${id}\n\n${proposal.why}\n\n${mistakes.length ? `It fails its tests:\n${mistakes.map((line) => `- ${line}`).join("\n")}` : compare ? `A person compares ${PAIRS} pairs without knowing which is which.` : "It passes its tests. A person puts it in and signs the protected list again."}\n`);
    return { id, folder, mistakes, compare };
  };
  if (proposal.kind === "pattern") return keep(mistakesInPattern(readEntry<Diagnostic>("diagnostic", JSON.stringify(proposal.entry), "The entry"), proposal.evidence ?? []), false);

  const all = engine.voices ?? voices(engine.host.home);
  let pairs: Pair[];
  if (proposal.kind === "device") {
    const entry = readEntry<Generative>("generative", JSON.stringify(proposal.entry), "The entry");
    // Texts without any device beat texts with one, so that is what a new device has to beat.
    pairs = await pairsFor(engine, folder, () => true, (desk, angle) => ({ old: draftPacket(desk, angle), new: draftPacket(desk, angle, entry) }));
  } else if (proposal.kind === "voice") {
    const old = all.get(proposal.id);
    if (!old) throw new Error(`There is no voice "${proposal.id}".`);
    pairs = await pairsFor(engine, folder, ({ style }) => style.voices.includes(old.id), (desk, angle) => ({ old: draftPacket({ ...desk, voice: old }, angle), new: draftPacket({ ...desk, voice: { ...old, ...proposal.change } }, angle) }));
  } else {
    const old = styles().get(proposal.id);
    if (!old) throw new Error(`There is no kind of text "${proposal.id}".`);
    pairs = await pairsFor(engine, folder, () => true, (desk, angle) => ({ old: draftPacket({ ...desk, style: old }, angle), new: draftPacket({ ...desk, style: { ...old, ...proposal.change } }, angle) }));
  }
  savePairs(folder, pairs);
  return keep([], true);
}

// --- What no longer earns its place ----------------------------------------------------------

export type Use = { id: string; caught: number; upheld: number; dismissed: number };
/** How often each pattern did something: on the weak texts of the evaluation, and in the jobs of this folder. */
export function use(host: Host, entries: readonly Diagnostic[] = diagnostic()): Use[] {
  const cited = jobsOf(host).flatMap(({ drafts }) => drafts.flatMap(({ verdicts }) => verdicts.flatMap(({ findings }) => findings.filter(({ entry }) => entry))));
  const count = (id: string, ruling: Finding["ruling"]): number => cited.filter((finding) => finding.entry === id && finding.ruling === ruling).length;
  return entries.map(({ id }) => ({
    id, caught: weak().filter(({ text }) => lint(text, entries.filter((entry) => entry.id === id)).length).length, upheld: count(id, "upheld"), dismissed: count(id, "dismissed"),
  }));
}
/** Patterns that caught nothing, or that a judge set aside more often than not. They are proposed for deletion, because each one makes every review longer. */
export const idle = (uses: readonly Use[]): Use[] => uses.filter(({ caught, upheld, dismissed }) => caught + upheld === 0 || dismissed > upheld + caught);
