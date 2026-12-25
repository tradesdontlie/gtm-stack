import { readFileSync } from "node:fs";
import { addressesIn, placeOf } from "../../src/addresses.ts";
import { NAME, quoteSpans } from "../../src/asset-text.ts";
import { brokenChannelRules, type ChannelRules } from "../../src/channel-rules.ts";
import { evidence, figures, statedFigures, unproven, type Figure } from "../../src/figures.ts";
import { contains, normalize } from "../../src/text.ts";
import type { Finding, Request } from "../kernel/job.ts";
import type { Style } from "../styles/style.ts";
import type { Voice } from "../voices/voice.ts";
import { HEADS, isOfUs, ITS, unstated, type Unstated } from "./examples.ts";
import { statedIn } from "./rests.ts";
import { countedWords, fingerprint, holdsPhrase, sentencesOf, sharedRuns, wordsOf } from "./words.ts";

/** What a text is held against. `today` is an ISO day. */
export type Held = { request: Request; style: Style; voice: Voice; others: readonly Voice[]; channel: ChannelRules | null; today: string };
type Given = Pick<Finding, "gate" | "quote" | "defect"> & Partial<Finding>;
const finding = (given: Given): Finding => ({ severity: "major", replacement: "", from: "program", ruling: "upheld", ...given });
/** Something that has the form of a mistake and may be none. Code cannot read what is meant, so a judge does, and the owner may answer it. */
const doubt = (given: Given): Finding => finding({ from: "reviewer", ruling: "unclear", ...given });

// --- Truth, law and price -------------------------------------------------------

export const GAP = /\[NEED PROOF[^\]]*\]/giu;

/** "[trial link]" and "[Sender name]" may be places that somebody still has to fill in. "[Start your free trial]" is a button. A template of an app keeps its places, so this stops nothing and only tells the owner. */
export const blanks = (text: string, { action }: Pick<Request, "action">): string[] =>
  [...new Set(text.replace(GAP, "").match(/\[[^\]\n]{1,60}\](?!\()/gu) ?? [])].filter((slot) => !action.words.some((word) => holdsPhrase(slot, word)) && /\p{L}{2}/u.test(slot));
/** The customers' words that a text may repeat. */
export const repeatable = ({ language }: Pick<Request, "language">): string[] => language.filter(({ permission }) => permission !== "internal only").map(({ text }) => text);
/** What the request states, which the text may repeat. */
export const material = (request: Request): string => {
  const { product, what, reader, action, facts, note = "", footer = "", sender = "" } = request;
  return [product, what, reader, action.do, action.link ?? "", sender, ...action.words, ...facts.map(({ text }) => text), ...repeatable(request), note, footer].join("\n");
};

/** Digits that are a name or an hour, and no amount. */
const NO_AMOUNT = /(?<![\p{L}\p{N}$-])(?:W-[249]s?|I-9s?|1099s?|401\(k\)s?|\d{1,2} o['\u2019]clock|9[- ]to[- ]5|50[-/]50)(?![\p{L}\p{N}])/giu;
/** The texts whose numbers a sum may use. A street number in the footer counts nothing. */
export const numbered = ({ facts, what, reader, action }: Request): string[] => [...facts.map(({ text }) => text), what, reader, action.do].map((text) => text.replace(NO_AMOUNT, "_"));
const GOES_ON = /^(?:it|its|this|that|these|those|they|their|the (?:app|tool|software|program|service|product|price|plan))\b/iu;
/** What a stranger wrote proves nothing about us, so a sentence of theirs that names the product, and what goes on from it, does not count. */
function ofThemselves(message: string, product: string): string {
  let wasOfUs = false;
  return sentencesOf(message).filter((sentence) => !(wasOfUs = holdsPhrase(sentence, product) || (wasOfUs && GOES_ON.test(sentence)))).join("\n");
}
/** An answer may repeat what its author said of themselves, such as "I pay $180". */
export const numberedByThem = ({ occasion, product }: Request): string[] => (occasion?.answer ? [ofThemselves(occasion.text, product).replace(NO_AMOUNT, "_").replace(/\b(?:free|no charge)\b/giu, "_")] : []);

/** "Before 6" says the same as the "6 a.m." of a fact, so it is no figure of its own. "By 6 studios" is one. */
function withoutClock(text: string, known: readonly Figure[]): string {
  const hours = known.flatMap(({ readings }) => readings.filter(({ unit, value }) => unit === "time" && value % 100 === 0).map(({ value }) => (value / 100) % 12 || 12));
  return hours.length ? text.replace(new RegExp(String.raw`\b(before|by|at|until|till|after|past|around) (?:${hours.join("|")})(?![\p{L}\p{N}:%]|\.\d|\s(?:\p{Ll}{3,}s|percent|per cent)\b)`, "giu"), "$1 then") : text;
}

const TIME_UNITS = new Set(["second", "minute", "hour", "day", "week", "month", "year"]);
/** "The over-40 list" names a limit, and the number counts no lists. "Over-40 restaurants" counts them. */
const LIMIT = /\b(?:over|under|past|above|below)-\d[\d,.]*(?= (?:list|hours?|crowd|rule|line|mark|week|report|alert|limit|threshold|warning|flag)s?\b)/giu;
/** "30 have switched" counts somebody, and "whoever is past 40 gets a second look" does not. */
const isCrowd = (text: string, shown: string): boolean => new RegExp(String.raw`(?<!\b(?:past|above|below|first|last) )(?<![\p{L}\p{N}.,$])${shown.replace(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`)}\+? (?:have|were|get|go|need|use|chose|joined|switched|signed)\b`, "iu").test(text);
/** "30 states" and "30-person teams", where the number has no unit of its own and counts something else than time. "30 free days" does not. */
const isCountOf = (text: string, { shown, readings }: Figure): boolean =>
  readings.every(({ unit }) => !unit) && (isCrowd(normalize(text), shown) || countedWords(normalize(text).replace(LIMIT, "_"), shown).some((words) => words.length > 0 && !words.some((word) => TIME_UNITS.has(word.replace(/s$/u, "")))));
/** What a price of the facts is for: "$5 per employee", "$9 for each location". */
const pricedFor = (texts: readonly string[]): string[] => texts.flatMap((text) => [...normalize(text).matchAll(/\b(?:per|each|every) (\p{L}+)/giu)].map(([, thing]) => thing!.toLowerCase())).filter((thing) => !TIME_UNITS.has(thing));

/** "Tablepay pays your 11 people." The number is the reader's, although the sentence is about the product. */
const YOUR_PEOPLE = new RegExp(String.raw`\byour (?:\p{L}+ )?[\p{L}\p{N}]+[ -](?:${HEADS.join("|")})s?\b`, "giu");
/** "For a crew of 11, it costs $9": the part that speaks of the product may come later in the sentence. */
const saysIts = (sentence: string): boolean => sentence.split(/(?:[,;:]|\b(?:and|but|so)\b)\s*/iu).some((part, i) => ITS.test(part) && (i === 0 || !/^(?:it|the \p{L}+) (?:is|has|does)\b(?! (?:only |just )?\p{Sc})/iu.test(part)));
/** Whether a figure of an answer can rest on what its author said of themselves. In a sentence about us it cannot, wherever else it stands. */
function aboutThem(text: string, request: Request): (shown: string) => boolean {
  if (!numberedByThem(request).some((said) => evidence(said).length)) return () => false;
  let wasOfUs = false;
  const ofUs = sentencesOf(text).filter((sentence) => (wasOfUs = isOfUs(sentence, request.product) || saysIts(sentence) || (wasOfUs && GOES_ON.test(sentence)))).flatMap((sentence) => statedFigures(sentence.replace(YOUR_PEOPLE, "_")).map(({ shown }) => shown));
  return (shown) => !ofUs.includes(shown);
}

/** A figure that stands in no fact may still follow from them or belong to an example, so a judge gets to show the sum or to say so. */
function numbers(text: string, request: Request): Finding[] {
  const known = numbered(request).flatMap((each) => evidence(each));
  const read = withoutClock(asClock(text).replace(NO_AMOUNT, "_"), known);
  const said = statedFigures(read);
  // A date proves no count, and "30 days" proves nothing about "30 states".
  const counts = known.filter(({ kind }) => kind !== "date");
  const untimed = counts.map((figure) => ({ ...figure, readings: figure.readings.filter(({ unit }) => !TIME_UNITS.has(unit)) }));
  const missing = (figure: Figure): string | undefined => unproven([figure], isCountOf(read, figure) ? untimed : counts)[0];
  const isShown = (figure: Figure): boolean => missing(figure) === undefined;
  const open = said.filter((figure) => !isShown(figure));
  const { proven, made }: Unstated = open.length ? unstated(read, counts, isShown, pricedFor(numbered(request)), request.product) : { proven: new Set(), made: new Set() };
  const isTheirs = aboutThem(read, request);
  return open.filter(({ shown }, i) => !proven.has(shown) && open.findIndex((other) => other.shown === shown) === i).map((figure) => finding({
    gate: "veracity", severity: "blocker", quote: figure.shown, ruling: "unclear", sum: "", defect: `No verified fact shows ${missing(figure)}${made.has(figure.shown) ? ", and it is not plainly a made-up example" : ""}.`,
    ...(made.has(figure.shown) && { example: true as const }), ...(isTheirs(figure.shown) && { theirs: true as const }),
  }));
}

/** "At 10 that night" and "10 in the morning" are hours of the day. "We serve 10 in the morning" is a count. */
const HOUR = /(?<=\b(?:at|by|before|after|until|till|from|around|past|to) )(\d{1,2}(?::\d{2})?)(?= (?:(in the morning)|(?:in the (?:afternoon|evening)|at night|that night|tonight))\b)/giu;
const asClock = (text: string): string => text.replace(HOUR, (_, hour: string, morning?: string) => `${hour} ${morning ? "a" : "p"}.m.`);

/** A date or an hour in a sentence about us that no fact shows. A story may be set at 2 a.m., so a judge reads it. */
function dates(text: string, request: Request): Finding[] {
  const known = evidence(material(request)).filter(({ kind }) => kind === "date");
  const wrong = sentencesOf(asClock(text)).filter((sentence) => isOfUs(sentence, request.product) || ITS.test(sentence)).flatMap((sentence) => figures(sentence).filter(({ kind }) => kind === "date"));
  return unproven(wrong, known).map((quote) => (normalize(text).includes(quote) ? quote : quote.replace(/ [ap]\.m\.$/u, ""))).map((quote) => doubt({ gate: "veracity", severity: "blocker", quote, defect: "No verified fact gives this date or time. It may stand only when the text does not say it of the product or the offer." }));
}

const FEW = "two|three|four|five|six|seven|eight|nine|ten";
/** Amounts without a number to compare. A judge sees whether a fact carries them. */
const LOOSE_AMOUNTS = new RegExp([
  String.raw`(?:dozens|hundreds|thousands|millions) of \p{L}+`, String.raw`(?:half|most|a third|a quarter|two[- ]thirds|three[- ]quarters) of (?:all|our) \p{L}+`,
  String.raw`(?:one|${FEW}) (?:out of|in) (?:every )?(?:${FEW})(?! (?:minutes|hours|days|weeks|months|years)\b)`,
  String.raw`(?:doubles|doubled|triples|tripled|halves|halved) (?:your|our|their|the) \p{L}+`, String.raw`twice as \p{L}+`, String.raw`(?:cuts?|cutting) (?:your |the )?\p{L}+(?: \p{L}+)? in half`,
  String.raw`(?:founded|established|opened|started|since)(?: in)? (?:19|20)\d{2}`, String.raw`our \d+(?:st|nd|rd|th) \p{L}+`,
].map((each) => String.raw`(?<![\p{L}\p{N}])${each}(?![\p{L}\p{N}])`).join("|"), "giu");
function looseAmounts(text: string, request: Request): Finding[] {
  const known = normalize(material(request));
  return [...new Set(text.match(LOOSE_AMOUNTS) ?? [])].filter((quote) => !contains(known, quote))
    .map((quote) => doubt({ gate: "veracity", quote, defect: "No fact gives this amount." }));
}

const ACCOUNT = /(?<![\p{L}\p{N}._%+/@-])@[\p{L}\p{N}_][\p{L}\p{N}_.]*[\p{L}\p{N}_]/gu;
/** An address that nobody gave leads the reader to a stranger. One in brackets, such as [link], is a place that the sender fills in. */
function addresses(text: string, request: Request): Finding[] {
  const given = `${material(request)}\n${request.current ?? ""}`;
  const key = (address: string): string => JSON.stringify(placeOf(address));
  const known = new Set(addressesIn(given).filter((address) => placeOf(address)).map(key));
  const accounts = new Set((given.match(ACCOUNT) ?? []).map((account) => account.toLowerCase()));
  const strange = [
    ...addressesIn(text).filter((address) => !/^[[{]/u.test(address) && !known.has(key(address)) && !(placeOf(address) === null && given.includes(address))).map((address) => (text.includes(address) ? address : address.replace(/^(?:https:\/\/|mailto:)/u, ""))),
    ...(text.match(ACCOUNT) ?? []).filter((account) => !accounts.has(account.toLowerCase())),
  ];
  return [...new Set(strange)].map((quote) => finding({ gate: "veracity", severity: "blocker", quote, defect: "Nobody gave this address. Leave it out." }));
}

/** Words that the reader is told to send or say are nobody's statement: "Then text everyone else: "The job is filled."" In "owners say" and "Post from an owner", somebody else says them. */
const TO_SEND = /(?:(?:^|[.,:;!?\n]|\b(?:then|and|or|please|just|you can|you could))\s*(?:text|send|reply|write|say|type|post|answer|ask for)\b(?!\s(?:by|of|from(?! your (?:phone|desk|computer|laptop|account|inbox)\b))\b)|\bmade[- ]up\b)[^".!?\n]{0,60}(?::[\s>]*|\.[ \t]*\n[\s>]*)?$/iu;
/** "[school]" and "[First Name]" are places to fill in. "[Tablepay]" is how a quotation names what was meant. */
const TO_FILL = /\[(?:\p{Ll}[^\]\n]*|(?:(?:First|Last|Your|Their) )?[Nn]ame)\]/u;
/** "Reply to the person who asked" tells whom to write to, and not that somebody said what follows. */
const ASKER = /\b(?:who|that) (?:ask(?:s|ed)|wrote)\b/giu;
const SAYS = /\b(?:says|said|told|writes|wrote|ask(?:s|ed|ing))\b/iu;
/** These may also name what the reader answers: "Reply to the review with". */
const PUBLISHES = /\b(?:reviews?|reviewed|shared|posted|commented|reported|quoted|testimonials?)\b/iu;

const TELLING = 6;
/** What a customer said in confidence may shape a text, and it never stands in one. Six of its words in a row are its own too, unless the rest of the material has them. */
function confidences(text: string, request: Request): Finding[] {
  const { language } = request;
  const rest = ` ${wordsOf(material(request)).join(" ")} `;
  const words = wordsOf(text);
  const runs = words.slice(0, Math.max(0, words.length - TELLING + 1)).map((_, i) => words.slice(i, i + TELLING).join(" ")).filter((run) => !rest.includes(` ${run} `));
  const read = normalize(text);
  const quoted = quoteSpans(read).map(({ start, end }) => read.slice(start + 1, end - 1).replace(/[.,!?]$/u, "")).filter((words) => wordsOf(words).length >= 3);
  return language.filter(({ permission, text: phrase }) => permission === "internal only" && wordsOf(phrase).length >= 3).flatMap(({ text: phrase }) => {
    const whole = normalize(phrase).replace(/[.,!?]$/u, "");
    const said = ` ${wordsOf(phrase).join(" ")} `;
    const run = runs.find((each) => said.includes(` ${each} `));
    return contains(read, whole) ? [whole] : [...quoted.filter((words) => contains(normalize(phrase), words)), ...(run ? [asWritten(text, run)] : [])].slice(0, 1);
  }).map((quote) => finding({ gate: "veracity", severity: "blocker", quote, defect: "A customer said this in confidence. Say it in other words." }));
}

/** A line that holds only a dash and who said it: "- Nadia, Austin", "- **Nadia Haddad**, owner of two diners", "- a diner owner". "- No, and here is why" answers a question. */
const SIGNED = new RegExp(String.raw`^\s*-{1,2}\s*(?:(?!(?:Yes|No|Not|Never|Nope|None|Sure|Free)\b)${NAME}|(?:(?:an?|one|the) (?:\p{L}+ ){0,2}|(?:\p{Lu}\p{L}+ (?:\p{L}+ )?)?)(?:[Oo]wner|[Mm]anager|[Cc]ustomer|[Cc]lient|[Uu]ser|[Rr]eader|[Ff]ounder|[Tt]eacher|[Pp]arent|[Bb]uyer))(?:,\s(?!(?:and|but|so|it|you|we|they|that|this|because|not)\b)[^!?\n]{1,80}|\s\([^)\n]*\))?\s*$`, "u");
/**
 * Two words in quotation marks may be a label. Three are somebody's words, unless they only ask, as a list of common questions does. A question
 * that somebody seems to have asked, and quoted lines that end with a name, are testimonials or are none, so a judge reads them.
 */
function quotes(text: string, request: Request): Finding[] {
  const plain = (words: string): string => normalize(words.replace(/[*_]+/gu, "")).replace(/[\u00ab\u00bb\u201e\u201f]/gu, '"');
  const read = text.split("\n").map(plain).join("\n");
  const known = normalize(material(request));
  // One line with a dash is a name. More of them are a list.
  const isSigned = ([first = "", next = ""]: readonly string[]): boolean => SIGNED.test(first) && !/^\s*-/u.test(next);
  const isToSend = (start: number): boolean => TO_SEND.test(read.slice(Math.max(0, start - 80), start));
  const isSaid = (start: number, end: number): boolean => {
    const around = `${read.slice(Math.max(0, start - 40), start)} ${read.slice(end, end + 40)}`;
    return SAYS.test(isToSend(start) ? around.replace(ASKER, " ") : around) || (PUBLISHES.test(around) && !isToSend(start)) || isSigned(read.slice(end).split("\n").filter((line) => line.trim()));
  };
  // Quoted lines that end with such a line are a testimonial without quotation marks. A list in them has more than one dash.
  const blocks = [...text.matchAll(/(?:^[ \t]*>.*\n?)+(?:\n*[ \t]*[*_]*[-\u2010-\u2015].*$(?!\n+[ \t]*[*_]*[-\u2010-\u2015]))?/gmu)].flatMap(([block]) => {
    const lines = block.replace(/^[ \t]*>[ \t]?/gmu, "").split("\n").map(plain).filter(Boolean);
    const said = lines.slice(0, -1).join(" ");
    const oneLine = /^([^"]+?[.!?]) ?(-{1,2} ?.+)$/u.exec(lines.join(" "));
    if (said && !said.endsWith(":") && SIGNED.test(lines.at(-1)!) && !lines.slice(0, -1).some((line) => line.startsWith("-"))) return quoteSpans(said).some(({ start, end }) => wordsOf(said.slice(start, end)).length >= 3) ? [] : said;
    return lines.length === 1 && oneLine && SIGNED.test(oneLine[2]!) ? oneLine[1]! : [];
  });
  const spans = quoteSpans(read).map(({ start, end }) => ({ words: read.slice(start + 1, end - 1), asks: read[end - 2] === "?", said: isSaid(start, end), isTemplate: isToSend(start) || TO_FILL.test(read.slice(start, end)) }));
  const unknown = (each: readonly string[]): string[] => each.map((words) => normalize(words).replace(/[.,!?]$/u, "")).filter((words) => wordsOf(words).length >= 3 && !contains(known, words));
  return [
    ...unknown(spans.filter(({ asks, said, isTemplate }) => !asks && (said || !isTemplate)).map(({ words }) => words)).map((quote) => finding({ gate: "veracity", severity: "blocker", quote, defect: "Nobody in the material said this." })),
    ...unknown(spans.filter(({ asks, said, isTemplate }) => !asks && !said && isTemplate).map(({ words }) => words)).map((quote) => doubt({ gate: "veracity", severity: "blocker", quote, defect: "Nobody in the material said this. It may stand only when a reader sees at once that these are words for them to send or say." })),
    ...unknown([...spans.filter(({ asks, said }) => asks && said).map(({ words }) => words), ...blocks]).map((quote) => doubt({ gate: "veracity", severity: "blocker", quote, defect: "This stands there as the words of a person, and nobody in the material said it." })),
  ];
}

/** San Diego, Fort Wayne and St. Louis are places, and Martin Luther King has a day on which banks are closed. */
const NAMES = new RegExp(String.raw`(?<![\p{L}\p{N}'-]|\b(?:San|Santa|Saint|S[Tt]\.?|Fort|F[Tt]\.?|Mount|M[Tt]\.?|Lake|Port) )(?:${(JSON.parse(readFileSync(new URL("./names.json", import.meta.url), "utf8")) as string[]).join("|")})(?![\p{L}\p{N}]| Luther King\b)`, "gu");
/** In capitals these are words as well: "DON'T ROB YOUR FUTURE", "IN THE NICK OF TIME". */
const ALSO_WORDS = new Set("ROB NICK BOB CAROL JOSH LEO MIA RANDY JIMMY".split(" "));
/** An invented Maria is an invented testimonial. A heading writes her as MARIA. */
function people(text: string, request: Request): Finding[] {
  const plain = (words: string): string => words.replace(/\p{Lu}{3,}/gu, (word) => (ALSO_WORDS.has(word) ? word : `${word[0]}${word.slice(1).toLowerCase()}`));
  const known = new Set(plain(material(request)).match(NAMES) ?? []);
  const named = [...plain(text).matchAll(NAMES)].filter(([name]) => !known.has(name)).map(({ index, 0: name }) => text.slice(index, index + name.length));
  const strange = (title: RegExp): string[] => [...new Set(text.match(title) ?? [])].filter((name) => !contains(normalize(material(request)), name));
  const defect = (name: string): string => `The material names no ${name}. A person needs a source, or the text needs no person.`;
  return [
    ...[...new Set([...named, ...strange(/(?<!\p{L})(?:Mrs?|Ms|Dr|Prof)\.?[ \u00a0]\p{Lu}[\p{Ll}'\u2019][\p{L}'\u2019-]*/gu)])].map((name) => finding({ gate: "veracity", severity: "blocker", quote: name, defect: defect(name) })),
    // In capitals the same letters are a state, a product or a plan as well.
    ...strange(/(?<!\p{L})(?:MRS?|MS|DR|PROF)\.[ \u00a0]\p{Lu}[\p{Lu}'\u2019-]+/gu).map((name) => doubt({ gate: "veracity", severity: "blocker", quote: name, defect: defect(name) })),
  ];
}

const gaps = (text: string): Finding[] =>
  [...new Set(text.match(GAP) ?? [])].map((quote) => finding({ gate: "veracity", severity: "blocker", quote, defect: "A fact is missing here. Only you can supply it.", owner: true }));

/** Forbidden words and lengths are the writer's to fix. What the law wants from the sender is not. */
function channel(text: string, { channel: rules, request, today }: Held): Finding[] {
  if (!rules) return [];
  const whole = [text, request.footer].filter(Boolean).join("\n\n");
  const late = rules.expires < today
    ? [finding({ gate: "veracity", quote: "", defect: `The rules for this channel were last checked on ${rules.checkedOn} and are out of date.`, owner: true })] : [];
  return [...late, ...rules.rules.flatMap((rule) => brokenChannelRules({ ...rules, rules: [rule] }, whole).map((defect) => finding({
    gate: "veracity", severity: "blocker", quote: "", defect, ...(rule.kind === "required" && { owner: true as const }),
  })))];
}

// --- The other gates ---------------------------------------------------------------

const OTHER_ACTIONS = /\b(?:book|schedule|request|arrange) (?:a|your) (?:free )?(?:demo|call|meeting|consultation|tour)\b|\b(?:talk|speak) (?:to|with) (?:our )?sales\b|\bcontact (?:us|sales)\b|\b(?:subscribe to|sign up for) our newsletter\b|\bfollow us\b|\bdownload (?:our|the|your) (?:free )?(?:guide|ebook|e-book|report|white ?paper|brochure)\b|\bvisit our (?:website|blog)\b/giu;

function relevance(text: string, { action }: Request): Finding[] {
  if (!action.words.length) return [];
  const isWanted = (words: string): boolean => action.words.some((word) => words.toLowerCase().includes(word.toLowerCase())) || action.do.toLowerCase().includes(words.toLowerCase());
  return [
    ...(action.words.some((word) => holdsPhrase(text, word)) ? []
      : [finding({ gate: "relevance", severity: "blocker", quote: "", defect: `The text never asks the reader to ${action.do}.` })]),
    ...(text.match(OTHER_ACTIONS) ?? []).filter((words) => !isWanted(words)).map((quote) => finding({ gate: "relevance", quote, defect: `The only action is to ${action.do}.` })),
  ];
}

/** A rewrite keeps what the current text states. A shorter one may drop facts, and the owner hears which. */
function kept(text: string, request: Request): Finding[] {
  const { current, shorten } = request;
  if (current === undefined) return [];
  const still = new Set(statedIn(text, request));
  const lost = statedIn(current, request).filter((fact) => !still.has(fact));
  const longer = shorten && wordsOf(text).length >= wordsOf(current).length;
  return [
    ...lost.map((fact) => finding({ gate: "relevance", quote: "", defect: `The current text states this fact, and this one does not: ${fact.text}`, ...(shorten && { severity: "minor", owner: true }) })),
    ...(longer ? [finding({ gate: "density", quote: "", defect: `The text has ${wordsOf(text).length} words, and the current one has ${wordsOf(current).length}. It was meant to be shorter.` })] : []),
  ];
}

const sameWords = (a: readonly string[], b: readonly string[]): number => {
  const [one, two] = [new Set(a), new Set(b)];
  const shared = [...one].filter((word) => two.has(word)).length;
  return shared / (one.size + two.size - shared);
};

/** No writer counts words, and no reader notices a few more. In a button or a headline, one more shows. */
const LEEWAY = 1.15;
const COUNTED = 50;

function density(text: string, { words }: Style): Finding[] {
  const sentences = sentencesOf(text).map((sentence) => ({ sentence, words: wordsOf(sentence) }));
  // A short sentence that comes back is often meant to: "When it rips, we mend it. When it rips again, we mend it again."
  const isLong = ({ words }: { words: string[] }): boolean => new Set(words).size >= 7;
  const repeated = sentences.filter((one, i) => isLong(one) && sentences.slice(0, i).some((earlier) => sameWords(earlier.words, one.words) >= 0.8));
  const length = wordsOf(text).length;
  return [
    ...repeated.map(({ sentence }) => finding({ gate: "density", quote: sentence, defect: "An earlier sentence says this already." })),
    ...(length > words.max ? [finding({ gate: "density", severity: words.max > COUNTED && length <= words.max * LEEWAY ? "minor" : "major", quote: "", defect: `The text has ${length} words, and this kind of text takes at most ${words.max}.` })] : []),
  ];
}

/** The words of a run as they stand in the text, with its capitals and marks. */
const asWritten = (text: string, run: string): string =>
  new RegExp(run.split(" ").map((word) => word.replace(/[$.*+?^()[\]{}|\\]/gu, String.raw`\$&`).replaceAll("'", "['\u2019]")).join(String.raw`[^\p{L}\p{N}$]+`), "iu").exec(text)?.[0] ?? run;

function distinct(text: string, { request, voice, others }: Held): Finding[] {
  const own = ` ${wordsOf(material(request)).join(" ")} `;
  const isOurs = (run: string): boolean => own.includes(` ${run} `);
  const copied = (prints: string): string | undefined => sharedRuns(text, prints).find((run) => !isOurs(run));
  const rival = request.rivals.map(({ text }) => copied(fingerprint([text]))).find(Boolean);
  // The writer saw only the samples of its own voice. A short everyday sentence may stand in another one by chance.
  const isTelling = (run: string): boolean => run.split(" ").length >= 5;
  const sample = copied(voice.prints) ?? others.flatMap(({ prints }) => sharedRuns(text, prints)).find((run) => isTelling(run) && !isOurs(run));
  return [
    ...(rival ? [finding({ gate: "distinctiveness", quote: asWritten(text, rival), defect: "A competitor publishes the same words." })] : []),
    ...(sample ? [finding({ gate: "distinctiveness", severity: "blocker", quote: asWritten(text, sample), defect: "This line stands in a sample of the voice. Say it in new words." })] : []),
  ];
}

const BREAKS: Record<keyof Voice["limits"], readonly [found: RegExp, says: string]> = {
  contractions: [/\b(?:\p{L}+n't|(?:i|you|we|they|he|she|it|that|there|who|what)'(?:s|re|ve|ll|d|m))\b/iu, "This voice never shortens words."],
  exclamation: [/[^.!?\n]*!/u, "This voice never uses an exclamation mark."],
  question: [/[^.!?\n]*\?/u, "This voice never asks a question."],
  emoji: [/\p{Extended_Pictographic}/u, "This voice never uses an emoji."],
};
/** A heading may be the question that somebody searched for, and a customer speaks in their own voice. */
const voiceBreaks = (text: string, { limits }: Voice, { language }: Request): Finding[] =>
  (Object.keys(limits) as (keyof Voice["limits"])[]).flatMap((limit) => {
    const [found, defect] = BREAKS[limit];
    const own = language.reduce((rest, { text: said }) => rest.replaceAll(normalize(said), ""), normalize(limit === "question" ? text.replace(/^#.*$/gmu, "") : text));
    const quote = found.exec(own)?.[0].trim();
    return quote ? [finding({ gate: "voice", quote, defect })] : [];
  });

const syllables = (word: string): number => Math.max(1, (word.replace(/(?:[^l]e|es|ed)$/u, "").match(/[aeiouy]+/gu) ?? []).length);
/** The Flesch-Kincaid school grade of some sentences. */
export function grade(sentences: readonly string[]): number {
  const words = sentences.flatMap(wordsOf).filter((word) => /\p{L}/u.test(word));
  return words.length ? 0.39 * (words.length / sentences.length) + 11.8 * (words.reduce((sum, word) => sum + syllables(word), 0) / words.length) - 15.59 : 0;
}

const KNOWN_SHORT = new Set("AI AM API ATM BBQ CD CEO CFO CPA CSV DIY EST PST DJ DVD EU FAQ FBI GPS HR ID IRS IT LED LLC NBA NFL NYC OK PC PDF PIN PM PR PS QR RSVP SMS SUV TV UK URL US USA USB VAT VIP WIFI YES NO NEW FREE".split(" "));
/** "Customer relationship management (CRM)", "CRM (your list of customers)" and "CRM (Customer Relationship Management)". */
const isExplained = (text: string, short: string): boolean => new RegExp(String.raw`\p{L}\s\(${short}s?\)|(?<!\p{L})${short}s?\s\(\p{L}{3}`, "u").test(text);
function clarity(text: string, request: Request, style: Style): Finding[] {
  const sentences = sentencesOf(text.replace(GAP, ""));
  const known = new Set(wordsOf(material(request)));
  // Several words in capitals are a heading. One of them alone may be letters that stand for something.
  const strange = [...new Set(text.replace(GAP, "").replace(/(?<![\p{L}\p{N}])\p{Lu}{2,}(?:[\s:,-]+\p{Lu}{2,})+(?![\p{L}\p{N}])/gu, " ").match(/(?<![\p{L}\p{N}])\p{Lu}{2,6}(?![\p{L}\p{N}])/gu) ?? [])].filter((word) => !KNOWN_SHORT.has(word) && !isExplained(text, word) && !known.has(word.toLowerCase()));
  // The grade of a few words says nothing about them.
  const level = wordsOf(text).length >= 60 ? grade(sentences) : 0;
  const hardest = sentences.reduce((worst, sentence) => (grade([sentence]) > grade([worst]) ? sentence : worst), sentences[0] ?? "");
  return [
    // An accountant knows ACH and a cook may not, so a judge who knows the reader decides.
    ...strange.map((quote) => finding({ gate: "clarity", quote, defect: "Nothing says what these letters stand for.", ruling: "unclear" })),
    ...(level > style.grade + 2 ? [finding({ gate: "clarity", quote: hardest, defect: `The text needs grade ${level.toFixed(0)}, and this reader gets at most ${style.grade}. This is its hardest sentence.` })] : []),
  ];
}

/** Everything about a text that needs no reader. Each finding is certain, apart from the ones that wait for a judge. */
export function exactFindings(text: string, held: Held): Finding[] {
  const { request, style, voice } = held;
  return [
    ...relevance(text, request), ...kept(text, request), ...numbers(text, request), ...dates(text, request), ...looseAmounts(text, request), ...confidences(text, request), ...quotes(text, request), ...people(text, request), ...addresses(text, request), ...gaps(text), ...channel(text, held),
    ...density(text, style), ...distinct(text, held), ...voiceBreaks(text, voice, request), ...clarity(text, request, style),
  ];
}

/** What new wording states and the material does not hold. */
export const untruths = (text: string, request: Request): Finding[] => [numbers, dates, looseAmounts, quotes, confidences, people, addresses].flatMap((check) => check(text, request));
/**
 * The same for words that no judge will read, such as a promise, an idea or a suggestion. A figure of the message passes only when it stands there
 * as a figure and its author gave it of themselves. `message` is what the text starts from, when that is not the message that it answers.
 */
export function unfounded(text: string, request: Request, message?: string): Finding[] {
  const asked = message === undefined ? request : { ...request, occasion: { source: "", date: "", why: "", ...request.occasion, text: message, answer: true as const } };
  const theirs = numberedByThem(asked).flatMap((said) => evidence(said));
  return untruths(text, asked).filter((each) => !(each.theirs && !unproven(statedFigures(each.quote), theirs).length));
}
