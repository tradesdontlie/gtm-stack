import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gtmHome } from "../../src/seal.ts";
import type { Measures } from "./measure.ts";
import type { Sample } from "./samples.ts";

/** What a voice never does in anything we measured. A text that does it breaks the voice for certain. */
export type Limits = Partial<Record<"contractions" | "exclamation" | "question" | "emoji", "never">>;
export type Voice = {
  id: string;
  name: string;
  family: string;
  version: string;
  /** What is still missing, such as samples. A voice with this entry can be used for practice only. */
  missing?: string;
  summary: string;
  humor: string;
  moves: { name: string; how: string }[];
  never: string[];
  /** Voices whose attitude cannot sit on this one. */
  clashes: string[];
  measures?: Measures;
  limits: Limits;
  samples: (Omit<Sample, "text" | "at"> & { words: number; excerpt: string })[];
  /** Fingerprints of the samples, so that a copied line is found without the samples. */
  prints: string;
};

export const FEWEST_SAMPLES = 5;
/** The owner's profile outranks every other one, so it needs more, and it stays on this computer. */
export const OWNER = "owner";
export const FEWEST_OWNER_SAMPLES = 20;
export const ownerVoiceFile = (home = gtmHome()): string => join(home, "copy", "voice.json");

const PROFILES = join(import.meta.dirname, "profiles");
export function voices(home = gtmHome(), folder = PROFILES): Map<string, Voice> {
  const files = existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith(".json")).sort().map((name) => join(folder, name)) : [];
  const owner = ownerVoiceFile(home);
  return new Map([...files, ...(existsSync(owner) ? [owner] : [])].map((file) => {
    const voice = JSON.parse(readFileSync(file, "utf8")) as Voice;
    return [voice.id, voice];
  }));
}

const list = (items: readonly string[]): string => items.map((item) => `- ${item}`).join("\n");

function counts({ sentence, contractions, punctuation, person, openers, functionWords }: Measures): string[] {
  const said = Object.entries(person).filter(([, rate]) => rate >= 1).map(([who, rate]) => `${who} ${rate}`);
  const marks = Object.entries(punctuation).filter(([, rate]) => rate > 0).map(([mark, rate]) => `${mark} ${rate}`);
  const small = Object.entries(functionWords).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([word, rate]) => `${word} ${rate}`);
  return [
    `A sentence has ${sentence.mean} words on average, and most lie between ${Math.max(1, Math.round(sentence.mean - Math.sqrt(sentence.variance)))} and ${Math.round(sentence.mean + Math.sqrt(sentence.variance))}.`,
    `Per 100 words: contractions ${contractions}. Persons: ${said.join(", ") || "none"}. Marks: ${marks.join(", ")}. Small words: ${small.join(", ")}.`,
    `Sentences often open with: ${openers.map(([word]) => word).join(", ")}.`,
  ];
}

/** What a writer or a reviewer reads. It names no one who was studied. */
export function describe(voice: Voice, second?: Voice): string {
  const samples = voice.samples.filter(({ excerpt }) => excerpt).slice(0, 5);
  return [
    `Main voice: ${voice.name}. ${voice.summary}`,
    `Humor: ${second ? second.humor : voice.humor}`,
    `Signature moves:\n${list(voice.moves.map(({ name, how }) => `${name}. ${how}`))}`,
    `It never does this:\n${list(voice.never)}`,
    ...(voice.measures && voice.measures.words >= 150 ? [`Counted in its real samples:\n${list(counts(voice.measures))}`] : []),
    ...(samples.length ? [`Short samples. Learn how they sound and never reuse a line:\n${list(samples.map(({ excerpt }) => `"${excerpt}"`))}`] : []),
    ...(second ? [`Attitude, borrowed from another voice: ${second.name}. ${second.summary} Take its humor and its stance only. Rhythm, sentence length and words stay those of the main voice.`] : []),
  ].join("\n\n");
}

const LIMITS: Record<keyof Limits, string> = { contractions: "shortened words such as \"it's\"", exclamation: "exclamation marks", question: "questions outside headings", emoji: "emoji" };

/** What a writer needs to hear for a first draft: the tone, how it sounds, and what the program would refuse for certain. Whoever writes with a list of moves, counts and taboos in view writes to the list. */
export function sound(voice: Voice, second?: Voice): string {
  const samples = voice.samples.filter(({ excerpt }) => excerpt).slice(0, 3);
  return [
    `The tone: ${voice.summary}`, ...(second ? [`Its humor: ${second.humor}`] : []),
    ...(samples.length ? [`It sounds like this. Never reuse a line:\n${list(samples.map(({ excerpt }) => `"${excerpt}"`))}`] : []),
    ...(Object.keys(voice.limits).length ? [`It uses no ${(Object.keys(voice.limits) as (keyof Limits)[]).map((limit) => LIMITS[limit]).join(", no ")}.`] : []),
  ].join("\n");
}

/** Why two voices cannot be blended, or null. */
export const clash = (main: Voice, second: Voice): string | null =>
  main.id === second.id ? "The two voices are the same."
  : main.clashes.includes(second.id) || second.clashes.includes(main.id) ? `${second.name} does what ${main.name} never does, so the two cannot be blended.` : null;
