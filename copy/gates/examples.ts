import { figures, isMoney, type Figure } from "../../src/figures.ts";
import { countedWords, holdsPhrase, sentencesOf, wordsOf } from "./words.ts";

/**
 * Figures that no fact states and that may stand all the same. "20 employees pay $149 a month" follows from the prices of the facts, so code
 * settles it. "Say the pool is $600 for 120 hours. That is $5 an hour" is made up to show how something works. Code sees that it has the form
 * of an example and that its results come out. Only a reader can see that it promises nothing, so a judge has to agree.
 */
type Amount = { value: number; unit: string; kind: "money" | "share" | "times" | "count" };
const amountOf = (figure: Figure): Amount => {
  const { value, unit } = figure.readings[0]!;
  return { value, unit, kind: isMoney(figure) ? "money" : unit === "%" ? "share" : unit === "x" ? "times" : "count" };
};

/**
 * The whole sentence, or what stands before the comma of a condition. "When you use Tablepay" and "if you save $400" speak about what
 * the product does, and "take it from 4,500 owners" speaks about its customers, so they are no examples.
 */
const DOES = "join|trust|use|choose|switch|sign|buy|get|start|try|move|save|cut|earn|make|gain|win|stop|skip|avoid|lose";
const GIVEN = [
  /^(?:say(?! (?:goodbye|good-bye|bye|farewell|hello|hi|yes|no|so)\b)|suppose|for example|for instance|example:|take (?=(?:an?|the|one|your|\p{Sc}?\d[\d.,]*)\b))\b.*/isu,
  new RegExp(String.raw`\b(?:if|when) (?:you|your|a|an|the|one|someone)\b(?! (?:${DOES})\b)[^,.;]*`, "giu"),
];
/** "Imagine a crew of 12" is an example, and "imagine saving $400" is a promise. */
const IMAGINED = /^(?:imagine|picture)\b.*/isu;
/** A gain is what an advert promises. "Take 50% off and save $500" is no example, although it starts like one. */
const PROMISE = /\b(?:sav(?:e|es|ed|ing|ings)|cuts?|cutting|off|faster|fewer|gains?|wins?|customers)\b/iu;
/** "With 20 people", "for a staff of ten". Such a count says how big a business is, and the price of the facts does the rest. "We have 50,000 restaurants" is a claim. */
const SIZE = /\b(?:with|for|at|if|(?:staff|crew|team|group|shop|party) of)\b.*/isu;
const OURS = /\b(?:we|our(?! example)|us|already)\b/iu;
/** "For example, we serve 4,500 diners" gives an example of what is true. "Say we serve 40 tables" makes one up. */
const FOR_EXAMPLE = /^(?:for (?:example|instance)|example:)/iu;
/** "Here is an example" covers the amounts and counts up to the end of its paragraph. A share or a multiple still has to follow. */
const ANNOUNCED = /\b(?:an|one|for|another) example\b/iu;
/** What says outright that numbers are made up also covers the lists and tables right after it, and in a text with headings the rest of its section. */
const TOLD = /\b(?:an?|one|another|the)(?: (?!(?:real|actual|true|live|recent|best|customer|client|case)\b)[\p{L}-]+)? examples?\b|\bmade[- ]up\b|\binvented\b/iu;
/** Whether a sentence speaks of the product or of the people who make it. */
export const isOfUs = (sentence: string, product: string): boolean => holdsPhrase(sentence, product) || OURS.test(sentence);
const ITSELF = "(?:it|the (?:app|tool|software|program|service|product|price|plan))";
/** "It costs $9", "It's $9", "Costs $9" and "The app files in 50 states" speak of the product, although they do not name it. */
export const ITS = new RegExp(String.raw`^(?:${ITSELF}['\u2019]s (?:only |just )?(?=\p{Sc})|(?:${ITSELF} (?:is|has|does)|(?:${ITSELF} )?(?:costs|takes|runs|covers|files|works|starts|handles|serves|supports|charges))\b)`, "iu");
/** "Tablepay has 20 employees" and "we employ 20 people" say how big we are. "If you have 20" does not. */
const OWN_SIZE = /\b(?:has|have|had|employs?|employed|hired?)\b[^,.;]*/giu;
const HEADING = /^(#{1,6}) /u;
const LISTED = /^\s*(?:[-*]\s|\||\d+[.)]\s)/u;
/** "Say two people share $600." and "Say the day looks like this:" lead into a list. "Take the stress out of payroll." does not. */
const leadsIn = (sentence: string): boolean => GIVEN[0]!.test(sentence) && !PROMISE.test(sentence) && (figures(sentence).length > 0 || /^(?:say|suppose)\b.*:$/isu.test(sentence));

/** The sentences of a text, with whether each one belongs to an announced example. */
function readExamples(text: string): { sentence: string; isExample: boolean }[] {
  let level = 0;
  /** The level of the heading under which the example was announced, so that a smaller heading does not end it. */
  let section: number | null = null;
  let isBefore = false;
  return text.replace(/^#{1,6} .*$/gmu, "\n$&\n").split(/\n\s*\n/u).flatMap((block) => {
    const heading = HEADING.exec(block.trimStart())?.[1]!.length;
    if (heading !== undefined) {
      level = heading;
      if (section !== null && level <= section) section = null;
      if (TOLD.test(block)) section ??= level;
    }
    const own = sentencesOf(block);
    const isCovered = section !== null || (isBefore && LISTED.test(block));
    const from = own.findIndex((sentence) => ANNOUNCED.test(sentence) || TOLD.test(sentence));
    if (from >= 0 && level && own.some((sentence) => TOLD.test(sentence))) section ??= level;
    isBefore = isCovered || own.some((sentence, i) => (from >= 0 && i >= from) || leadsIn(sentence));
    return own.map((sentence, i) => ({ sentence, isExample: isCovered || (from >= 0 && i >= from) }));
  });
}

/** An hour has 60 minutes, whoever writes it: "divide the minutes by 60", "an hour has sixty minutes". */
const MINUTES = /(?:\bdivid\p{L}+ (?:[\p{L}'-]+ ){0,5}by|\bhour (?:has|is)(?: \p{L}+)?|[\u00f7/]) ?(?:60|sixty)\b/giu;
/** Whether each 60 of the sentence is the one of the clock. "Divide by 60 to see how it serves 60 diners" has another one. */
const isClock = (sentence: string): boolean => /\bminutes?\b/iu.test(sentence) && sentence.search(MINUTES) >= 0 && !/\b(?:60|sixty)\b/iu.test(sentence.replace(MINUTES, ""));
/** The figures of "7 hours and 30 minutes are 7.5 hours, not 7.3", with the wrong one. */
function converted(all: readonly Said[]): Said[] {
  const hours = all.filter(({ amount: { unit, kind } }) => kind === "count" && (unit === "hour" || !unit));
  return all.filter(({ amount: { unit } }) => unit === "minute").flatMap((part) => hours.flatMap((whole) => {
    const is = (each: Said, size: number): boolean => each !== whole && near(each.amount.value, whole.amount.value + part.amount.value / size);
    return hours.some((each) => is(each, 60)) ? [part, whole, ...hours.filter((each) => is(each, 60) || is(each, 100))] : [];
  }));
}
/** A person or a business that stands for any other. Its numbers are an example only when a result follows from them. */
const ANYONE = /\b(?:someone|somebody|anyone|an?(?: \p{L}+){1,2}) (?:who|with|of)\b.*/isu;
const PARTS = new Map([["half", 2], ["third", 3], ["quarter", 4], ["fifth", 5], ["tenth", 10]]);

/** "The other 2 offices", after 38 of 40. In "other tools, in 10 seconds" the 10 is no rest. */
const isRestOf = (sentence: string, shown: string): boolean => (/\b(?:other|remaining|rest)\b[ ,:]*(?:(?:is|are|were|of|the) )*(\d[\d.,]*\d|\d)/iu.exec(sentence)?.[1] ?? null) === shown;

const near = (a: number, b: number): boolean => Math.abs(a - b) <= 0.005 * Math.max(1, Math.abs(b));
const isLike = (a: Amount, b: Amount): boolean => a.kind === b.kind && (a.unit === b.unit || !a.unit || !b.unit);

type Said = { shown: string; figure: Figure; amount: Amount };
const isCount = ({ amount }: Said): boolean => amount.kind === "count";
/** Whom a business counts when it says how big it is. */
export const HEADS = ["employee", "people", "person", "staff", "crew", "team", "worker", "server", "member", "user", "seat", "head", "hire", "colleague"];

/** The count that a price follows from: a price of the facts and another one for each person, or one price for each. A price for a month gives none for a year. */
function sizeBehind({ figure, amount: result }: Said, counts: readonly Said[], sized: readonly Said[], prices: readonly Figure[]): Said | undefined {
  const fits = (value: number, from: readonly Figure[]): boolean => near(value, result.value) && from.every(({ due, readings }) => readings[0]!.unit === result.unit && (!due || !figure.due || due === figure.due));
  const price = (each: Figure): number => amountOf(each).value;
  // To the cent, because a base price of $5 disappears beside 50,000 times $49.
  const isSum = (base: Figure, each: Figure, count: number): boolean => Math.abs(price(base) + price(each) * count - result.value) < 0.01 && fits(result.value, [base, each]);
  return counts.find(({ amount: { value } }) => prices.some((base) => prices.some((each) => price(base) !== price(each) && isSum(base, each, value))))
    ?? sized.find(({ amount: { value } }) => prices.some((each) => fits(price(each) * value, [each]) || (value && fits(price(each) / value, [each]))));
}

/**
 * The amounts that a result follows from, or null when it follows from none. `free` holds the counts that go with an amount of the example
 * itself: "The six-hour shift earns $90."
 */
function follows({ amount: result }: Said, grounded: readonly Said[], free: readonly Said[]): Said[] | null {
  const fits = (value: number): boolean => near(value, result.value);
  if (result.kind === "money") {
    for (const own of grounded) if (own.amount.kind === "money" && own.amount.unit === result.unit) for (const count of [...grounded.filter(isCount), ...free]) {
      const [each, value] = [own.amount.value, count.amount.value];
      if (fits(each * value) || (value && fits(each / value))) return [own, count];
    }
    return null;
  }
  const size = result.kind === "share" ? 100 : 1;
  for (const a of grounded) for (const b of grounded) if (a !== b && b.amount.value && isLike(a.amount, b.amount) && result.kind !== "count" && fits((size * a.amount.value) / b.amount.value)) return [a, b];
  return null;
}

const AROUND = 2;
/** `proven` holds the figures that the facts give by arithmetic, and `made` those that are part of a made-up example, as they stand in the text. */
export type Unstated = { proven: ReadonlySet<string>; made: ReadonlySet<string> };
/**
 * Sorts the figures that no fact states. `known` holds the counts and prices of the facts, and `isShown` says whether they show a figure. An
 * amount follows only from others that stand on something: a fact, a sign, or an earlier result. "90 of 100 switched, which is 90%" adds up
 * and proves nothing. `pricedFor` holds what the prices of the facts are for, such as "employee". What a sentence says of the product or of us
 * is never made up, wherever it stands, so only the facts and their prices count there. Everything else that follows is for the judge.
 */
export function unstated(text: string, known: readonly Figure[], isShown: (figure: Figure) => boolean, pricedFor: readonly string[], product: string): Unstated {
  const prices = known.filter(isMoney);
  const counted = known.filter(({ readings }) => readings.length).map(amountOf).filter(({ kind }) => kind === "count");

  const heads = new Set([...HEADS, ...pricedFor].map((word) => word.replace(/s$/u, "")));
  /** "20 employees", "if you have 12" and the 12 of "12 times $5" say how big a business is. "50 states" and "10 minutes" do not. */
  const isSize = (sentence: string, said: Said): boolean => isCount(said) && !said.amount.unit
    && countedWords(sentence.replace(/(?<=\d) ?(?:times|[x×*])(?= ?\p{Sc})/giu, ""), said.shown).every((words) => !words.length || words.some((word) => heads.has(word.replace(/s$/u, ""))));

  /** What stands on something, sentence by sentence. What is `sure` stands on facts alone. */
  const ground: Said[][] = [];
  const read: Said[] = [];
  const sure = new Set<Said>();
  let sizesBefore: Said[] = [];
  let wasClaim = false;
  /** The figures of an example that was announced. A later sentence may come back to them. */
  const told: Said[] = [];
  for (const { sentence, isExample: isAnnounced } of readExamples(text)) {
    const all = figures(sentence).filter(({ kind }) => kind !== "date").map((figure): Said => ({ figure, shown: figure.shown, amount: amountOf(figure) }));
    const shownIn = (part = ""): Set<string> => new Set(figures(part).map(({ shown }) => shown));
    const signs = GIVEN.flatMap((sign) => (sign.global ? sentence.match(sign) ?? [] : sign.exec(sentence)?.slice(0, 1) ?? []))
      .filter((part) => !PROMISE.test(part) && !holdsPhrase(part, product) && !(FOR_EXAMPLE.test(part) && OURS.test(part)));
    // "If you run a diner, we charge $19" says it of us, and "say we serve 40 tables" makes it up.
    const isClaim: boolean = holdsPhrase(sentence, product) || isOfUs(signs.reduce((rest, part) => rest.replace(part, " "), sentence), product) || (wasClaim && !signs.length && ITS.test(sentence));
    wasClaim = isClaim;
    const signed = new Set(signs.flatMap((part) => [...shownIn(part)]));
    const [imagined, anyone, sizes] = [IMAGINED, ANYONE, SIZE].map((sign) => shownIn(sign.exec(sentence)?.[0])) as [Set<string>, Set<string>, Set<string>];
    const own = isClaim ? new Set((sentence.replace(/\b(?:if|when)\b[^,.;]*/giu, " ").match(OWN_SIZE) ?? []).flatMap((part) => [...shownIn(part)])) : new Set<string>();
    const before = ground.slice(-AROUND).flat();
    const isPromise = PROMISE.test(sentence);
    const isPlain = !isPromise && !isOfUs(sentence, product);
    const isExample = isAnnounced && !isClaim && !isPromise;
    const inHours = new Set(isClaim ? [] : converted(all));
    const isGiven = (said: Said): boolean => signed.has(said.shown) || isExample || inHours.has(said) || (isCount(said) && !isClaim && imagined.has(said.shown));
    const ofClock = !isClaim && isClock(sentence);

    const here = new Set<Said>();
    for (const said of all) {
      // "Say you have 10 servers. With 10 servers you save time." The 10 is still the example's.
      const earlier = (isPromise && (!isCount(said) || said.amount.unit) ? [] : [...before, ...(isPlain ? told : [])])
        .filter((each) => each.shown === said.shown && (sure.has(each) ? !isCount(said) || (isSize(sentence, said) && !own.has(said.shown) && (!isClaim || sizes.has(said.shown))) : !isClaim));
      const isRest = !isClaim && isCount(said) && isRestOf(sentence, said.shown) && counted.some((a) => counted.some((b) => a.unit === b.unit && a.unit === said.amount.unit && a.value - b.value === said.amount.value));
      if (isShown(said.figure) || isRest || earlier.some((each) => sure.has(each))) sure.add(said);
      if (sure.has(said) || earlier.length || ((isCount(said) || said.amount.kind === "money") && isGiven(said))) here.add(said);
      // It stands for itself here, and no later sentence may rest on it.
      if (ofClock && said.amount.value === 60) sure.add(said);
    }
    const maybe = all.filter((said) => isCount(said) && anyone.has(said.shown));
    // "Someone who worked 6 of the 60 hours gets a tenth."
    const parts = wordsOf(sentence).flatMap((word) => PARTS.get(word.replace(/s$/u, "")) ?? []);
    if (!isClaim) for (const a of maybe) for (const b of maybe) if (parts.some((part) => near(a.amount.value * part, b.amount.value))) here.add(a).add(b);
    const counts = all.filter(isCount);
    const people = counts.filter((said) => isSize(sentence, said) && !own.has(said.shown));
    const sized = people.filter((said) => maybe.includes(said) || sizes.has(said.shown));
    for (const said of all) {
      if (here.has(said)) continue;
      // "We charge $104 for 11 people" is a sum. In "We have 50,000 people", nothing says that the number is the reader's.
      const size = isPromise || said.amount.kind !== "money" ? undefined : OURS.test(sentence) ? sizeBehind(said, sized, sized, prices) : sizeBehind(said, [...people, ...sizesBefore], sized, prices);
      // "For 12 people it is $49 plus 12 times $5, or $109." It is the same 12 twice.
      if (size) for (const each of [said, size, ...people.filter(({ shown }) => shown === size.shown)]) sure.add(each);
      const from = size ? [size] : isClaim ? null : follows(said, [...before, ...here], isPromise ? [] : counts);
      if (from) for (const each of [said, ...from]) here.add(each);
    }
    ground.push([...here]);
    if (isAnnounced) told.push(...here);
    sizesBefore = isPromise || OURS.test(sentence) ? [] : people;
    read.push(...all);
  }
  // The same figure can stand in an example and in a claim, and then it is a claim.
  const standing = new Set(ground.flat());
  const claimed = new Set(read.filter((said) => !standing.has(said) && !sure.has(said)).map(({ shown }) => shown));
  const unsure = new Set(read.filter((said) => !sure.has(said)).map(({ shown }) => shown));
  const shownWhere = (fits: (shown: string) => boolean): Set<string> => new Set(read.map(({ shown }) => shown).filter(fits));
  return { proven: shownWhere((shown) => !unsure.has(shown)), made: shownWhere((shown) => unsure.has(shown) && !claimed.has(shown)) };
}
