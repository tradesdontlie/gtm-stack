#!/usr/bin/env node
import { readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { digest } from "../../src/canonical.ts";
import { lint } from "../gates/lint.ts";
import { wordsOf } from "../gates/words.ts";
import { diagnostic, type Diagnostic } from "../lexicon/lexicon.ts";
import { samplesOf } from "../voices/samples.ts";

// Counts how often each diagnostic entry flags real published copy that its voice does not permit. An entry may block a text by itself
// only when it flags none of it. The samples are private, so the repository keeps the counts.
// node copy/evals/alarms.ts <folder with the samples> [--show d-id ...]

export type Alarms = { samples: number; words: number; entries: Record<string, { pattern: string; alarms: number }> };
export const ALARMS_FILE = join(import.meta.dirname, "alarms.json");
export const patternOf = ({ detect }: Diagnostic): string => digest(detect).slice(0, 12);

export function alarmsIn(data: string, show: (id: string, voice: string, quote: string) => void = () => {}): Alarms {
  const entries = diagnostic();
  const samples = readdirSync(join(data, "samples")).flatMap((voice) => samplesOf(data, voice).map(({ text }) => ({ voice, text })));
  const hits = samples.flatMap(({ voice, text }) => lint(text, entries, { voice }).filter(({ permitted }) => !permitted).map(({ entry, quote }) => ({ id: entry.id, voice, quote })));
  for (const { id, voice, quote } of hits) show(id, voice, quote);
  return {
    samples: samples.length, words: samples.reduce((sum, { text }) => sum + wordsOf(text).length, 0),
    entries: Object.fromEntries(entries.map((entry) => [entry.id, { pattern: patternOf(entry), alarms: hits.filter(({ id }) => id === entry.id).length }])),
  };
}

if (import.meta.main) {
  const [data, flag, ...ids] = process.argv.slice(2);
  if (!data) throw new Error("Name the private folder that holds the samples.");
  const alarms = alarmsIn(resolve(data), (id, voice, quote) => { if (flag === "--show" && (!ids.length || ids.includes(id))) console.log(`${id} ${voice}: ${quote.replace(/\s+/gu, " ").slice(0, 160)}`); });
  writeFileSync(ALARMS_FILE, `${JSON.stringify(alarms, null, 2)}\n`);
  console.log(`${alarms.samples} samples, ${alarms.words} words. No alarm: ${Object.values(alarms.entries).filter((entry) => !entry.alarms).length} of ${Object.keys(alarms.entries).length} entries.`);
}
