import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { digest } from "./canonical.ts";
import type { Decision } from "./types.ts";

// Adapted from pstack's show-me-your-work decision log (MIT, Copyright (c) 2026 Lauren Tan).

const COLUMNS = ["at", "actor", "decision", "why", "evidence", "result", "chain"] as const;
/** Stands before the first row. */
export const START = "0".repeat(64);
export const LEDGER_FILE = "decisions.tsv";

const oneCell = (text: string): string => text.replace(/[\t\r\n]+/gu, " ").trim();
const link = (previous: string, row: Omit<Decision, "chain">): string => digest([previous, row]);

export function parseLedger(text: string): Decision[] {
  const [header, ...lines] = text.split(/\r?\n/u).filter((line) => line !== "");
  if (header !== undefined && header !== COLUMNS.join("\t")) throw new Error(`${LEDGER_FILE}: unexpected header`);
  return lines.map((line, i) => {
    const cells = line.split("\t");
    if (cells.length !== COLUMNS.length) throw new Error(`${LEDGER_FILE}: row ${i + 1} has ${cells.length} cells`);
    return Object.fromEntries(COLUMNS.map((column, c) => [column, cells[c]])) as Decision;
  });
}

/** The number of the first row that was edited, removed or inserted, or null when the log is intact. */
export function firstBrokenRow(rows: readonly Decision[]): number | null {
  let previous = START;
  for (const [i, { chain, ...row }] of rows.entries()) {
    if (link(previous, row) !== chain) return i + 1;
    previous = chain;
  }
  return null;
}

/** Marks the rows that name a sealed record in another file. Agents write their rows under another name. */
const RECORDER = "program";
const sealedAs = (seal: string): string => `sealed as ${seal}`;

/** Names a record in the log before it is written to its own file. The rows are chained, so a record that nobody likes cannot be removed unseen. */
export const announce = (root: string, seal: string, row: Pick<Decision, "at" | "decision" | "why" | "evidence">): Decision =>
  appendDecision(root, { ...row, actor: RECORDER, result: sealedAs(seal) });

/** Whether the record with this seal is the last one that was announced for `file`, so that an older one cannot take its place. */
export const isNewest = (rows: readonly Decision[], file: string, seal: string): boolean =>
  rows.findLast(({ actor, evidence }) => actor === RECORDER && evidence === file)?.result === sealedAs(seal);

const NOT_COPIED = "not copied";
/** Says that `file` stayed with the package that this one is a copy of. */
export const leaveBehind = (root: string, file: string, row: Pick<Decision, "at" | "decision" | "why">): Decision =>
  appendDecision(root, { ...row, actor: RECORDER, evidence: file, result: NOT_COPIED });

/** The rows that name a record of `file` which is not among `seals` and did not stay behind. The number of a row is its place in the log. */
export function removed(rows: readonly Decision[], file: string, seals: readonly string[]): { row: number; decision: string }[] {
  const kept = new Set(seals.map(sealedAs));
  const about = ({ actor, evidence }: Decision): boolean => actor === RECORDER && evidence === file;
  const left = rows.findLastIndex((row) => about(row) && row.result === NOT_COPIED);
  return rows.flatMap((row, i) => (i > left && about(row) && row.result.startsWith(sealedAs("")) && !kept.has(row.result) ? [{ row: i + 1, decision: row.decision }] : []));
}

export function appendDecision(root: string, input: Omit<Decision, "chain">): Decision {
  const file = join(root, LEDGER_FILE);
  const text = existsSync(file) ? readFileSync(file, "utf8") : "";
  const rows = parseLedger(text);
  const broken = firstBrokenRow(rows);
  if (broken !== null) throw new Error(`${LEDGER_FILE}: row ${broken} was changed after it was written`);
  const row = {
    at: input.at,
    actor: oneCell(input.actor),
    decision: oneCell(input.decision),
    why: oneCell(input.why),
    evidence: oneCell(input.evidence),
    result: oneCell(input.result),
  };
  const saved: Decision = { ...row, chain: link(rows.at(-1)?.chain ?? START, row) };
  const lines = text === "" ? [COLUMNS.join("\t")] : [];
  lines.push(COLUMNS.map((column) => saved[column]).join("\t"));
  appendFileSync(file, `${lines.join("\n")}\n`);
  return saved;
}
