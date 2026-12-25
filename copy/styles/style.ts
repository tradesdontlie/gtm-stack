import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Request } from "../kernel/job.ts";

export const AWARENESS = ["unaware", "problem", "solution", "product", "most"] as const;
export type Style = {
  id: string;
  name: string;
  summary: string;
  channels: string[];
  awareness: string[];
  /** Words in the desired action that speak for this style. */
  actions: string[];
  /** The default voices, best first. */
  voices: string[];
  structure: string[];
  /** What the first lines have to do, when a reader of this kind of text leaves without it. The writers hear it. */
  first?: string;
  words: { min: number; max: number };
  /** The highest school grade that the text may need. */
  grade: number;
};

const FOLDER = import.meta.dirname;
export const styles = (folder = FOLDER): Map<string, Style> =>
  new Map(readdirSync(folder).filter((name) => name.endsWith(".json")).sort().map((name) => {
    const style = JSON.parse(readFileSync(join(folder, name), "utf8")) as Style;
    return [style.id, style];
  }));

/** The style that fits the channel first, then the action, then what the reader knows. An answer is an answer on every channel. Null when the channel is unknown. */
export function chooseStyle(all: ReadonlyMap<string, Style>, { style, channel, awareness, action, occasion }: Pick<Request, "style" | "channel" | "awareness" | "action" | "occasion">): Style | null {
  if (style !== undefined || occasion?.answer) return all.get(style ?? "answer") ?? null;
  const wish = action.do.toLowerCase();
  const fits = [...all.values()].filter(({ channels }) => channels.includes(channel)).map((candidate) => ({
    candidate, score: 2 * Number(candidate.actions.some((word) => wish.includes(word))) + Number(candidate.awareness.includes(awareness)),
  }));
  return fits.sort((a, b) => b.score - a.score || (a.candidate.id < b.candidate.id ? -1 : 1))[0]?.candidate ?? null;
}
