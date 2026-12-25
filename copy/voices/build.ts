import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse, type Schema } from "../../src/schema.ts";
import { fingerprint, sentencesOf, wordsOf } from "../gates/words.ts";
import { measure } from "./measure.ts";
import { samplesOf, type Sample } from "./samples.ts";
import { FEWEST_OWNER_SAMPLES, FEWEST_SAMPLES, OWNER, type Limits, type Voice } from "./voice.ts";

type Traits = Pick<Voice, "summary" | "humor" | "moves" | "never">;
/** What a person decides about a voice. `names` must not reach a writer. */
export type Card = Pick<Voice, "id" | "name" | "family" | "clashes"> & { names: string[]; gap?: string };

const LINE: Schema = { type: "string", minLength: 1, maxLength: 300 };
const TRAITS: Schema = {
  type: "object", required: ["summary", "humor", "moves", "never"],
  properties: {
    summary: LINE, humor: LINE, never: { type: "array", minItems: 3, maxItems: 7, items: LINE },
    moves: { type: "array", minItems: 2, maxItems: 6, items: { type: "object", required: ["name", "how"], properties: { name: LINE, how: LINE } } },
  },
};

const EXCERPT = 25;
/** Text that we may keep can show more of its rhythm. */
const FREE_EXCERPT = 60;
/** A count of zero says "never" only when there was room for it to happen. */
const ENOUGH_WORDS = 800;

/** Whole sentences from the start of a sample, as many as fit. */
function excerpt({ text, rights }: Sample, hide: (text: string) => string): string {
  const most = rights === "excerpt only" ? EXCERPT : FREE_EXCERPT;
  let taken = "";
  for (const sentence of sentencesOf(text)) {
    const next = `${taken} ${sentence}`.trim();
    if (wordsOf(next).length > most) break;
    taken = next;
  }
  return hide(taken || text.split(/\s+/u).slice(0, most).join(" "));
}

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);

/** Builds a profile from the samples in the private folder. The samples stay there, and the profile holds counts and excerpts. */
export function buildVoice(data: string, card: Card): Voice {
  const { names, gap, ...about } = card;
  const file = join(data, "traits", `${card.id}.json`);
  if (!existsSync(file)) throw new Error(`Nobody has described the voice "${card.id}" yet. Write its summary, humor, moves and never list into ${file}.`);
  const traits = parse<Traits>(readFileSync(file, "utf8"), TRAITS, `The traits of ${card.id}`);
  const told = [traits.summary, traits.humor, ...traits.never, ...traits.moves.flatMap(({ name, how }) => [name, how])].join("\n");
  const name = names.length ? new RegExp(`(?<![\\p{L}])(?:${names.map(escape).join("|")})(?:'s)?(?![\\p{L}])`, "giu") : null;
  const named = name && told.match(name)?.[0];
  if (named) throw new Error(`The traits of ${card.id} name ${named}. Describe the trait and not who has it.`);

  const samples = samplesOf(data, card.id);
  const texts = samples.map(({ text }) => text);
  const measures = measure(texts);
  const needed = card.id === OWNER ? FEWEST_OWNER_SAMPLES : FEWEST_SAMPLES;
  const missing = gap ?? (samples.length < needed ? `It has ${samples.length} of the ${needed} real samples it needs.` : undefined);
  const isRare = (rate: number): boolean => rate === 0 && measures.words >= ENOUGH_WORDS;
  const limits: Limits = {
    ...(isRare(measures.contractions) && { contractions: "never" }), ...(isRare(measures.punctuation.exclamation) && { exclamation: "never" }),
    ...(isRare(measures.punctuation.question) && { question: "never" }), ...(!texts.some((text) => /\p{Extended_Pictographic}/u.test(text)) && { emoji: "never" }),
  };
  const hide = (text: string): string => (name ? text.replace(name, "[name]") : text);
  return {
    ...about, version: "1.0.0", ...(missing !== undefined && { missing }), ...traits,
    ...(samples.length && { measures }), limits,
    samples: samples.map(({ text, at: _, ...sample }) => ({ ...sample, words: wordsOf(text).length, excerpt: excerpt({ ...sample, text, at: "" }, hide) })),
    prints: fingerprint(texts),
  };
}
