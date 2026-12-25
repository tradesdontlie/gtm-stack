import { existsSync, readFileSync, statSync } from "node:fs";
import { check, type Schema } from "../../src/schema.ts";
import type { Engine } from "../engine.ts";
import type { Finding } from "../kernel/job.ts";

export type Options = { angles?: string; data?: string; voice?: string; channel?: string; from?: string; most?: string; pick?: boolean };
/** `owner` marks what needs a person at a terminal, because it asks for their ear. */
export type Command = { usage: string; about: string; owner?: true; run: (engine: Engine, args: string[], options: Options, ask: Ask) => Promise<string> | string };
export type Ask = (question: string) => Promise<string>;

export const need = (args: readonly string[], i: number, what: string): string => {
  if (!args[i]) throw new Error(`Say which ${what}.`);
  return args[i];
};
/** Some editors on Windows put an invisible mark at the start of a file and end each line with two characters. */
export function readText(file: string): string {
  if (!existsSync(file)) throw new Error(`There is no file ${file}.`);
  if (statSync(file).isDirectory()) throw new Error(`${file} is a folder. Name a file.`);
  return readFileSync(file, "utf8").replace(/^\uFEFF/u, "").replaceAll("\r\n", "\n");
}
/** A file that a person or an agent wrote. With a schema, everything that is wrong with it is said at once. */
export function readJson<T>(file: string, schema?: Schema): T {
  let value: unknown;
  try {
    value = JSON.parse(readText(file));
  } catch (error) {
    throw error instanceof SyntaxError ? new Error(`${file} is not valid JSON: ${error.message}`) : error;
  }
  const mistakes = schema ? check(schema, value, "it") : [];
  if (mistakes.length) throw new Error(`${file} does not have the right form:\n${mistakes.map((line) => `- ${line}`).join("\n")}`);
  return value as T;
}
export const show = ({ gate, severity, quote, defect }: Finding): string => `- ${gate}, ${severity}: ${quote ? `"${quote}" ` : ""}${defect}`;
