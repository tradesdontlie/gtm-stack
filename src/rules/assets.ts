import { creditAfter, NAME, parseAsset, publishable, quoteSpans, SAYS, type Sentence } from "../asset-text.ts";
import { brokenChannelRules, requiredWords, type ChannelRules } from "../channel-rules.ts";
import { dayEvidence, evidence, figures, statedFigures, unproven, type Figure } from "../figures.ts";
import { metricsDigest, withBasis } from "../store.ts";
import { contains, normalize } from "../text.ts";
import type { Claim, Package } from "../types.ts";
import { type Facts, type Found, type Rule } from "./facts.ts";
import { planFigures } from "./layers.ts";

// --- What counts as a claim -------------------------------------------------

/** Words that compare or rank. A sentence with one of them needs a claim. */
const COMPARISONS = [
  "better", "best", "worse", "worst", "faster", "fastest", "quicker", "quickest", "cheaper", "cheapest",
  "easier", "easiest", "simpler", "simplest", "safer", "safest", "smarter", "smartest", "stronger", "strongest",
  "bigger", "biggest", "larger", "largest", "smaller", "smallest", "higher", "highest", "lower", "lowest",
  "greater", "greatest", "longer", "longest", "shorter", "shortest", "cleaner", "cleanest", "clearer", "clearest",
  "fewer", "fewest", "most", "than", "versus", "vs", "unlike", "compared to", "compared with",
  "outperforms", "outperform", "beats", "superior", "unmatched", "unbeatable", "unrivaled", "unrivalled",
  "world-class", "top-rated", "industry-leading", "market-leading", "the leading", "the top",
  "the only", "the first and only", "first-ever", "no other",
];
/** Amounts in words. They need a claim wherever a number does. */
const AMOUNTS = [
  "number one", "1st", "twice", "doubles", "triples", "double the", "triple the", "half the", "half of", "dozens", "hundreds", "thousands", "millions",
];
/** Phrases that hold one of those words and compare nothing. */
const NOT_COMPARISONS = ["rather than", "other than", "at most"];
/** Groups whose opinion is a testimonial, even without quotation marks. */
const SPEAKERS = ["customers", "users", "clients", "buyers", "members", "owners", "people", "teams", "everyone", "reviewers"];

export const anyOf = (phrases: readonly string[]): RegExp =>
  new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${phrases.map((p) => p.replaceAll(" ", String.raw`\s+`)).join("|")})(?![\p{L}\p{N}])`, "giu");
const COMPARISON = anyOf([...COMPARISONS, ...AMOUNTS]);
const AMOUNT = anyOf(AMOUNTS);
const NOT_COMPARISON = anyOf(NOT_COMPARISONS);

// --- Praise by others ---------------------------------------------------------

/** `who` is a name, or null for a group such as customers. */
type Praise = { words: string; who: string | null; verb: string };

const LOVES = String.raw`love[sd]?|adore[sd]?|recommend(?:s|ed)?|trust(?:s|ed)?|praise[sd]?|endorse[sd]?|swears?\s+by|swore\s+by|raves?\s+about|raved\s+about`;
const PRAISES = [
  new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${SPEAKERS.join("|")})\s+(?<verb>says?|said|${LOVES})\b`, "giu"),
  new RegExp(String.raw`(?<![\p{L}\p{N}])(?<verb>[Tt]rusted|[Ll]oved|[Rr]ecommended|[Pp]raised|[Ee]ndorsed)\s+by\b(?:\s+(?<name>${NAME}))?`, "gu"),
  new RegExp(String.raw`(?<![\p{L}\p{N}])(?!(?:I|It|We|You|This|That|Nobody)\b)(?<name>${NAME})\s+(?<verb>says|said|${LOVES})\b`, "gu"),
];
const PRONOUNS = new Set(["he", "she", "they", "who", "everyone", "everybody", "someone"]);

/** The product is no witness: "Glaze Log recommends a test tile" says what it does. Nor is "Customers" a name; the first pattern finds groups. */
const praises = (text: string, product: string): Praise[] => PRAISES.flatMap((pattern) => [...text.matchAll(pattern)]).flatMap(({ 0: words, groups }) => {
  const { name, verb } = groups as { name?: string; verb: string };
  if (name === product || (name && SPEAKERS.includes(name.toLowerCase()))) return [];
  return [{ words, verb, who: name && !PRONOUNS.has(name.toLowerCase()) ? name : null }];
});

const SPEECH = new RegExp(String.raw`\b(?:${SAYS}|report)\b`, "iu");

/** `quotes` are the words of the sources under the cited claims. */
function praiseMistake({ words, who, verb }: Praise, cited: readonly Claim[], quotes: readonly string[]): string | null {
  const people = cited.flatMap((claim) => claim.testimonial?.person ?? []);
  const speaks = /^sa(?:y|id)/iu.test(verb);
  if (who === null) {
    const shows = speaks ? SPEECH : new RegExp(String.raw`\b${verb.slice(0, 4)}`, "iu");
    return people.length || quotes.some((quote) => shows.test(quote)) ? null
      : `says "${words}", but no cited claim is a testimonial or has such words in its quote. Cite one that does, or say only what you know, such as "used by".`;
  }
  // A company may be quoted on a fact, such as its price. The claim must then name it.
  if (people.some((person) => samePerson(person, who)) || (speaks && cited.some((claim) => isAbout(claim, who)))) return null;
  return `says "${words}", so it must cite a testimonial from ${who}${people.length ? `, but the claim is from ${people.join(" and ")}` : ""}. Cite one, or take the name out.`;
}

const FULL_NAME = new RegExp(`^${NAME}`, "u");
/**
 * The people of testimonials that a sentence says something about. One word is no certain name, because "Will" and "Grace" start
 * sentences too. A line with only a name, as under a picture, says nothing.
 */
const witnessesIn = ({ claims }: Package, text: string): { name: string; id: string }[] => [...claims.values()].flatMap(({ id, testimonial }) => {
  const [name = ""] = FULL_NAME.exec(normalize(testimonial?.person ?? "")) ?? [];
  return name.includes(" ") && contains(text, name) && /\p{L}/u.test(text.replaceAll(name, "")) ? [{ name, id }] : [];
});

// --- Quotations ---------------------------------------------------------------

/** `person` is null when the words are credited to somebody without a name, and undefined when they are credited to nobody. */
type Quotation = { words: string; person: string | null | undefined };

const DOCUMENT = "(?:page|site|website|listing|review|article|guide|policy|terms|rules|report|survey)";
const SPEAKER_BEFORE = new RegExp(String.raw`(?:(${NAME})\s+${SAYS}\b[^"]{0,30}|(${NAME})\s*:|[Aa]ccording\s+to\s+(${NAME}))[\s,:]*$`, "u");
const SPEECH_BEFORE = new RegExp(String.raw`(?<!\b${DOCUMENT}\s)\b(?:${SAYS})\b[^"]{0,30}$`, "u");
const SPEECH_AFTER = new RegExp(String.raw`^[\s,]*(?:-{1,2}\s*\S|(?:[\p{L}'-]+\s+){0,5}${SAYS}\b)`, "u");

function credit(before: string, after: string): Quotation["person"] {
  const [, says, colon, according] = SPEAKER_BEFORE.exec(before) ?? [];
  const person = creditAfter(after) ?? says ?? colon ?? according;
  if (person) return person;
  return SPEECH_BEFORE.test(before) || SPEECH_AFTER.test(after) ? null : undefined;
}

const wordCount = (text: string): number => (text.match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) ?? []).length;

/** Quoted words that count as evidence: three words or more, or any words credited to a named person. */
const quotations = (sentence: string): Quotation[] => quoteSpans(sentence).flatMap(({ start, end, closed }) => {
  const words = sentence.slice(start + 1, closed ? end - 1 : end).replace(/^[\s.,;:!?-]+|[\s.,;:!?-]+$/gu, "");
  const person = credit(sentence.slice(0, start), sentence.slice(end));
  return wordCount(words) >= 3 || (person && wordCount(words)) ? [{ words, person }] : [];
});

const nameParts = (name: string): string[] => normalize(name).toLowerCase().match(/\p{L}{2,}/gu) ?? [];
const samePerson = (a: string, b: string): boolean => nameParts(a).some((part) => nameParts(b).includes(part));
const quoteOf = (claim: Claim): string => (claim.class === "measured" ? claim.source.quote : "");
const isAbout = (claim: Claim, name: string): boolean => contains(normalize(`${claim.text} ${quoteOf(claim)}`), name);
const oneMark = (text: string): string => normalize(text).replaceAll('"', "'");

function quotationMistake({ words, person }: Quotation, cited: readonly Claim[]): string | null {
  const statements = cited.filter((claim) => claim.testimonial);
  if (person !== undefined && !statements.length) {
    return `credits the quotation "${words}" to a person, so it must cite a testimonial claim. Cite one, or say which page the words come from.`;
  }
  const matching = (person === undefined ? cited : statements).filter((claim) => contains(oneMark(quoteOf(claim)), oneMark(words)));
  if (!matching.length) return `quotes "${words}", which no cited claim has word for word. Copy the quote of the claim exactly.`;
  if (person && !matching.some((claim) => samePerson(claim.testimonial!.person, person))) {
    return `credits the quotation to ${person}, but the claim says it is from ${matching[0]!.testimonial!.person}. Name the right person.`;
  }
  return null;
}

// --- The rules ------------------------------------------------------------------

/**
 * Who reads the sentence. A buyer may be told nothing without a claim, except the `required` words that a rule asks for.
 * The owner reads reasons. They may name the figures of the `plan`, days and small counts, and may compare in plain words.
 */
type Reader = { is: "buyer"; required: readonly string[] } | { is: "owner"; plan: readonly Figure[] };
const saidTo = (reader: Reader, text: string): Figure[] => (reader.is === "owner" ? statedFigures(text) : figures(text));

/** Why a sentence needs a claim, or null when it states nothing that needs one. `known` are the figures that need none. */
function needsClaim(text: string, pkg: Package, reader: Reader, known: readonly Figure[]): string | null {
  const figure = saidTo(reader, text).find((said) => unproven([said], known).length);
  if (figure) return `the ${figure.kind === "date" ? "date" : "number"} "${figure.shown}"`;
  const [quotation] = quotations(text);
  if (quotation) return `the quotation "${quotation.words}"${quotation.person ? ` from ${quotation.person}` : ""}`;
  const [comparison] = text.replace(NOT_COMPARISON, "").match(reader.is === "owner" ? AMOUNT : COMPARISON) ?? [];
  if (comparison) return `the comparison "${comparison}"`;
  const [praise] = praises(text, pkg.meta.title);
  if (praise) return `the testimonial "${praise.words}"`;
  const [witness] = witnessesIn(pkg, text);
  return witness ? `the name of ${witness.name}, whose words are in {claim:${witness.id}},` : null;
}

/** What is wrong with a sentence as a statement of its claims. Whether a guess may appear is up to the caller. */
export function sentenceMistakes({ pkg }: Facts, { text, claims: ids, terms }: Sentence, reader: Reader): string[] {
  const undecided = terms.filter((id) => !pkg.terms.has(id));
  if (undecided.length) return undecided.map((id) => `cites the decision "${id}", which does not exist. Save it first with gtm_terms.`);
  // A decision settles numbers. What others say and how things compare still needs a claim.
  const known = [...(reader.is === "owner" ? reader.plan : []), ...evidence(...terms.map((id) => pkg.terms.get(id)!.text))];
  const own = reader.is === "buyer" ? reader.required.reduce((rest, words) => rest.replaceAll(words, " "), text) : text;
  if (!ids.length) {
    const reason = needsClaim(own, pkg, reader, known);
    return reason ? [`has ${reason} but no claim marker${terms.length ? ", and the decision it cites does not say that" : ""}. Add {claim:...} to that sentence, or take it out.`] : [];
  }
  const unknown = ids.filter((id) => !pkg.claims.has(id));
  if (unknown.length) return unknown.map((id) => `cites "${id}", which does not exist. Write one existing claim ID in each marker.`);

  const cited = ids.map((id) => pkg.claims.get(id)!);
  const shown = cited.flatMap((claim) => [...evidence(claim.text, quoteOf(claim)), ...dayEvidence(claim.date)]);
  const unbacked = unproven(saidTo(reader, own), [...known, ...shown]);
  const under = withBasis(pkg.claims, ids);
  const misquoted = [
    ...quotations(text).flatMap((quotation) => quotationMistake(quotation, cited) ?? []),
    ...praises(text, pkg.meta.title).flatMap((praise) => praiseMistake(praise, cited, under.map(quoteOf)) ?? []),
  ];
  const [witness] = witnessesIn(pkg, text).filter(({ name }) =>
    !under.some((claim) => (claim.testimonial && samePerson(claim.testimonial.person, name)) || isAbout(claim, name)));
  return [
    ...(unbacked.length ? [`says ${unbacked.join(" and ")}, but no cited claim says that number with that unit. Correct it, or cite the claim that has it.`] : []),
    ...misquoted,
    ...(witness && !misquoted.length ? [`names ${witness.name}, but no cited claim is about that person. Cite their words with {claim:${witness.id}}, or take the name out.`] : []),
  ];
}

/** Copy never states a guess, not even the one that a test is meant to settle. */
const guessesIn = ({ pkg }: Facts, { claims }: Sentence): string[] =>
  claims.filter((id) => pkg.claims.get(id)?.class === "hypothesized")
    .map((id) => `cites the guess "${id}". Buyers may only be told what is supported. Find evidence or take it out.`);

/** What a person can fill in without anybody having to check it. */
const HANDED_OVER = /\b(?:links?|urls?|address(?:es)?|names?|e-?mails?|phone|handle|pictures?|photos?|images?|screenshots?|logos?|videos?|files?|dates?|times?|signatures?)\b/iu;
/** Nobody could check a price or a customer's words that are filled in after the owner's yes. */
const PROOF = /\b(?:quot(?:e|ation)s?|testimonials?|ratings?|results?|statistics?|numbers? of|percent(?:age)?|prices?)\b/iu;
const HANDMADE_BLANK = /\[[^[\]]*\p{L}{2}[^[\]]*\]/gu;

export const assetClaims: Rule = (facts) => [
  ...facts.assets.flatMap(({ asset, text, sentences, blanks }): Found[] => {
    const at = (message: string): Found => ({ where: `asset:${asset.id}`, message });
    const rules = facts.channels.get(asset.channel);
    if (text === null) return [at(`The file assets/${asset.file} is missing or is not a text file, so its claims cannot be checked. Add it as text.`)];
    const required = rules ? requiredWords(rules, publishable(text)) : [];
    return [
      ...(/\{\s*(?:claim|term|fill)/iu.test(publishable(text)) ? [at("A marker is not written correctly. Write {claim:c-id} or {term:id} with one ID in each marker, and {fill:the signup link} for a blank.")] : []),
      ...sentences.flatMap(({ text: said, line }) => [...said.matchAll(HANDMADE_BLANK)].map(([blank]) =>
        at(`Line ${line} has the blank "${blank}", which the owner would not be told about. Write it as {fill:the signup link}, with words that say what is needed.`))),
      ...blanks.filter((needs) => PROOF.test(needs) || !HANDED_OVER.test(needs)).map((needs) =>
        at(`The blank "${needs}" asks for something that must be checked before the owner decides. Use a claim or a decision for it. If nobody knows it yet, leave the sentence out and let the owner find it out in the plan by day. A blank is for a link, a name, an address, a date or a picture.`)),
      ...sentences.flatMap((sentence) => [...sentenceMistakes(facts, sentence, { is: "buyer", required }), ...guessesIn(facts, sentence)].map((mistake) => at(`Line ${sentence.line} ${mistake}`))),
    ];
  }),
  ...[...facts.pkg.claims.values()].filter((claim) => claim.testimonial && claim.class !== "measured").map((claim) => ({
    where: `claim:${claim.id}`, message: "A testimonial must be classed as measured, with the person's exact words in a saved source.",
  })),
];

/** A decision says what the owner does, charges or promises. Without this check it would be a way around every rule for claims. */
export const ownerTerms: Rule = (facts) => [...facts.pkg.terms.values()].flatMap(({ id, text, why }) => {
  const at = (message: string): Found => ({ where: `term:${id}`, message });
  const fact = needsClaim(text, facts.pkg, { is: "buyer", required: [] }, figures(text));
  const plan = [...planFigures(facts.pkg), ...evidence(text)];
  const [blank] = parseAsset(why).blanks;
  return [
    ...(blank === undefined ? [] : [at(`The reason has the blank "${blank}", so the owner would agree to something open. Write the reason out, or ask for it in a question.`)]),
    ...(fact ? [at(`This decision has ${fact}. A decision only says what the owner does, charges or promises. Take the rest out, or make it a claim.`)] : []),
    ...parseAsset(why).sentences.flatMap((sentence) => sentenceMistakes(facts, sentence, { is: "owner", plan })).map((mistake) => at(`The reason ${mistake}`)),
  ];
});

/** Words that a channel or niche forbids, for text that is not an asset, such as the description of an action. */
export const forbiddenIn = (rules: ChannelRules, text: string): string[] =>
  brokenChannelRules({ ...rules, rules: rules.rules.filter(({ kind }) => kind === "forbidden") }, text);

export const channelRules: Rule = ({ assets, channels, today }) => assets.flatMap(({ asset, text }) => {
  const at = (message: string): Found => ({ where: `asset:${asset.id}`, message });
  const rules = channels.get(asset.channel);
  if (!rules) return [at(`There are no rules on file for the channel "${asset.channel}". Look them up and add them before you use the channel.`)];
  if (rules.expires < today) return [at(`The rules for the channel "${asset.channel}" expired on ${rules.expires}. Look them up again at ${rules.source}.`)];
  return text === null ? [] : brokenChannelRules(rules, publishable(text)).map(at);
});

export const metricsFirst: Rule = ({ assets, pkg }) => {
  const current = pkg.metrics && metricsDigest(pkg.metrics);
  return assets.filter(({ asset }) => asset.metricsDigest !== current).map(({ asset }) => ({
    where: `asset:${asset.id}`, message: "This asset was made for other success metrics than the current ones. Check it against the metrics and record it again.",
  }));
};

export const assetCurrent: Rule = ({ assets, digests }) => assets.flatMap(({ asset }) =>
  (["positioning", "monetization"] as const).filter((layer) => asset.inputs[layer] !== digests[layer]).map((layer) => ({
    where: `asset:${asset.id}`,
    message: `The ${layer === "positioning" ? "positioning" : "offer or price"} changed after this asset was written. Check the asset against it and record it again.`,
  })));
