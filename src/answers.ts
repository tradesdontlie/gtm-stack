import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { saveJson } from "./workspace.ts";

// What the owner typed once into a blank, such as their postal address, so that nobody asks again.
// The file is in the owner's private folder. Agents see the names of the blanks and never the words.

export const ANSWERS_FILE = "answers.json";
type Answer = { value: string; product: string };
type Answers = Record<string, Answer>;

/** "the founder's name" and "The founder's name." are the same blank. */
const key = (blank: string): string => blank.toLowerCase().replace(/^(?:the|a|an|your)\s+/u, "").replace(/[\s.:]+/gu, " ").trim();
/** These belong to a person or a company. Everything else, such as a link, belongs to one product. */
const PERSONAL = /\b(?:name|address|email|e-mail|phone|company)\b/u;

const read = (home: string): Answers => {
  const file = join(home, ANSWERS_FILE);
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Answers) : {};
};

export const knownBlanks = (home: string): string[] => Object.keys(read(home)).sort();

/** The words for a blank. One from another product counts only as a suggestion, unless it is about the person. */
export function answerFor(home: string, blank: string, product: string): { value: string; sure: boolean } | null {
  const known = read(home);
  const found = Object.hasOwn(known, key(blank)) ? known[key(blank)]! : null;
  return found && { value: found.value, sure: found.product === product || PERSONAL.test(key(blank)) };
}

export const remember = (home: string, blank: string, product: string, value: string): void =>
  saveJson(home, ANSWERS_FILE, { ...read(home), [key(blank)]: { value, product } });
