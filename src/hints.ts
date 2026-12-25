import { parseAsset } from "./asset-text.ts";
import { LAYER_IDS } from "./layers.ts";
import { withBasis } from "./store.ts";
import { contains } from "./text.ts";
import { UNKNOWN, type Claim, type Package } from "./types.ts";

/** Something a program sees in a strategy record without a model. */
export type Hint = { target: string; field: string; quote: string; problem: string };

const wordsOf = (claim: Claim): string => [claim.id, claim.text, claim.class === "measured" ? claim.source.quote : claim.class === "inferred" ? claim.reasoning : `${claim.test?.method ?? ""} ${claim.test?.kill ?? ""}`].join(" ");
/** The name of a product, person or place: a word with a capital inside, or capitalized words that do not start the sentence. */
const NAMES = /\b(?:\p{Lu}\p{Ll}+\p{Lu}\p{L}+|(?<=[^.!?:\s"']\s)\p{Lu}[\p{L}-]+(?:\s\p{Lu}[\p{L}-]+)*)/gu;

/** An answer that names something the package has a claim about, while none of the claims it cites names it. The wrong claim is cited, or one is missing. */
export function namesWithoutClaim(pkg: Package): Hint[] {
  const all = [...pkg.claims.values()].map(wordsOf).join("\n");
  return LAYER_IDS.flatMap((id) => Object.entries(pkg.layers[id]?.fields ?? {}).flatMap(([field, answer]): Hint[] => {
    if (answer === UNKNOWN) return [];
    const cited = withBasis(pkg.claims, answer.claims).map(wordsOf).join("\n");
    return parseAsset(answer.value).sentences.flatMap(({ text }) => {
      const names = [...new Set([...text.matchAll(NAMES)].map(([name]) => name))].filter((name) => name !== pkg.meta.title && contains(all, name) && !contains(cited, name));
      return names.length ? [{ target: `layer:${id}`, field, quote: text, problem: `This answer cites no claim that names ${names.join(" or ")}.` }] : [];
    });
  }));
}
