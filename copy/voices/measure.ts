import { sentencesOf, wordsOf } from "../gates/words.ts";

const FUNCTION_WORDS = ["the", "a", "of", "and", "to", "in", "that", "it", "is", "but", "so", "not", "for", "with", "this", "if", "just", "or", "because", "when"] as const;
const PERSONS = {
  i: ["i", "me", "my", "mine", "myself"], we: ["we", "us", "our", "ours", "ourselves"], you: ["you", "your", "yours", "yourself"],
  they: ["he", "she", "they", "him", "her", "them", "his", "hers", "their", "theirs"],
} as const;
const MARKS = { comma: /,/gu, question: /\?/gu, exclamation: /!/gu, semicolon: /;/gu, colon: /:(?!\d|\/\/)/gu, dash: /\s-{1,2}\s|\u2014|\s\u2013\s/gu, bracket: /\(/gu } as const;
/** Nouns that name an idea, by their endings. A rough sign and not a dictionary. */
const ABSTRACT = /^\p{L}{3,}(?:tion|sion|ment|ness|ity|ance|ence|ism|ship|hood|acy)s?$/u;

export type Measures = {
  words: number;
  sentence: { mean: number; variance: number };
  /** The rest is counted per 100 words. */
  functionWords: Record<string, number>;
  contractions: number;
  punctuation: Record<keyof typeof MARKS, number>;
  person: Record<keyof typeof PERSONS, number>;
  /** The first words that open the most sentences, with their share. */
  openers: [word: string, share: number][];
  /** Other words for each abstract noun. Higher is more concrete. */
  concrete: number;
  /** 0 to 100, from long words against pronouns and contractions. A rough scale for comparing profiles. */
  formality: number;
};

/** Some transcripts of speech have no marks at all. Their words count, and their sentences do not. */
const isMarked = (text: string): boolean => wordsOf(text).length < 60 * Math.max(1, text.match(/[.!?](?=\s|["')\]]|$)/gu)?.length ?? 0);

const round = (value: number, digits = 1): number => Number(value.toFixed(digits));

export function measure(texts: readonly string[]): Measures {
  const words = texts.flatMap(wordsOf);
  const marked = texts.filter(isMarked);
  const sentences = marked.flatMap(sentencesOf).map(wordsOf).filter((sentence) => sentence.length);
  const per100 = (count: number, of = words.length): number => round((100 * count) / Math.max(1, of));
  const [prose, proseWords] = [marked.join("\n\n"), marked.reduce((sum, text) => sum + wordsOf(text).length, 0)];
  const count = (is: (word: string) => boolean): number => words.filter(is).length;

  const mean = sentences.reduce((sum, sentence) => sum + sentence.length, 0) / Math.max(1, sentences.length);
  const variance = sentences.reduce((sum, sentence) => sum + (sentence.length - mean) ** 2, 0) / Math.max(1, sentences.length);
  const firsts = Map.groupBy(sentences, ([first]) => first!);
  const contractions = count((word) => /'(?:s|t|re|ve|ll|d|m)$/u.test(word) && !/^(?!it|that|there|here|what|who|he|she|let|how|where)\p{L}+'s$/u.test(word));
  const person = Object.fromEntries(Object.entries(PERSONS).map(([name, list]) => [name, per100(count((word) => (list as readonly string[]).includes(word.split("'")[0]!)))])) as Measures["person"];
  const long = per100(count((word) => word.length >= 7));
  const pronouns = Object.values(person).reduce((sum, value) => sum + value, 0);
  return {
    words: words.length,
    sentence: { mean: round(mean), variance: round(variance) },
    functionWords: Object.fromEntries(FUNCTION_WORDS.map((name) => [name, per100(count((word) => word === name))])),
    contractions: per100(contractions),
    punctuation: Object.fromEntries(Object.entries(MARKS).map(([name, mark]) => [name, per100(prose.match(mark)?.length ?? 0, proseWords)])) as Measures["punctuation"],
    person,
    openers: [...firsts].map(([word, list]): [string, number] => [word, round(list.length / sentences.length, 2)]).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 5),
    concrete: round(words.length / Math.max(1, count((word) => ABSTRACT.test(word)))),
    formality: Math.round(Math.min(100, Math.max(0, 50 + long - pronouns - 2 * per100(contractions)))),
  };
}
