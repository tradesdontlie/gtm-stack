import { figures, isMoney, unproven } from "../../src/figures.ts";
import { normalize } from "../../src/text.ts";
import { inParallel } from "../../src/parallel.ts";
import type { Engine } from "../engine.ts";
import { holdsPhrase } from "../gates/words.ts";
import { ask, jsonIn } from "../kernel/ask.ts";
import { packet, part } from "../kernel/packet.ts";
import type { Host } from "../../src/workspace.ts";
import { workFolder } from "./desk.ts";

export const ABOUT = ["promise", "words", "price", "action", "proof"] as const;
export type Place = { name: string; text: string };
export type Mismatch = { about: (typeof ABOUT)[number]; a: string; b: string; quoteA: string; quoteB: string; defect: string; from: "program" | "reviewer" };

const pairs = (places: readonly Place[]): [Place, Place][] => places.flatMap((a, i) => places.slice(i + 1).map((b): [Place, Place] => [a, b]));
const holds = ({ text }: Place, quote: string): boolean => normalize(text).toLowerCase().includes(normalize(quote).toLowerCase());

/** What code sees: a price that the next place does not repeat, and an action that the next place does not offer. */
export function exactMismatches(a: Place, b: Place, action: readonly string[]): Mismatch[] {
  const prices = ({ text }: Place) => figures(text).filter(isMoney);
  // "$49 a month" and "$49 a year" are two prices.
  const lost = prices(b).length ? prices(a).filter((price) => unproven([price], prices(b)).length) : [];
  const [here, there] = [a, b].map(({ text }) => action.find((words) => holdsPhrase(text, words)));
  const base = { a: a.name, b: b.name, from: "program" as const };
  return [
    ...lost.map(({ shown }): Mismatch => ({ ...base, about: "price", quoteA: shown, quoteB: "", defect: `${b.name} states prices, and this one is not among them.` })),
    ...(here && !there ? [{ ...base, about: "action" as const, quoteA: here, quoteB: "", defect: `${b.name} does not offer what ${a.name} asks for.` }] : []),
  ];
}

function readMismatches(answer: string, a: Place, b: Place): Mismatch[] {
  const given = jsonIn(answer) as Partial<Record<"about" | "first" | "second" | "defect", unknown>>[];
  if (!Array.isArray(given)) throw new Error("The mismatches are not a list.");
  return given.flatMap(({ about, first, second, defect }) => {
    const known = ABOUT.find((each) => each === about);
    if (!known || typeof first !== "string" || typeof second !== "string" || typeof defect !== "string" || !first.trim() || !holds(a, first) || (second && !holds(b, second))) return [];
    return [{ about: known, a: a.name, b: b.name, quoteA: first, quoteB: second, defect, from: "reviewer" as const }];
  });
}

/** Follows the reader from one place to the next, such as advert, page and product, and lists where the message changes on the way. */
export async function matchPlaces(engine: Pick<Engine, "start"> & { host: Pick<Host, "project"> }, places: readonly Place[], action: readonly string[]): Promise<Mismatch[]> {
  if (places.length < 2) throw new Error("Give at least two places to compare.");
  const folder = workFolder(engine.host, "match", places);
  const steps = pairs(places).filter(([a, b]) => places.indexOf(b) === places.indexOf(a) + 1);
  return (await inParallel(steps, 4, async ([a, b]) => {
    const asked = packet("reviewer", [part("drafts", `[first: ${a.name}]\n${a.text}\n\n[second: ${b.name}]\n${b.text}`)],
      `A reader goes from the first text to the second. List each place where the second one breaks what the first one led them to expect: another promise, another word for the same thing, another price or condition, another action, or a proof that is gone. Leave out what the second text only adds. The list may be empty.
Answer with JSON only: [{"about":"${ABOUT.join("|")}","first":"exact words from the first text","second":"exact words from the second text, or empty when it is missing","defect":"at most 20 words"}]`);
    const { value } = await ask(folder, asked, (answer) => readMismatches(answer, a, b), engine.start);
    // The reviewer often sees the same thing and can say more about it.
    const isSeen = (one: Mismatch): boolean => value.some(({ about, quoteA }) => about === one.about && normalize(quoteA).toLowerCase().includes(normalize(one.quoteA).toLowerCase()));
    return [...exactMismatches(a, b, action).filter((one) => !isSeen(one)), ...value];
  })).flat();
}

export const mismatchText = (found: readonly Mismatch[]): string => found.length
  ? found.map(({ about, a, b, quoteA, quoteB, defect }) => `- ${about}, ${a} to ${b}: "${quoteA}" ${quoteB ? `became "${quoteB}"` : "is missing"}. ${defect}`).join("\n") : "Every place keeps the same promise, words, price and action.";
