import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { asRead, parseAsset } from "./asset-text.ts";
import { isRealDay } from "./rules/days.ts";
import { normalize } from "./text.ts";
import type { Day } from "./types.ts";

/**
 * `pattern` is a regular expression. Case does not matter, and a space in it also finds a line break.
 * `exceptDenied` lets "We never promise guaranteed profits" pass: a denial excuses the words that it denies, and no others.
 * A `required` rule with `when` asks only the texts that this second pattern finds. What a `required` pattern finds needs no claim,
 * so it must leave no room for a number, a comparison or a promise of the writer's own.
 */
export type ChannelRule =
  | { kind: "max-chars"; max: number; counts?: Counting; why: string }
  | { kind: "forbidden"; pattern: string; exceptDenied?: boolean; why: string }
  | { kind: "required"; pattern: string; when?: string; why: string };
export type ChannelRules = {
  channel: string; checkedOn: Day; expires: Day; source: string; rules: ChannelRule[];
  /** Only in the file of a niche module: its version, and words that a package for this niche is likely to use. */
  version?: string; words?: string[];
};

/** How a channel counts characters. The sources are in `docs/channel-sources.md`. */
const COUNTINGS = {
  characters: (text: string): number => [...text].length,
  "utf-16": (text: string): number => text.length,
  /** Any address counts 23, an emoji 2 with all its parts, and so does a sign outside the ranges that X lists. */
  x: (text: string): number => {
    const short = text.replace(/\bhttps?:\/\/[^\s<>"]*[^\s<>"'.,;:!?)\]]|(?<![\w@.-])(?:[a-z0-9-]+\.)+(?:com|org|net|io|co|app|dev|ai|me|shop|store|studio|uk|de|eu|ca)\b(?:\/[^\s<>"]*[^\s<>"'.,;:!?)\]])?/giu, "x".repeat(23));
    const plain = short.replace(/\p{RGI_Emoji}/gv, "xx");
    return [...plain].reduce((sum, sign) => sum + (/[\u{0}-\u{10FF}\u{2000}-\u{200D}\u{2010}-\u{201F}\u{2032}-\u{2037}]/u.test(sign) ? 1 : 2), 0);
  },
};
export type Counting = keyof typeof COUNTINGS;

const compile = (pattern: string): RegExp => new RegExp(pattern.replaceAll(" ", String.raw`\s`), "giu");

const isText = (value: unknown): boolean => typeof value === "string" && value.trim() !== "";
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const compiles = (value: unknown): boolean => {
  try {
    return isText(value) && Boolean(compile(value as string));
  } catch {
    return false;
  }
};

type Shape = Record<string, readonly [ok: (value: unknown) => boolean, needs: string]>;
const FILE: Shape = {
  channel: [(v) => typeof v === "string" && /^[a-z0-9][a-z0-9-]{0,63}$/u.test(v), "a short name in small letters, digits and hyphens"],
  checkedOn: [isRealDay, "a real date such as 2026-06-01"],
  expires: [isRealDay, "a real date such as 2026-12-31"],
  source: [isText, "the address or document the rules come from"],
  rules: [Array.isArray, "a list of rules"],
  version: [(v) => v === undefined || isText(v), "text such as 1.0.0"],
  words: [(v) => v === undefined || (Array.isArray(v) && v.length > 0 && v.every(isText)), "a list of words"],
};
const why: Shape[string] = [isText, "one sentence with the reason"];
const pattern: Shape[string] = [compiles, "a valid search pattern"];
const RULE: Record<string, Shape> = {
  "max-chars": {
    kind: [isText, ""], max: [(v) => Number.isInteger(v) && (v as number) > 0, "a whole number above zero"],
    counts: [(v) => v === undefined || Object.hasOwn(COUNTINGS, String(v)), `one of ${Object.keys(COUNTINGS).join(", ")}`], why,
  },
  forbidden: { kind: [isText, ""], pattern, exceptDenied: [(v) => v === undefined || typeof v === "boolean", "true or false"], why },
  required: { kind: [isText, ""], pattern, when: [(v) => v === undefined || compiles(v), pattern[1]], why },
};

function mismatch(shape: Shape, value: Record<string, unknown>): string | null {
  const extra = Object.keys(value).find((key) => !Object.hasOwn(shape, key));
  if (extra !== undefined) return `"${extra}" is not a known entry`;
  const wrong = Object.entries(shape).find(([key, [ok]]) => !ok(value[key]));
  return wrong ? `"${wrong[0]}" must be ${wrong[1][1]}` : null;
}

function mistakeIn(value: unknown): string | null {
  if (!isObject(value)) return "the file must hold one set of channel rules";
  const mistake = mismatch(FILE, value);
  if (mistake) return mistake;
  const rules = value as unknown as ChannelRules;
  if (rules.expires < rules.checkedOn) return '"expires" must not be before "checkedOn"';
  for (const [i, rule] of (rules.rules as unknown[]).entries()) {
    const shape = isObject(rule) && Object.hasOwn(RULE, String(rule.kind)) ? RULE[String(rule.kind)] : undefined;
    const problem = shape ? mismatch(shape, rule as Record<string, unknown>) : `"kind" must be one of ${Object.keys(RULE).join(", ")}`;
    if (problem) return `rule ${i + 1}: ${problem}`;
  }
  return null;
}

/** Reads one file of rules. Throws on the first mistake. */
export function readChannelRules(file: string): ChannelRules {
  const name = basename(file);
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`Channel rules in ${name} are not valid JSON: ${(error as Error).message}`);
  }
  const mistake = mistakeIn(value);
  if (mistake) throw new Error(`Channel rules in ${name} have a mistake: ${mistake}.`);
  return value as ChannelRules;
}

/** Loads every `.json` file in the folder, one channel in each. */
export function loadChannelRules(folder: string): Map<string, ChannelRules> {
  const loaded = new Map<string, ChannelRules>();
  for (const name of readdirSync(folder).filter((file) => file.endsWith(".json")).sort()) {
    const rules = readChannelRules(join(folder, name));
    if (loaded.has(rules.channel)) throw new Error(`Channel rules in ${name} are for "${rules.channel}", which another file already covers.`);
    loaded.set(rules.channel, rules);
  }
  return loaded;
}

/** A line break inside a sentence, as in a file with short lines. */
const WRAP = /(?<![.!?:;]["')\]]*)[ \t]*\n[ \t>]*(?=\p{Ll})/gu;
const asWritten = (text: string): string => text.replaceAll("\r", "").replace(WRAP, " ").split("\n").map(normalize).filter(Boolean).join("\n");

const PROMISE = String.raw`(?:promis|guarante|offer|claim|sell|advertis|provid|giv|mean|impl|suggest)\w*`;
/** What was done, with others of its kind: `reviewed or`, `affiliated with, sponsored by or`. */
const LISTED = String.raw`(?: \w+ed(?: with| by| to)?(?:, \w+ed(?: with| by| to)?)*,? n?or)?`;
/**
 * A denial that ends right where the forbidden words start. "Never miss a guaranteed profit" and "No experience needed to get guaranteed
 * profits" deny something else. So between the two stands nothing but a verb of promising and small words.
 */
const DENIAL = new RegExp(String.raw`(?:${[
  String.raw`\bno(?: such thing as| way to| promises? of)?`,
  String.raw`(?:\b(?:not|never|cannot)|n't)(?:, (?:and|or|nor) [^,]{1,30},)?(?: been)?${LISTED}(?: an?)?(?: ${PROMISE}(?: to| of)?){0,2}`,
  String.raw`\b(?:nobody|no one|nothing(?: here)?|no(?! (?:other|doubt|wonder)\b)(?: (?!(?:to|we|you)\b)[\w-]+){1,3}?)(?: (?:can|could|will|would|has|is)(?: ${PROMISE})?| ${PROMISE})`,
  String.raw`\b(?:we|i) do(?: not|n't) have`,
  String.raw`\bnor(?: [\w-]+){0,4}`,
].join("|")})(?: (?:an?|any|the|that|you|your|our)){0,2} "?$`, "iu");
/** The marks of Markdown and HTML hide nothing from a reader. A question denies nothing: "Why not promise guaranteed profits?" */
const denied = (text: string, at: number, end: number): boolean =>
  DENIAL.test(text.slice(text.lastIndexOf("\n", at - 1) + 1, at).replace(/<[^>]*>|[*_~`[\]]/gu, "")) && !/^[^.!?,;:\n]*\?/u.test(text.slice(end));
const HOW_TO_DENY = 'If you want to warn about it, deny the words themselves, as in "Nobody can promise ..." or "not ...".';

/**
 * What the text breaks, one sentence for each rule. Nobody can know how a text will be shown: one mail program shows the
 * page, and another shows the marks and comments too. So forbidden words count in either form, and a required statement
 * must be something that every reader sees.
 */
export function brokenChannelRules({ rules }: ChannelRules, published: string): string[] {
  const read = asRead(published);
  const forms = [asWritten(published), read];
  return rules.flatMap((rule) => {
    if (rule.kind === "max-chars") {
      const length = COUNTINGS[rule.counts ?? "characters"](published.replaceAll("\r\n", "\n").trim().normalize("NFC"));
      return length > rule.max ? [`The text has ${length} characters and the limit is ${rule.max}. ${rule.why}`] : [];
    }
    const pattern = compile(rule.pattern);
    if (rule.kind === "required") {
      const asked = rule.when === undefined || forms.some((text) => compile(rule.when!).test(text));
      return !asked || pattern.test(read) ? [] : [`Something required is missing where a reader sees it. ${rule.why}`];
    }
    const match = forms.flatMap((text) => [...text.matchAll(pattern)].filter(({ index, 0: words }) => !(rule.exceptDenied && denied(text, index, index + words.length)))).at(0)?.[0];
    if (match === undefined) return [];
    const why = rule.exceptDenied ? `${rule.why} ${HOW_TO_DENY}` : rule.why;
    return [match.trim() && match.length <= 80 ? `The text says "${normalize(match)}". ${why}` : why];
  });
}

/** The words of a text that a rule asks for, such as a postal address, cut into sentences like the text itself. */
export function requiredWords({ rules }: ChannelRules, published: string): string[] {
  const read = asRead(published);
  const found = rules.flatMap((rule) => (rule.kind === "required" ? [...read.matchAll(compile(rule.pattern))].map(([words]) => words) : []));
  return found.flatMap((words) => parseAsset(words).sentences.map(({ text }) => text)).sort((a, b) => b.length - a.length);
}
