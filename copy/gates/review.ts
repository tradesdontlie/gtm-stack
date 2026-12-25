import { check, type Schema } from "../../src/schema.ts";
import { normalize } from "../../src/text.ts";
import { jsonIn } from "../kernel/ask.ts";
import { DRAFTS, GATES, isSerious, SEVERITIES, type Fact, type Finding, type Gate, type Phrase, type Plan, type Quote, type Request } from "../kernel/job.ts";
import { packet, part, type Packet } from "../kernel/packet.ts";
import type { Diagnostic, Generative, Setting } from "../lexicon/lexicon.ts";
import type { Style } from "../styles/style.ts";
import { describe, sound, type Voice } from "../voices/voice.ts";
import { material as stated, numbered, numberedByThem, unfounded } from "./exact.ts";
import { lint, type Hit } from "./lint.ts";
import { follows, numbersIn } from "./sums.ts";
import { sentencesOf, wordsOf } from "./words.ts";

/** Everything that the prompts of one job are built from. */
export type Desk = { request: Request; plan: Plan; style: Style; voice: Voice; second?: Voice; diagnostic: readonly Diagnostic[]; generative: readonly Generative[] };
export type Text = { id: string; text: string };

export const settingOf = ({ request, style, voice, second }: Desk): Setting => ({ voice: voice.id, second: second?.id, channel: request.channel, style: style.id });

const facts = (known: readonly Fact[]): string => known.map(({ id, text }) => `${id} ${text}`).join("\n");
const said = (quotes: readonly (Quote & Partial<Phrase>)[]): string => quotes.map(({ text, permission }) => `"${text}"${permission === "internal only" ? " (said in confidence, so never repeat these words)" : ""}`).join("\n");

function brief({ request, plan, style }: Desk): string {
  const { product, what, channel, action, note, occasion } = request;
  return [
    `Product: ${product}, ${what}`, `Reader: ${plan.reader}`, `What the reader knows: ${request.awareness}`, `Channel: ${channel}. Kind of text: ${style.name}. ${style.summary}`,
    `The one promise: ${plan.promise}`, `The one action: ${action.words.length ? action.do : "none. The text asks for nothing."}`,
    `Facts that carry the promise: ${plan.proof.join(", ")}`, `Length: ${style.words.min} to ${style.words.max} words.`, `Order that works for this kind of text:\n${style.structure.map((step) => `- ${step}`).join("\n")}`,
    `Criteria, set before anything was written:\n${plan.criteria.map((criterion) => `- ${criterion}`).join("\n")}`, ...(occasion?.idea ? [`What it is about: ${occasion.idea}`] : []), ...(note ? [`Note: ${note}`] : []),
    ...(occasion?.answer ? [`The text is an answer in public. It helps the person who asked, also if they never buy. Where it names ${product}, it says plainly that the writer makes it.`] : []),
  ].join("\n");
}
/** The message that the text goes under. A text that only had an occasion does not show it, so nobody but the owner reads that one. */
const answered = ({ occasion }: Pick<Request, "occasion">) => part("occasion", occasion?.answer ? occasion.text : "");

const shown = (texts: readonly Text[]): string => texts.map(({ id, text }) => `[${id}]\n${text}`).join("\n\n");

// --- Writer ----------------------------------------------------------------------

const material = (desk: Desk) => [
  part("brief", brief(desk)), part("facts", facts(desk.request.facts)), part("language", said(desk.request.language)), part("profile", describe(desk.voice, desk.second)),
  part("current", desk.request.current ?? ""), answered(desk.request),
] as const;

const instead = ({ current, shorten }: Request): string =>
  current === undefined ? "" : `Your text replaces the one in use now. Keep its promise, its action and ${shorten ? "the facts that carry them, and leave out the rest" : "every fact it states"}. Take over no weak wording. `;
const answering = ({ occasion }: Request): string => (occasion?.answer ? "Answer the message, and begin with what helps its author most. Repeat neither their name nor their words. " : "");

/** The first angle of every plan. The writer who gets it hears of no angle and finds a way in alone. */
export const OWN_WAY = "The writer's own way in";

/**
 * A first draft gets what a good copywriter would ask for, and no more. With criteria, structure, moves, devices, counts and taboos in front of them, writers ticked them off, and a judge who knew nothing preferred one plain request.
 * A device goes in only where it is wanted: for a list of openings, or to test a new one.
 */
export function draftPacket(desk: Desk, angle: string, device?: Generative): Packet {
  const { request, style, voice, second } = desk;
  const { product, what, reader, channel, action, note, occasion, language, facts: known, current = "", sender } = request;
  const asked = [
    `One ${style.name.toLowerCase()} for ${product}, ${what}. Channel: ${channel}.`, `It is for ${reader}.`, action.words.length ? `The one thing the reader should do: ${action.do}.${action.link ? ` The link for it: ${action.link}` : ""}` : "It asks the reader for nothing.", ...(sender ? [`A text that is signed is signed by ${sender}.`] : []), ...(style.first ? [style.first] : []), ...(occasion?.idea ? [`What it is about: ${occasion.idea}`] : []), ...(note ? [note] : []),
    ...(occasion?.answer ? [`It is an answer in public. It helps the person who asked, also if they never buy. Where it names ${product}, it says plainly that the writer makes it.`] : []),
  ];
  return packet("writer", [part("brief", asked.join("\n")), part("facts", facts(known)), part("language", said(language)), part("profile", sound(voice, second)), part("current", current), answered(request), part("devices", device ? `${device.name}. ${device.definition} Example: "${device.example}" ${device.use}` : "")],
    `Write the text. ${angle === OWN_WAY ? "" : `A way in that no other writer got: ${angle}\n\n`}${instead(request)}${answering(request)}Write it the way a very good copywriter would: start with what this reader cares about, be specific, sound like a person, and stop when it is said. `
    + `Length: ${style.words.min} to ${style.words.max} words. Answer with the text only, ready to publish${channel === "email" ? ", and start with a line \"Subject: ...\"" : ""}.`);
}

/** The same text in another voice, for the owner's blind test of a voice. */
export const decoyPacket = (desk: Desk, other: Voice): Packet =>
  packet("writer", [part("brief", brief(desk)), part("facts", facts(desk.request.facts)), part("language", said(desk.request.language)), part("profile", describe(other)), answered(desk.request)],
    "Write this text in the voice above. Meet every criterion, and make it as good as you can. Answer with the text only, ready to publish, without notes.");

/** What a writer hears about a finding: the words, one plain sentence, and new wording that holds up. Never the name of a pattern. */
export type Fix = { passage: string; problem: string; suggestion?: string };

const GENERAL: Record<Gate, string> = {
  relevance: "This does not serve the reader or the action of the brief.", veracity: "The facts do not show this.", density: "Nothing is lost when this goes.",
  distinctiveness: "A competitor could publish this unchanged.", voice: "This does not sound like the voice.", clarity: "The reader would not understand this on first reading.", slop: "Say this in plain words of your own.",
};

export function tell(finding: Finding, { request, diagnostic, voice, second, style }: Pick<Desk, "request" | "diagnostic" | "voice" | "second" | "style">): Fix {
  const { gate, quote, defect, replacement, entry, from } = finding;
  const cited = diagnostic.find(({ id }) => id === entry);
  // A reviewer who saw the patterns may have named or quoted one, and then the writer gets the plain sentence for this gate.
  const names = (text: string, more: (entry: Diagnostic) => string[]): boolean => diagnostic.some((entry) => [entry.id, entry.name, entry.kind, entry.definition, ...more(entry)].some((words) => text.toLowerCase().includes(words.toLowerCase())));
  const leaks = (from === "reviewer" && HALVES[1]!.includes(gate)) || names(defect, ({ example }) => [example]);
  const holds = replacement.trim() !== "" && !names(replacement, ({ example }) => [example]) && !unfounded(replacement, request).length
    && !lint(replacement, diagnostic, { voice: voice.id, second: second?.id, channel: request.channel, style: style.id }).some(({ permitted }) => !permitted);
  return { passage: quote, problem: cited ? cited.fix : leaks ? GENERAL[gate] : defect, ...(holds && { suggestion: replacement }) };
}

export function fixPacket(desk: Desk, text: string, fixes: readonly Fix[]): Packet {
  return packet("writer", [...material(desk), part("draft", text), part("fixes", JSON.stringify(fixes, null, 1))],
    `Change only the passages listed under "Passages to change", and hold the voice. An empty passage means that something is missing or that the whole text is meant: change the sentence where it fits best. You need not take a suggestion. `
    + `Answer with JSON only: [{"old":"exact words copied from the text","new":"new words, or empty to delete them"}]`);
}

/** The words as they stand in the text. A model may write another kind of quotation mark, dash or space. */
function placeIn(text: string, words: string): { at: number; end: number } | null {
  const loose = normalize(words).split(" ").map((word) => word.replace(/[$.*+?^()[\]{}|\\]/gu, String.raw`\$&`)
    .replaceAll("'", "['\u2018\u2019\u201B\u2032]").replaceAll('"', '["\u201C\u201D\u2033]').replaceAll("-", "[-\u2010-\u2015\u2212]").replaceAll(String.raw`\.\.\.`, String.raw`(?:\.\.\.|\u2026)`)).join(String.raw`\s+`);
  const found = new RegExp(loose, "u").exec(text);
  return found && { at: found.index, end: found.index + found[0].length };
}

/** Takes a passage out and closes the gap that it leaves. The rest of the text keeps every space. */
function without(text: string, at: number, end: number): string {
  const [before, after] = [text.slice(0, at).replace(/[ \t]+$/u, ""), text.slice(end).replace(/^[ \t]+/u, "")];
  const [lines, more] = [/\n*$/u.exec(before)![0].length, /^\n*/u.exec(after)![0].length];
  if ((lines || !before) && (more || !after)) return before.slice(0, before.length - lines) + (before.trim() && after.trim() ? "\n".repeat(Math.max(lines, more)) : "") + after.slice(more);
  return lines || more || !before || !after || /^[.,;:!?)]/u.test(after) ? before + after : `${before} ${after}`;
}

/** Puts the changed passages in. Nothing else can move, because the writer never returns the whole text. */
export function applyFixes(text: string, answer: string): string {
  const edits = jsonIn(answer) as { old?: unknown; new?: unknown }[];
  if (!Array.isArray(edits)) throw new Error("The changes are not a list.");
  if (!edits.length) return text;
  let next = text;
  for (const { old, new: words } of edits) {
    // A change that quotes the text wrongly is left out, and the next review finds the same defect again.
    const place = typeof old === "string" && typeof words === "string" && old.trim() ? placeIn(next, old) : null;
    if (place) next = String(words).trim() ? next.slice(0, place.at) + String(words).trim() + next.slice(place.end) : without(next, place.at, place.end);
  }
  next = next.trim();
  if (!next || next === text) throw new Error("None of the changes quotes the text.");
  return next;
}

// --- Reviewer ---------------------------------------------------------------------

const ASKS: Record<Gate, string> = {
  relevance: "Would this reader, knowing what they know, care? Is there one action, and is it the one in the brief?",
  veracity: "Find each statement that the facts do not support: stated, implied, borrowed or inflated. A scene that is plainly the reader's own, or plainly an example, is no claim.",
  density: "Delete each sentence in turn. Flag it when nothing is lost.",
  distinctiveness: "Put a competitor's name in. Flag a line that stays true of anybody.",
  voice: "Flag a passage that breaks the voice. A signature move of the voice is right. A name, a number or a scene that the facts do not give is no break, because truth comes first.",
  clarity: "Flag a passage that this reader would not understand on first reading, or an unclear next step.",
  slop: "Look for the listed patterns, and give the ID of the pattern. Flag nothing that the voice's signature moves call for.",
};

/**
 * One call for meaning and one for wording. When this was decided, it found 136 of 147 defects planted in 21 texts and raised 7 false alarms.
 * One call for everything found 123 and raised 11, and one call for each gate found 142 and raised 34.
 */
export const HALVES: readonly (readonly Gate[])[] = [["relevance", "veracity", "voice", "clarity"], ["density", "distinctiveness", "slop"]];
export function reviewPacket(desk: Desk, texts: readonly Text[], gates: readonly Gate[]): Packet {
  const patterns = desk.diagnostic.map(({ id, name, definition, example }) => `${id}: ${name}. ${definition} "${example}"`).join("\n");
  return packet("reviewer", [
    ...material(desk), part("rivals", said(desk.request.rivals)), part("diagnostic", gates.includes("slop") ? patterns : ""), part("drafts", shown(texts)),
  ], `Check every text against ${gates.length > 1 ? "each gate" : "this gate and no other"}. Read it as a skeptical buyer, then as a competitor, then as a fact-checker.
${gates.map((gate) => `- ${gate}: ${ASKS[gate]}`).join("\n")}
"blocker" misleads the reader or breaks the law. "major": the text is better once this is changed. "minor": a matter of taste, on which a good writer may disagree.
Answer with JSON only, a list that may be empty:
[{"text":"id","gate":"name","quote":"exact words from the text","defect":"at most 15 words","severity":"minor|major|blocker","replacement":"new wording, or empty to delete","pattern":"d-id, for slop only"}]`);
}

const FOUND: Schema = {
  type: "array", items: {
    type: "object", required: ["text", "gate", "quote", "defect", "severity"],
    properties: { text: { type: "string" }, gate: { enum: [...GATES] }, quote: { type: "string" }, defect: { type: "string", minLength: 1 }, severity: { enum: [...SEVERITIES] } },
  },
};
type Raw = { text: string; gate: Gate; quote: string; defect: string; severity: Finding["severity"]; replacement?: unknown; pattern?: unknown };

const plainly = (text: string): string => normalize(text).toLowerCase().replace(/[^\p{L}\p{N}$%]+/gu, " ").trim();

/** Keeps a finding only when its quote stands in the text it names, word for word, and when it is about a gate that was asked for. */
export function readReview(answer: string, texts: readonly Text[], entries: readonly Diagnostic[], gates: readonly Gate[] = GATES): Map<string, Finding[]> {
  const raw = jsonIn(answer) as Raw[];
  const mistakes = check(FOUND, raw, "The review");
  if (mistakes.length) throw new Error(mistakes.join("; "));
  return new Map(texts.map(({ id, text }) => [id, raw.filter((each) => gates.includes(each.gate) && each.text.replace(/^\[|\]$/gu, "") === id && plainly(each.quote) && plainly(text).includes(plainly(each.quote))).map((each): Finding => ({
    gate: each.gate, severity: each.severity, quote: each.quote.trim(), defect: each.defect.trim(), replacement: typeof each.replacement === "string" ? each.replacement.trim() : "",
    from: "reviewer", ruling: each.gate === "veracity" ? "upheld" : "unclear", ...(entries.some(({ id }) => id === each.pattern) && { entry: String(each.pattern) }),
  }))]));
}

// --- Cold reader --------------------------------------------------------------------

export const readerPacket = (text: string, request: Pick<Request, "occasion"> = {}): Packet => packet("reader", [answered(request), part("draft", text)],
  'Read the text once. Then answer with JSON only: {"offer":"what is offered, in your words","for":"who it is for","next":"what the reader should do next, or nothing","lost":["each phrase you did not understand, copied exactly"]}');

type Read = { offer: string; for: string; next: string; lost: string[] };
const READ: Schema = { type: "object", required: ["offer", "for", "next", "lost"], properties: { offer: { type: "string" }, for: { type: "string" }, next: { type: "string" }, lost: { type: "array", items: { type: "string" } } } };

/** They stand in any answer, so they do not show that a reader found the action. */
const COMMON = new Set("a an and at by for from in is it its me my now of on one or our out so that the their them this to today up us we with you your".split(" "));
const LONGEST_TERM = 8;
/** Whether some words are a term that the text brought in, such as "a one-hour RPO". A whole sentence is no term, and the facts may use words that the reader knows. */
function isTerm(phrase: string, text: string, request: Request): boolean {
  const [words, known] = [wordsOf(phrase), new Set(wordsOf(stated(request)))];
  return words.length <= LONGEST_TERM && !sentencesOf(text).some((sentence) => plainly(sentence) === plainly(phrase)) && words.some((word) => /\p{L}{3}/u.test(word) && !known.has(word) && !COMMON.has(word));
}
/**
 * `took` is what a stranger thinks the text offers, and to whom. No code can judge it, so the owner reads it. The stranger may lack what every
 * reader of this text knows, so a judge who knows the reader rules on a strange term. Any other lost phrase is a remark for the owner.
 */
export function readColdReading(answer: string, text: string, request: Request): { findings: Finding[]; took: string } {
  const { action } = request;
  const read = jsonIn(answer) as Read;
  const mistakes = check(READ, read, "The reading");
  if (mistakes.length) throw new Error(mistakes.join("; "));
  const next = new Set(wordsOf(read.next));
  const asked = wordsOf([action.do, ...action.words].join(" "));
  const wanted = asked.some((word) => !COMMON.has(word)) ? asked.filter((word) => !COMMON.has(word)) : asked;
  const from = { from: "reader", replacement: "", ruling: "unclear" } as const;
  const findings: Finding[] = [
    ...(action.words.length && !wanted.some((word) => next.has(word)) ? [{ ...from, gate: "clarity" as const, severity: "major" as const, quote: "", defect: `A reader with no background took the next step to be: ${read.next}` }] : []),
    ...read.lost.filter((phrase) => plainly(phrase) && plainly(text).includes(plainly(phrase))).map((quote) => ({ ...from, gate: "clarity" as const, severity: isTerm(quote, text, request) ? "major" as const : "minor" as const, quote, defect: "A reader with no background did not understand this." })),
  ];
  return { findings, took: `${read.offer.trim()}, for ${read.for.trim()}` };
}

// --- Bringing the findings together ----------------------------------------------------

/** What the linter found. An entry that has earned it counts at once, and any other one waits for the judge. */
export const fromLint = (hits: readonly Hit[]): Finding[] => hits.filter(({ permitted }) => !permitted).map(({ entry, quote }) => ({
  gate: entry.kind === "unsupported claim type" ? "veracity" : "slop", severity: entry.severity, quote, defect: `${entry.name}. ${entry.definition}`, replacement: "",
  from: entry.blocks ? "program" : "reviewer", ruling: entry.blocks ? "upheld" : "unclear", entry: entry.id,
}));

/** Whole words only, because "$5" does not stand in "$50" and "POS" not in "deposit". */
const isAbout = (whole: Finding, part: Finding): boolean => whole !== part && plainly(part.quote) !== "" && ` ${plainly(whole.quote)} `.includes(` ${plainly(part.quote)} `);
/**
 * One finding for one defect. Of two that quote the same passage for the same gate, the more serious one stays, and then the earlier one.
 * About truth only equal quotes are one defect, because "$1,188" and "$1,188, the lowest price of all" are two statements. What code has
 * proven or a reviewer found untrue stays so, and a judge cannot dismiss it because code had only a doubt about the same words.
 */
export function withoutRepeats(findings: readonly Finding[]): Finding[] {
  const rank = ({ severity }: Finding): number => SEVERITIES.indexOf(severity);
  const isSame = (a: Finding, b: Finding): boolean => a.gate === b.gate && (plainly(a.quote) === plainly(b.quote) ? plainly(a.quote) !== "" || a.defect === b.defect : a.gate !== "veracity" && (isAbout(a, b) || isAbout(b, a)));
  const kept = findings.filter((one, i) => !findings.some((other, j) => i !== j && isSame(one, other) && (rank(other) > rank(one) || (rank(other) === rank(one) && j < i))));
  return kept.map((one) => (one.ruling === "unclear" && one.sum === undefined && findings.some((other) => other !== one && other.ruling === "upheld" && isSame(one, other)) ? { ...one, ruling: "upheld" } : one));
}

const halfOf = ({ gate }: Finding): number => HALVES.findIndex((gates) => gates.includes(gate));
/** One reviewer calls a passage a small thing, and the other one, who did not know that, marks it too. Then it is worth a ruling. */
export const withAgreement = (findings: readonly Finding[]): Finding[] => {
  const isSaidTwice = (one: Finding): boolean => findings.some((other) => other.from === "reviewer" && halfOf(other) !== halfOf(one) && (plainly(other.quote) === plainly(one.quote) || isAbout(one, other) || isAbout(other, one)));
  return findings.map((one) => (one.from === "reviewer" && one.severity === "minor" && plainly(one.quote) && isSaidTwice(one) ? { ...one, severity: "major", ruling: "unclear" } : one));
};

/** A reviewer may doubt a sentence only because of a figure in it. The judge then rules on both, because the figure can follow from the facts. */
export const withDoubts = (findings: readonly Finding[]): Finding[] =>
  findings.map((one) => (one.gate === "veracity" && one.from === "reviewer" && findings.some((other) => other.sum !== undefined && isAbout(one, other)) ? { ...one, ruling: "unclear" } : one));

/** Only these need a judge. Other doubts about truth, law and price are upheld without one, and a small doubt is not worth a call. */
export const needsRuling = (finding: Finding): boolean => finding.ruling === "unclear" && isSerious(finding);

export function judgePacket(desk: Desk, texts: readonly Text[], findings: readonly (Finding & { text: string })[]): Packet {
  const cited = desk.diagnostic.filter(({ id }) => findings.some(({ entry }) => entry === id)).map(({ id, name, definition, example, counterexample }) => `${id}: ${name}. ${definition} Defect: "${example}" No defect: "${counterexample}"`).join("\n");
  const list = findings.map(({ text, gate, quote, defect, severity, entry, sum, example, theirs }, n) => ({ n, text, gate, quote, defect, severity, ...(entry && { pattern: entry }), ...(sum !== undefined && { sum }), ...(example && { example }), ...(theirs && { theirs }) }));
  const byThem = findings.some(({ theirs }) => theirs) ? ` One with "theirs" may also rest on the numbers of the message that the text answers. Dismiss it with a sum of those, such as "180" or "180*12", only when the text says it of the author of the message, and never when it says it of the product or its price.` : "";
  return packet("judge", [
    part("brief", `${brief(desk)}\nVoice: ${desk.voice.name}. ${desk.voice.summary}`), part("facts", facts(desk.request.facts)), answered(desk.request), part("drafts", shown(texts)), part("cited", cited), part("findings", JSON.stringify(list, null, 1)),
  ], `Rule on each finding. A finding with a "sum" is about a figure that no fact states. Dismiss it only when the figure follows from the numbers in the facts, by arithmetic or by converting a unit, and then give the sum in plain numbers, such as "49*12", "1000/2", or "12*1" for how often once a month is in a year. A sum uses only numbers from the facts and the sizes of units, and at least one from the facts, so half of half a liter is "1000/2/2" and not "500/2". What the facts call free costs "0", if the text says it of the same thing and the same time. Otherwise uphold it. One with "example" may also be made up to show how something works, as in "Say the pool is $600 for 120 hours. That is $5 an hour." Dismiss it with the sum "example" only when a reader sees at once that it is made up, and when it neither states nor promises what the product or its customers did, take, save, earn or pay.${byThem} When another finding quotes a sentence with such a figure, dismiss it only if it doubts nothing but the figure.
Answer with JSON only, one ruling for each number: [{"n":0,"ruling":"upheld|dismissed|unclear","sum":"only for a dismissed figure, or example"}]`);
}

/** What a judge gives instead of a sum for a figure of a made-up example. */
export const MADE_UP = "example";
/** The rulings, in the order of the findings. A figure is cleared by a sum that comes out, or when code and the judge both see a made-up example. */
export function readRulings(answer: string, findings: readonly (Finding & { text?: string })[], request: Request): Pick<Finding, "ruling" | "sum">[] {
  const given = jsonIn(answer) as { n?: unknown; ruling?: unknown; sum?: unknown }[];
  if (!Array.isArray(given)) throw new Error("The rulings are not a list.");
  const [known, withTheirs] = [numbersIn(numbered(request)), numbersIn([...numbered(request), ...numberedByThem(request)])];
  const rulings = findings.map((finding, n): Pick<Finding, "ruling" | "sum"> => {
    const { ruling, sum } = given.find((each) => each.n === n) ?? {};
    if (finding.sum !== undefined) return ruling === "dismissed" && typeof sum === "string" && ((finding.example && sum === MADE_UP) || follows(finding.quote, sum, finding.theirs ? withTheirs : known)) ? { ruling, sum } : { ruling: "upheld", sum: "" };
    // A finding without a ruling goes to the owner.
    return { ruling: ruling === "upheld" || ruling === "dismissed" ? ruling : "unclear" };
  });
  // A sentence cannot be true while a figure in it stands on nothing.
  const isWrong = (finding: Finding & { text?: string }): boolean => findings.some((other, n) => other.sum !== undefined && other.text === finding.text && rulings[n]!.ruling === "upheld" && isAbout(finding, other));
  return rulings.map((each, n) => (findings[n]!.gate === "veracity" && each.ruling === "dismissed" && isWrong(findings[n]!) ? { ruling: "upheld" } : each));
}

// --- Planner -------------------------------------------------------------------------

export const ANGLES = 8;
export const PICKED = DRAFTS - 1;
export const UNLIKELY = 0.1;
export const FEWEST_UNLIKELY = 4;

export function planPacket(request: Request, style: Style, choices: readonly Voice[]): Packet {
  const { product, what, reader, awareness, channel, action, note, occasion } = request;
  return packet("planner", [
    part("request", [`Product: ${product}, ${what}`, `Reader: ${reader}`, `What the reader knows: ${awareness}`, `Channel: ${channel}`, `Action: ${action.words.length ? action.do : "none"}`, ...(occasion?.idea ? [`What it is about: ${occasion.idea}`] : []), ...(note ? [`Note: ${note}`] : [])].join("\n")),
    part("facts", facts(request.facts)), part("language", said(request.language)), part("current", request.current ?? ""), answered(request),
    part("options", `Kind of text: ${style.name}. ${style.summary}\n${style.structure.map((step) => `- ${step}`).join("\n")}\n\nVoices:\n${choices.map(({ id, name, summary }) => `${id}: ${name}. ${summary}`).join("\n")}`),
  ], `Plan the text.${request.current === undefined ? "" : " It replaces the one in use now and keeps its promise and its action."}
1. Describe the one reader and the moment in which they meet the text, in one sentence.
2. State the single promise. The facts must carry it. Name the facts by their IDs.
3. Write three to five criteria that a stranger could check with yes or no. Each says what a good text does for this reader, and a weak line would fail it. Say nothing about writing style. Six writers take six different ways in, so a criterion never says in which line or sentence something stands, how the text opens or how many sentences it takes.
4. Choose the voice that suits this reader and this channel best, and say why in one sentence.
5. Give ${ANGLES} clearly different angles. An angle is one idea for how to reach this reader, in at most 25 words. Estimate how likely a typical writer would be to choose it. At least ${FEWEST_UNLIKELY} are below ${UNLIKELY.toFixed(2)}.
Answer with JSON only: {"reader":"...","promise":"...","proof":["F1"],"criteria":["..."],"voice":"id","why":"...","angles":[{"idea":"...","chance":0.05}]}`);
}

const STRING: Schema = { type: "string", minLength: 1 };
const PLAN: Schema = {
  type: "object", required: ["reader", "promise", "proof", "criteria", "voice", "why", "angles"],
  properties: {
    reader: STRING, promise: STRING, proof: { type: "array", minItems: 1, items: STRING }, criteria: { type: "array", minItems: 2, maxItems: 7, items: STRING }, voice: STRING, why: STRING,
    angles: { type: "array", minItems: ANGLES, maxItems: ANGLES, items: { type: "object", required: ["idea", "chance"], properties: { idea: STRING, chance: { type: "number", minimum: 0, maximum: 1 } } } },
  },
};

export function readPlan(answer: string, request: Request, style: Style, choices: readonly Voice[]): Plan {
  const plan = jsonIn(answer) as Plan;
  const mistakes = check(PLAN, plan, "The plan");
  if (mistakes.length) throw new Error(mistakes.join("; "));
  const strange = plan.proof.find((id) => !request.facts.some((fact) => fact.id === id));
  if (strange) throw new Error(`The plan cites the fact ${strange}, which does not exist.`);
  if (!choices.some(({ id }) => id === plan.voice)) throw new Error(`The plan chose the voice ${plan.voice}, which was not offered.`);
  if (plan.angles.filter(({ chance }) => chance < UNLIKELY).length < FEWEST_UNLIKELY) throw new Error(`Fewer than ${FEWEST_UNLIKELY} angles are unlikely.`);
  const loose = unfounded(plan.promise, request).map(({ quote }) => quote);
  if (loose.length) throw new Error(`The promise states something that no fact shows: ${loose.join(", ")}. Say in it only what the facts say.`);
  const { reader, promise, proof, criteria, voice, why, angles } = plan;
  return { reader, promise, proof, criteria, angles: [{ idea: OWN_WAY, chance: 1 }, ...angles.map(({ idea, chance }) => ({ idea, chance }))], style: style.id, voice, why, ...(request.second !== undefined && { second: request.second }) };
}

/** Says nothing that only this product could say, so a criterion that it meets tells nobody anything. */
const weakText = ({ product }: Request): string => `${product} is the better way to get things done. Save time, do more, and feel good about it. Learn more today.`;

export const acceptancePacket = (request: Request, criteria: readonly string[]): Packet => packet("judge", [
  part("brief", `Product: ${request.product}, ${request.what}\nReader: ${request.reader}\nCriteria:\n${criteria.map((criterion, i) => `${i + 1}. ${criterion}`).join("\n")}`), part("drafts", weakText(request)),
], "Which of the criteria does this text meet? Answer with JSON only, their numbers in a list that may be empty: [2]");

/** The criteria that a weak text fails. One that it passes would let any draft through. */
export function readAcceptance(answer: string, criteria: readonly string[]): string[] {
  const met = jsonIn(answer);
  if (!Array.isArray(met)) throw new Error("The answer is not a list of numbers.");
  const left = criteria.filter((_, i) => !met.includes(i + 1));
  if (left.length < 2) throw new Error("A weak text meets nearly all criteria of the plan. Say more about the reader, the action or the facts in the request.");
  return left;
}

export const pickPacket = (desk: Desk): Packet => packet("judge", [part("brief", brief(desk)), part("facts", facts(desk.request.facts))],
  `Which ${PICKED} of these angles meet the criteria best and differ most from one another? Judge by the criteria only.\n${desk.plan.angles.flatMap(({ idea }, i) => (idea === OWN_WAY ? [] : [`${i + 1}. ${idea}`])).join("\n")}\nAnswer with JSON only: [2,3,5,6,8]`);

/** The places of the angles to write on. The writer without an angle always writes. */
export function readPick(answer: string, { angles }: Plan): number[] {
  const [given, own] = [jsonIn(answer), angles.findIndex(({ idea }) => idea === OWN_WAY)];
  const picked = Array.isArray(given) ? given.map((n) => Number(n) - 1) : [];
  if (picked.length !== PICKED || new Set(picked).size !== PICKED || picked.includes(own) || !picked.every((i) => angles[i])) throw new Error(`The judge did not pick ${PICKED} angles.`);
  return [own, ...picked];
}

// --- Ranker ----------------------------------------------------------------------------

/** One choice of the owner: the text they took, as they left it, and the first one that they did not take. */
export type Choice = { reader: string; took: string; left: string };
/** Orders texts that have passed. It says nothing about whether one may go out. */
export const rankPacket = (desk: Desk, texts: readonly Text[], choices: readonly Choice[]): Packet => packet("ranker", [
  part("brief", brief(desk)), part("facts", facts(desk.request.facts)), answered(desk.request),
  part("choices", choices.map(({ reader, took, left }, i) => `CHOICE ${i + 1}, for ${reader}\nTaken:\n${took}\n\nLeft:\n${left}`).join("\n\n")), part("drafts", shown(texts)),
], `Put these texts in order. First comes the one that would most likely make this reader stop, believe it and do the one action. ${choices.length ? "The owner's earlier choices show their taste. Where two texts are about equal, put first what the owner would take. " : ""}Length alone is no merit. Answer with JSON only, every ID once, best first: ["T1","T2"]`);

export function readRanking(answer: string, texts: readonly Text[]): string[] {
  const given = jsonIn(answer);
  const order = Array.isArray(given) ? given.map((id) => String(id).replace(/^\[|\]$/gu, "")) : [];
  if (order.length !== texts.length || !texts.every(({ id }) => order.includes(id))) throw new Error("The ranking does not name every text once.");
  return order;
}
