import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { sha256 } from "../../src/canonical.ts";
import { capture, type CaptureDeps } from "../../src/capture.ts";
import { inParallel } from "../../src/parallel.ts";
import { parse, type Schema } from "../../src/schema.ts";
import { normalize, readable } from "../../src/text.ts";
import { saveJson } from "../../src/workspace.ts";
import { sentencesOf, wordsOf } from "../gates/words.ts";

export const RIGHTS = ["owner", "open licence", "public domain", "excerpt only", "permission"] as const;
/** What a researcher writes down. `start` and `end` are the first and last words of the passage, copied from the page. */
export type Found = {
  url: string; title: string; date: string; channel: string; audience: string;
  rights: (typeof RIGHTS)[number]; rightsNote: string; start: string; end: string;
};
export type Sample = Omit<Found, "start" | "end"> & { id: string; at: string; text: string };

const TEXT: Schema = { type: "string", minLength: 1 };
const FOUND: Record<string, Schema> = {
  url: { type: "string", pattern: "^https?://" }, title: TEXT, date: { type: "string", pattern: "^(?:c\\. )?\\d{4}(?:-\\d{2}(?:-\\d{2})?)?s?$" }, channel: TEXT, audience: TEXT,
  rights: { enum: [...RIGHTS] }, rightsNote: TEXT, start: TEXT, end: TEXT,
};
const LIST: Schema = {
  type: "object", required: ["voice", "samples"],
  properties: { voice: { type: "string", pattern: "^[a-z0-9-]+$" }, samples: { type: "array", items: { type: "object", properties: FOUND, required: Object.keys(FOUND), additionalProperties: false } } },
};
export const SHORTEST = 3;
const LONGEST = 1500;

/** The words from `start` to `end` on a page, both included. */
export function passage(page: string, start: string, end: string): string {
  const [text, from, to] = [page.toLowerCase(), normalize(start).toLowerCase(), normalize(end).toLowerCase()];
  const at = text.indexOf(from);
  if (at === -1) throw new Error(`The page does not say "${start}".`);
  const last = text.indexOf(to, at + (from === to ? 0 : Math.max(0, from.length - to.length)));
  if (last === -1) throw new Error(`The page does not say "${end}" after "${start}".`);
  const found = page.slice(at, last + to.length);
  const length = wordsOf(found).length;
  if (length < SHORTEST || length > LONGEST) throw new Error(`The passage has ${length} words. Take ${SHORTEST} to ${LONGEST}.`);
  return found;
}

/** Pages keep their line breaks only as sentences, so the text is cut into sentences for the counts. */
const asLines = (text: string): string => sentencesOf(text).join("\n");

const sampleFile = (voice: string, id: string): string => join("samples", voice, `${id}.json`);

/** Fetches every page of a list, cuts the passages out and keeps them in the private folder. Says what is wrong with each. */
export async function collect(data: string, list: string, deps: CaptureDeps): Promise<{ voice: string; kept: Sample[]; problems: string[] }> {
  const { voice, samples } = parse<{ voice: string; samples: Found[] }>(list, LIST, "The list of samples");
  const pages = new Map<string, Promise<string>>();
  const pageOf = (url: string): Promise<string> => {
    const name = `p-${sha256(url).slice(0, 20)}`;
    const known = pages.get(url) ?? (async (): Promise<string> => {
      const saved = existsSync(join(data, "sources")) ? readdirSync(join(data, "sources")).find((file) => file.startsWith(`${name}.`)) : undefined;
      return readable(readFileSync(join(data, saved ? `sources/${saved}` : (await capture(data, url, name, deps)).file)));
    })();
    pages.set(url, known);
    return known;
  };
  const results = await inParallel(samples, 4, async ({ start, end, ...about }): Promise<Sample | string> => {
    try {
      const text = asLines(passage(await pageOf(about.url), start, end));
      return { ...about, id: sha256(text).slice(0, 12), at: deps.now().toISOString(), text };
    } catch (error) {
      return `${about.title} (${about.url}): ${(error as Error).message}`;
    }
  });
  const kept = [...new Map(results.filter((result) => typeof result !== "string").map((sample) => [sample.id, sample])).values()];
  for (const sample of kept) saveJson(data, sampleFile(voice, sample.id), sample);
  return { voice, kept, problems: results.filter((result) => typeof result === "string") };
}

export function samplesOf(data: string, voice: string): Sample[] {
  const folder = join(data, "samples", voice);
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((name) => name.endsWith(".json")).sort().map((name) => JSON.parse(readFileSync(join(folder, name), "utf8")) as Sample);
}
