import { quoteSpans } from "../../src/asset-text.ts";
import { normalize } from "../../src/text.ts";
import { allowance, type Diagnostic, type Setting } from "../lexicon/lexicon.ts";
import { sentencesOf, wordsOf } from "./words.ts";

/** One place where an entry matches. A permitted hit is a signature move, and a reviewer may still object to it. */
export type Hit = { entry: Diagnostic; quote: string; permitted: boolean };

const RULES = {
  /** Three sentences in a row of at most five words. A greeting, a name or a list item ends without a mark and is no sentence. */
  triad(text: string): string[] {
    const sentences = sentencesOf(text);
    const short = sentences.map((sentence) => /[.!?]["')]?$/u.test(sentence) && wordsOf(sentence).length <= 5);
    return sentences.flatMap((_, i) => (short[i] && short[i + 1] && short[i + 2] && !(short[i - 1]) ? [sentences.slice(i, i + 3).join(" ")] : []));
  },
} as const;

/** Patterns see plain quotes and keep the dashes, because a dash can be the finding. */
const plain = (text: string): string => text.replace(/[\u2018\u2019\u201B]/gu, "'").replace(/[\u201C\u201D]/gu, '"').replace(/[^\S\n]+/gu, " ");

function found({ detect }: Diagnostic, text: string): string[] {
  if (detect.type === "reader") return [];
  if (detect.type === "rule") return RULES[detect.name](text);
  return [...text.matchAll(new RegExp(detect.pattern, "giu"))].map(([words]) => words.replace(/^[.!?\s]+/u, "").trim());
}

/** Everything the diagnostic half finds in a text. Words quoted from customers are theirs and pass. */
export function lint(text: string, entries: readonly Diagnostic[], setting: Setting = {}, customers: readonly string[] = []): Hit[] {
  let read = plain(text);
  const spoken = customers.map((words) => normalize(words).toLowerCase());
  for (const { start, end } of quoteSpans(read).reverse()) {
    if (spoken.some((words) => words.includes(normalize(read.slice(start + 1, end - 1)).toLowerCase().replace(/[.,!?]$/u, "")))) read = `${read.slice(0, start)}_${read.slice(end)}`;
  }
  return entries.flatMap((entry) => {
    const allowed = allowance(entry, setting);
    return found(entry, read).map((quote, i) => ({ entry, quote, permitted: i < allowed }));
  });
}
