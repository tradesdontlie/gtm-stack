import { createHash } from "node:crypto";
import { parseAsset } from "../../src/asset-text.ts";
import { normalize } from "../../src/text.ts";

/** The words of a text in small letters, with their apostrophes. A price or a number is one word. */
export const wordsOf = (text: string): string[] =>
  (normalize(text).toLowerCase().match(/\p{Sc}?\d[\d.,:]*\d|\p{Sc}?\d|[\p{L}\p{M}]+(?:'[\p{L}]+)*/gu) ?? []);

/** The sentences as a reader sees them, without the marks of Markdown. */
export const sentencesOf = (text: string): string[] => parseAsset(text).sentences.map((sentence) => sentence.text);

export const RUN = 8;
/** Every run of eight words, and every shorter sentence of at least three. A shared one is a copied line. */
export function runsOf(text: string): string[] {
  const runs = new Set<string>();
  for (const sentence of sentencesOf(text)) {
    const words = wordsOf(sentence);
    if (words.length >= 3 && words.length < RUN) runs.add(words.join(" "));
  }
  const words = wordsOf(text);
  for (let i = 0; i + RUN <= words.length; i++) runs.add(words.slice(i, i + RUN).join(" "));
  return [...runs];
}

/** Four bytes would find a copied line by chance in one text of 150, because all voices together have 32,000 runs. */
const BYTES = 6;
const print = (run: string): string => createHash("sha256").update(run).digest().subarray(0, BYTES).toString("base64");
/** Six bytes for each run, so that a copied line is found without keeping the text it came from. */
export const fingerprint = (texts: readonly string[]): string => [...new Set(texts.flatMap(runsOf).map(print))].sort().join("");
/** Six bytes are eight letters in base64, and no print needs a mark at its end. */
const PRINT = /.{8}/gu;
export function sharedRuns(text: string, prints: string): string[] {
  const known = new Set(prints.match(PRINT));
  const words = wordsOf(text);
  // A short sentence of a sample can stand inside a longer one of the text.
  const inside = [5, 6, 7].flatMap((size) => words.slice(0, Math.max(0, words.length - size + 1)).map((_, i) => words.slice(i, i + size).join(" ")));
  return [...new Set([...runsOf(text), ...inside])].filter((run) => known.has(print(run)));
}

/** Whether a phrase stands in a text, with up to three other words inside it. "Start your free 30-day trial" holds "free trial". */
export const holdsPhrase = (text: string, phrase: string): boolean => {
  const [words, sought] = [wordsOf(text), wordsOf(phrase)];
  const from = (at: number, [next, ...rest]: readonly string[]): boolean =>
    next === undefined || words.slice(at, at + 4).some((word, i) => word === next && from(at + i + 1, rest));
  return sought.length > 0 && words.some((word, i) => word === sought[0] && from(i + 1, sought.slice(1)));
};

/** Words that link a number to what comes next and are not what it counts: "30 to 60 days", "with 20 you pay", "whoever is past 40 gets". */
const LINKS = new Set("is are was were has have had gets get needs goes looks comes makes means adds to or and when if you we it in on at by for from after before until till then that the than".split(" "));
/** The two words after a number, wherever it stands in the text. None, when the number stands for itself. */
export function countedWords(text: string, shown: string): string[][] {
  const number = new RegExp(String.raw`(?<![\p{L}\p{N}.,])${shown.replace(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`)}(?!\p{N}|[.,]\d)\+?([^.,;:!?()|"\n\p{Sc}]*)`, "gu");
  return [...text.matchAll(number)].map(([, after = ""]) => wordsOf(after).slice(0, 2)).map((words) => (LINKS.has(words[0] ?? "") ? [] : words));
}
