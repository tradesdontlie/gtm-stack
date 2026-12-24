import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Evidence } from "./outcomes.ts";
import type { Safety, Tally } from "./promotion.ts";
import { parse, type Schema } from "./schema.ts";
import type { Sealer } from "./seal.ts";
import type { Day, Digest, Sealed } from "./types.ts";

export const REGISTRY_FILE = "evals/registry.jsonl";

/** One benchmark and what came of it. */
export type Registered = {
  proposal: string;
  target: string;
  predecessor: Digest;
  candidate: Digest;
  /** Of the candidate's words alone, so that the same text with other spacing is recognized. */
  words: Digest;
} & Tally & {
  safety: Safety;
  use: number;
  models: { writer: string; judge: string };
  date: Day;
  evidence: Evidence | "work";
  result: "promoted" | "rejected";
  reason: string;
};
/** A line as it stands in the register. Without a valid seal, no benchmark on this computer wrote it. */
export type RegistryLine = { number: number; sealed: boolean; entry: Registered };

const TEXT: Schema = { type: "string", minLength: 1 };
const DIGEST: Schema = { $ref: "#/$defs/digest" };
const COMPARED: Record<string, Schema> = {
  proposal: TEXT, target: { $ref: "#/$defs/path" }, predecessor: DIGEST, candidate: DIGEST, words: DIGEST,
  use: { type: "integer", minimum: 1 }, result: { enum: ["promoted", "rejected"] }, reason: TEXT,
};
const LINE: Schema = { type: "object", properties: COMPARED, required: Object.keys(COMPARED) };

/**
 * Every line of the register. It travels with the repository and the key does not, so a line from another computer has no valid seal here.
 * Such a line still counts as a use and as a rejection, which only makes a promotion harder. It never counts as a promotion.
 */
export function readRegistry(root: string, sealer: Sealer): RegistryLine[] {
  const file = join(root, REGISTRY_FILE);
  return (existsSync(file) ? readFileSync(file, "utf8") : "").split(/\r?\n/u).flatMap((text, i) => {
    if (!text.trim()) return [];
    const entry = parse<Registered & { seal?: unknown }>(text, LINE, `${REGISTRY_FILE}, line ${i + 1},`);
    return [{ number: i + 1, entry, sealed: typeof entry.seal === "string" && sealer.valid(entry as Sealed<Registered>) }];
  });
}

export function register(root: string, entry: Registered, sealer: Sealer): Sealed<Registered> {
  const sealed = sealer.seal(entry);
  appendFileSync(join(root, REGISTRY_FILE), `${JSON.stringify(sealed)}\n`, { flush: true });
  return sealed;
}

/** The versions of this file that won, in order. Only a benchmark on this computer can prove one. */
export const promotions = (lines: readonly RegistryLine[], target: string): Registered[] =>
  lines.filter(({ sealed, entry }) => sealed && entry.result === "promoted" && entry.target === target).map(({ entry }) => entry);
