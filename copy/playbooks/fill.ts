import { inParallel } from "../../src/parallel.ts";
import { check, type Schema } from "../../src/schema.ts";
import { normalize } from "../../src/text.ts";
import { REQUEST, type Engine } from "../engine.ts";
import { unfounded, untruths } from "../gates/exact.ts";
import { ask, jsonIn } from "../kernel/ask.ts";
import { stage, type Job, type Request } from "../kernel/job.ts";
import { packet, part } from "../kernel/packet.ts";
import { workFolder } from "./desk.ts";

// Finds what is worth writing, so that nobody has to ask for a text.

/** Where a text can go: the channel, its reader and the one action there. `id` names it for the scout. */
export type Place = Pick<Request, "channel" | "reader" | "awareness" | "action" | "style" | "voice" | "footer" | "note"> & { id: string };
/** What stays the same from text to text. The owner sets it up once. */
export type Book = Pick<Request, "product" | "what" | "facts" | "language" | "rivals" | "voice" | "second" | "sender" | "practice"> & { places: Place[] };
/** What somebody wrote, and where. With `place`, a text of that place can go under it as an answer. */
export type Signal = { source: string; date: string; text: string; place?: string };

const { product, what, facts, language, rivals, voice, second, sender, practice, channel, reader, awareness, action, style, footer, note } = REQUEST.properties;
const LINE: Schema = { type: "string", minLength: 1 };
export const BOOK: Schema = {
  type: "object", additionalProperties: false, required: ["product", "what", "facts", "language", "rivals", "places"],
  properties: {
    product, what, facts, language, rivals, voice, second, sender, practice,
    places: { type: "array", minItems: 1, items: { type: "object", additionalProperties: false, required: ["id", "channel", "reader", "awareness", "action"], properties: { id: LINE, channel, reader, awareness, action, style, voice, footer, note } } },
  },
};
export const SIGNALS: Schema = { type: "array", items: { type: "object", additionalProperties: false, required: ["source", "date", "text"], properties: { source: LINE, date: LINE, text: LINE, place: LINE } } };

type Opening = { place: string; signal?: number; quote: string; why: string; idea: string; answer?: boolean };
const OPENINGS: Schema = {
  type: "array", items: { type: "object", required: ["place", "quote", "why", "idea"], properties: { place: LINE, signal: { type: "integer" }, quote: LINE, why: LINE, idea: LINE, answer: { type: "boolean" } } },
};
const LONGEST = 3000;
const SIGNALS_IN_ONE_CALL = 20;
const DONE = 40;

const plainly = (text: string): string => normalize(text).toLowerCase();

/**
 * Keeps an opening only when its words stand in the message or in what a customer said, when an answer goes where the message is, and when its
 * idea names no person, address, saying or number that stands neither in the book nor, for a number, in the message. The scout has read what strangers wrote, so what it says is checked like a text.
 */
export function requestsOf(book: Book, signals: readonly Signal[], openings: readonly Opening[]): Request[] {
  const { places, ...fixed } = book;
  return openings.flatMap(({ place: id, signal: n, quote, why, idea, answer }): Request[] => {
    const place = places.find((each) => each.id === id);
    const signal = n === undefined ? undefined : signals[n];
    const said = signal ?? book.language.find(({ text, permission }) => permission !== "internal only" && plainly(text).includes(plainly(quote)));
    if (!place || !said || !plainly(quote) || !plainly(said.text).includes(plainly(quote)) || (answer && signal?.place !== id)) return [];
    const { id: _, style: kind, ...where } = place;
    const day = signal?.date ?? "standing";
    // The style of a place is for texts of its own. An answer has its own kind.
    const request: Request = { ...fixed, ...where, ...(kind !== undefined && !answer && { style: kind }), occasion: { text: answer ? said.text : quote, source: said.source, date: day, why, idea, ...(answer && { answer: true as const }) } };
    // The idea may speak of a number in the message, such as the $180 that somebody pays. No text can take it for a fact, because no gate reads the idea.
    return unfounded(idea, request, said.text).some(({ example }) => !example) ? [] : [request];
  });
}

/** One message gets one answer, however often the scout sees it. A text of its own is the same again when it starts from the same words, even when the scout copies a few more of them or a few less. */
function isSame({ channel: here, occasion: a }: Request, { channel: there, occasion: b }: Request): boolean {
  const [one, two] = [plainly(a!.text), plainly(b!.text)];
  return here === there && a!.source === b!.source && Boolean(a!.answer) === Boolean(b!.answer) && (one === two || (!a!.answer && (one.includes(two) || two.includes(one))));
}

/** What an earlier run found and did not finish, because it was stopped or a model gave no answer. */
export const unfinished = ({ product: name }: Book, jobs: readonly Job[]): Job[] =>
  jobs.filter((job) => job.request.occasion && job.request.product === name && !job.ranking && ["requested", "planned", "working"].includes(stage(job)));

/** The same opening with what the book says today, or null when its place is gone or its idea rests on something that the book no longer says. */
export function renewed(book: Book, old: Request): Request | null {
  const { occasion, channel: where, reader: who } = old;
  const { places, ...fixed } = book;
  const place = places.find((each) => each.channel === where && each.reader === who);
  if (!place) return null;
  const { id: _, style: kind, ...rest } = place;
  const request: Request = { ...fixed, ...rest, ...(kind !== undefined && !occasion!.answer && { style: kind }), occasion: occasion! };
  // What the idea could say when the scout had it stays allowed. Only what the change of the book took away counts.
  const before = new Set(untruths(occasion!.idea ?? "", old).map(({ quote }) => quote));
  return untruths(occasion!.idea ?? "", request).some(({ quote, example }) => !example && !before.has(quote)) ? null : request;
}

/** Texts that wait on the desk and say something else than the book does now. */
export const outdated = (book: Book, jobs: readonly Job[]): Job[] =>
  jobs.filter((job) => job.request.occasion && job.request.product === book.product && stage(job) === "yours" && JSON.stringify(job.request.facts) !== JSON.stringify(book.facts));

/** Where the answers of today's scout are kept. */
export const scoutFolder = (engine: Engine, book: Book): string => workFolder(engine.host, "fill", [book, engine.host.now().toISOString().slice(0, 10)]);

/** The best openings first. What was written or turned down before does not come again. */
export async function scout(engine: Engine, book: Book, signals: readonly Signal[], most: number, jobs: readonly Job[]): Promise<Request[]> {
  const mistakes = [...check(BOOK, book, "book"), ...check(SIGNALS, signals, "signals")];
  if (mistakes.length) throw new Error(`This does not have the right form:\n${mistakes.map((line) => `- ${line}`).join("\n")}`);
  const strange = signals.find(({ place }) => place !== undefined && !book.places.some(({ id }) => id === place));
  if (strange) throw new Error(`The book has no place "${strange.place}".`);
  const old = jobs.filter(({ request }) => request.occasion && request.product === book.product);
  const written = old.map(({ request }) => request);
  const [refused, others] = [old.filter(({ rejected }) => rejected !== undefined), old.filter(({ rejected }) => rejected === undefined)];
  const done = [...refused, ...others.slice(0, DONE)].map(({ request: { occasion }, rejected }) => `- ${occasion!.idea ?? occasion!.why}${rejected === undefined ? "" : ` The owner turned it down: ${rejected}`} (${occasion!.source})`).join("\n");
  const fresh = signals.filter(({ source, text, place }) => !place || !written.some(({ channel: where, occasion }) => occasion!.answer && where === book.places.find(({ id }) => id === place)!.channel && occasion!.source === source && plainly(occasion!.text) === plainly(text)));
  const groups = fresh.length ? Array.from({ length: Math.ceil(fresh.length / SIGNALS_IN_ONE_CALL) }, (_, i) => fresh.slice(i * SIGNALS_IN_ONE_CALL, (i + 1) * SIGNALS_IN_ONE_CALL)) : [[]];
  const folder = scoutFolder(engine, book);
  const found = await inParallel(groups, 4, async (group) => {
    const read = (answer: string): Request[] => {
      const openings = jsonIn(answer) as Opening[];
      const wrong = check(OPENINGS, openings, "The openings");
      if (wrong.length) throw new Error(wrong.join("; "));
      return requestsOf(book, group, openings);
    };
    return (await ask(folder, scoutPacket(book, group, done, most), read, engine.start)).value;
  });
  // Each group is in order by itself, so the best of every group comes before the second of any.
  const mixed = Array.from({ length: Math.max(...found.map(({ length }) => length)) }, (_, i) => found.flatMap((list) => list[i] ?? [])).flat();
  return mixed.filter((request, n) => ![...written, ...mixed.slice(0, n)].some((other) => isSame(request, other))).slice(0, most);
}

function scoutPacket(book: Book, signals: readonly Signal[], done: string, most: number) {
  const places = book.places.map(({ id, channel: where, reader: who, action: { do: wish } }) => `${id}: ${where}, for ${who}. Action: ${wish}.`).join("\n");
  const messages = signals.map(({ source, date, text, place }, n) => `[${n}] ${date}, ${source}${place ? `, found at ${place}` : ""}\n${text.slice(0, LONGEST)}`).join("\n\n");
  return packet("scout", [
    part("request", `Product: ${book.product}, ${book.what}\n\nPlaces:\n${places}`), part("facts", book.facts.map(({ id, text }) => `${id} ${text}`).join("\n")),
    part("language", book.language.filter(({ permission }) => permission !== "internal only").map(({ text }) => `"${text}"`).join("\n")), part("source", messages), part("done", done),
  ], `Name at most ${most} openings for a text, the most useful one first. An opening is a place, a reader's situation, and something true that this company can say about it and that helps the reader.
- An answer goes under a message, and only at the place where that message was found. Answer only when the facts really help its author. Set "answer" to true and name the message.
- Any other opening starts from a message, or from the customers' own words, and becomes a text of its own.
- "quote" is copied exactly from that message or from those words. "why" says in one sentence why this is worth writing now. "idea" says in one or two sentences what the text tells the reader. Use nothing that the facts do not say. The writer of a text of its own never sees the message, so its idea points at nothing in it.
- No two openings tell the same reader the same thing. Leave out what was written before, and what is like something that the owner turned down.
Answer with JSON only: [{"place":"id","signal":0,"quote":"...","why":"...","idea":"...","answer":false}]. Leave out "signal" when the opening starts from the customers' words.`);
}
