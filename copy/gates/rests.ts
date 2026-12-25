import { evidence, figures, unproven } from "../../src/figures.ts";
import type { Fact, Request } from "../kernel/job.ts";
import { sentencesOf, wordsOf } from "./words.ts";

const COMMON = new Set("a an and are as at be but by do does for from had has have he her his i if in is it its just me my no not of on or our she so than that the their them then there they this to up us was we were what when who will with you your".split(" "));
/** The words of the product's name stand everywhere, so they tell nothing. */
const telling = (text: string, product: string): Set<string> => {
  const name = new Set(wordsOf(product));
  return new Set(wordsOf(text).filter((word) => !COMMON.has(word) && !name.has(word)));
};

type Material = Pick<Request, "facts" | "product">;
/** The facts that a sentence leans on: they share a figure, or two telling words. */
export function restsOn(sentence: string, { facts, product }: Material): Fact[] {
  const [said, words] = [figures(sentence), telling(sentence, product)];
  return facts.filter(({ text }) => {
    const known = evidence(text);
    return said.some((figure) => known.length > 0 && !unproven([figure], known).length) || [...telling(text, product)].filter((word) => words.has(word)).length >= 2;
  });
}

/** The facts that a text states somewhere. */
export const statedIn = (text: string, { facts, product }: Material): Fact[] => facts.filter((fact) => sentencesOf(text).some((sentence) => restsOn(sentence, { facts: [fact], product }).length));
