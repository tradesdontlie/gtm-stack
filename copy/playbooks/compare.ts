import { randomInt } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { digest } from "../../src/canonical.ts";
import { saveJson, type Host } from "../../src/workspace.ts";

/** Fixed before anybody compares. Somebody who guesses wins ten of twelve in 1.9% of all tries. */
export const PAIRS = 12;
export const WINS = 10;
export type Pair = { brief: string; old: string; new: string };
export type Result = { pairs: string; wins: number; of: number; passed: boolean; at: string };

const FILE = "pairs.json";
const RESULT = "result.json";
export const savePairs = (folder: string, pairs: readonly Pair[]): void => saveJson(folder, FILE, pairs);

/** Shows each pair in an order that nobody knows, and asks a person which one is better. It says who won only at the end. */
export async function compare(host: Pick<Host, "sealer" | "now">, folder: string, ask: (question: string) => Promise<string>, isNewFirst = (): boolean => randomInt(2) === 0): Promise<Result> {
  if (!existsSync(join(folder, FILE))) throw new Error(`There is nothing to compare in ${folder}.`);
  if (existsSync(join(folder, RESULT))) throw new Error("This comparison was made already. A second try would need new texts.");
  const pairs = JSON.parse(readFileSync(join(folder, FILE), "utf8")) as Pair[];
  if (pairs.length !== PAIRS) throw new Error(`A comparison needs ${PAIRS} pairs, and this one has ${pairs.length}.`);
  let wins = 0;
  for (const [i, pair] of pairs.entries()) {
    const newFirst = isNewFirst();
    const [one, two] = newFirst ? [pair.new, pair.old] : [pair.old, pair.new];
    let answer = "";
    while (answer !== "1" && answer !== "2") answer = (await ask(`Pair ${i + 1} of ${PAIRS}. ${pair.brief}\n\n===== 1 =====\n${one}\n\n===== 2 =====\n${two}\n\nWhich one is better? Type 1 or 2: `)).trim();
    if ((answer === "1") === newFirst) wins++;
  }
  const result: Result = { pairs: digest(pairs), wins, of: PAIRS, passed: wins >= WINS, at: host.now().toISOString() };
  saveJson(folder, RESULT, host.sealer.seal(result));
  return result;
}
