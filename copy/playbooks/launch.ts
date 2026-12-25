import { parseAsset, publishable } from "../../src/asset-text.ts";
import { normalize } from "../../src/text.ts";
import type { Claim, Day, Package } from "../../src/types.ts";
import { restsOn } from "../gates/rests.ts";
import type { Fact, Request } from "../kernel/job.ts";

/** What a buyer may read. The cost to serve and the reach of a channel are for the owner. */
const SOLD = { positioning: ["against", "category", "value", "proof"], monetization: ["offer", "price", "alternativePrices", "guarantee"] } as const;
/** A launch cites a claim for every number, and an example has none. */
const NOTE = "Every number has to stand in a fact. Use no worked example.";

const factOf = (claim: Claim): Fact => ({
  id: claim.id, source: `claim ${claim.id}`,
  text: claim.testimonial && claim.class === "measured" ? `${claim.testimonial.person} said: "${claim.source.quote}"` : claim.text,
});

/** The supported claims behind the offer, the words of customers, the owner's decisions and the claims that are named, as the facts of a request. */
export function factsOf({ claims, terms, layers }: Package, today: Day, more: readonly string[] = []): Pick<Request, "facts" | "note"> {
  const isUsable = (claim: Claim): boolean => claim.class !== "hypothesized" && claim.expires >= today;
  for (const id of more) {
    const claim = claims.get(id);
    if (!claim) throw new Error(`There is no claim "${id}".`);
    if (!isUsable(claim)) throw new Error(`The claim "${id}" is ${claim.class === "hypothesized" ? "a guess" : `out of date since ${claim.expires}`}, so no text may state it.`);
  }
  const sold = new Set((["positioning", "monetization"] as const).flatMap((layer) => SOLD[layer].flatMap((name) => {
    const field = layers[layer]?.fields[name];
    return field && field !== "unknown" ? field.claims : [];
  })));
  const wanted = [...claims.values()].filter((claim) => isUsable(claim) && (claim.testimonial || sold.has(claim.id) || more.includes(claim.id)));
  return { facts: [...wanted.map(factOf), ...[...terms.values()].map(({ id, text }) => ({ id: `term-${id}`, text, source: `term ${id}` }))], note: NOTE };
}

const markOf = ({ source }: Fact): string[] => {
  const [, kind, id] = /^(claim|term) ([a-z0-9][a-z0-9-]*)$/u.exec(source) ?? [];
  return kind ? [`{${kind}:${id}}`] : [];
};

/** The line in pieces of one sentence each, with every mark of Markdown where it was. */
function pieces(line: string): string[] {
  const count = (text: string): number => parseAsset(text).sentences.length;
  const found: string[] = [];
  let from = 0;
  for (const { index, 0: stop } of line.matchAll(/[.!?]+["')\]*_]*(?=\s)/gu)) {
    const at = index + stop.length;
    if (count(line.slice(from, at)) === 1 && count(line.slice(from)) === 1 + count(line.slice(at))) {
      found.push(line.slice(from, at));
      from = at;
    }
  }
  return [...found, line.slice(from)];
}

/** The text with its evidence after each sentence, as a launch wants it. Not one word changes. `loose` are the sentences that rest on nothing. */
export function marked(text: string, request: Pick<Request, "facts" | "product">): { text: string; loose: string[] } {
  const loose: string[] = [];
  const done = text.split("\n").map((line) => pieces(line).map((piece) => {
    const [sentence] = parseAsset(piece).sentences;
    if (!sentence) return piece;
    const marks = [...new Set(restsOn(sentence.text, request).flatMap(markOf))];
    if (!marks.length) loose.push(sentence.text);
    return marks.length ? `${piece.trimEnd()} ${marks.join(" ")}` : piece;
  }).join("")).join("\n");
  if (normalize(publishable(done)) !== normalize(text)) throw new Error("The marks would change the text. Set them by hand.");
  return { text: done, loose };
}
