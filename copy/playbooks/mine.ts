import { normalize } from "../../src/text.ts";
import { inParallel } from "../../src/parallel.ts";
import type { Engine } from "../engine.ts";
import { wordsOf } from "../gates/words.ts";
import { ask, jsonIn } from "../kernel/ask.ts";
import { packet, part } from "../kernel/packet.ts";
import type { Permission } from "../kernel/job.ts";
import type { Host } from "../../src/workspace.ts";
import { workFolder } from "./desk.ts";

/** Where some text of customers comes from. `permission` says whether we may quote it in public. */
export type Origin = { source: string; date: string; permission: Permission; text: string };
export type Phrase = { text: string; source: string; date: string; permission: Permission; about: string };

const LONGEST = 30;
/** Finds the phrases in which customers name a problem, a wish or a doubt. A phrase counts only when it stands in the source word for word. */
export async function mine(engine: Pick<Engine, "start"> & { host: Pick<Host, "project"> }, product: string, origins: readonly Origin[]): Promise<{ phrases: Phrase[]; dropped: number }> {
  for (const { source, date, permission, text } of origins) if (![source, date, permission, text].every((each) => typeof each === "string" && each.trim())) throw new Error("Every text needs its source, its date and whether it may be quoted.");
  const folder = workFolder(engine.host, "mine", [product, origins]);
  let dropped = 0;
  const found = await inParallel(origins, 4, async ({ text, ...from }): Promise<Phrase[]> => {
    const asked = packet("collector", [part("request", product), part("source", text)],
      `Copy the phrases in which customers name a problem, a wish, a doubt or a result in their own words. Take concrete ones that a stranger would remember, and leave out praise that fits any product. At most ${LONGEST} words each.
Answer with JSON only, a list that may be empty: [{"text":"exact words","about":"problem|wish|doubt|result"}]`);
    const { value } = await ask(folder, asked, (answer) => jsonIn(answer) as { text?: unknown; about?: unknown }[], engine.start);
    const whole = normalize(text).toLowerCase();
    return (Array.isArray(value) ? value : []).flatMap(({ text: phrase, about }) => {
      const isExact = typeof phrase === "string" && phrase.trim() !== "" && wordsOf(phrase).length <= LONGEST && whole.includes(normalize(phrase).toLowerCase());
      if (!isExact) dropped++;
      return isExact ? [{ text: phrase.trim(), about: String(about), ...from }] : [];
    });
  });
  const seen = new Set<string>();
  return { dropped, phrases: found.flat().filter(({ text }) => !seen.has(text.toLowerCase()) && seen.add(text.toLowerCase())) };
}
