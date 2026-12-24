import { decodeEntities, normalize } from "./text.ts";

/** The markers in a sentence name the claims that show it and the decisions of the owner that settle it. */
export type Sentence = { text: string; claims: string[]; terms: string[]; line: number };

/** Any number of markers, for use inside a larger pattern. */
const MARKERS = String.raw`(?:\s*\{(?:claim|term):[^{}]*\})*`;
const markerIds = (kind: "claim" | "term", text: string): string[] =>
  [...new Set([...text.matchAll(new RegExp(String.raw`\{${kind}:([^{}\n]*)\}`, "gu"))].map((m) => m[1]!.trim()))];
/** `{fill:the signup link}` stands where only the owner has the words. */
const BLANK = /\{fill:\s*([^{}\n]*\p{L}[^{}\n]*?)\s*\}/gu;

/** The asset as a reader gets it: the same text without the markers, and with each blank in square brackets, or as `blank` says. */
export function publishable(text: string, blank = "[$1]"): string {
  return text.replace(BLANK, blank).replace(/(?<![ \t])([ \t]*)(?:\{(?:claim|term):[^{}\n]*\}([ \t]*))+/gu, (match, before: string, after: string, at: number, whole: string) => {
    const next = whole[at + match.length] ?? "\n";
    if ((whole[at - 1] ?? "\n") === "\n") return before;
    if (/[\r\n]/u.test(next)) return after;
    return after || (before && !/[.,;:!?)\]"'\u2019\u201D]/u.test(next)) ? " " : "";
  });
}

// --- Quotations and who they are credited to -------------------------------

export type Span = { start: number; end: number; closed: boolean };

/** Where quoted text starts and ends, quotation marks included. Expects normalized text. */
export function quoteSpans(text: string): Span[] {
  const spans: Span[] = [];
  let start = -1;
  for (const { index } of text.matchAll(/"/gu)) {
    if (start >= 0) {
      spans.push({ start, end: index + 1, closed: true });
      start = -1;
    } else if (!/\d/u.test(text[index - 1] ?? "")) start = index; // After a digit it is an inch mark.
  }
  if (start >= 0) spans.push({ start, end: text.length, closed: false });
  for (const { index, 0: quote } of text.matchAll(/(?<![\p{L}\p{N}])'(?=[^\s\d])[^"]*?\S'(?![\p{L}\p{N}])/gu)) {
    const end = index + quote.length;
    if (spans.every((span) => end <= span.start || index >= span.end)) spans.push({ start: index, end, closed: true });
  }
  return spans;
}

const WORD = String.raw`\p{Lu}(?:\.|[\p{L}\p{M}'-]*)`;
/** One to four capitalized words, such as `Ana Ruiz`, `A. Ruiz` or `Jan van Dijk`. */
export const NAME = String.raw`${WORD}(?:\s+(?:(?:de|da|di|del|der|den|van|von|la|le|bin|al|el)\s+)*${WORD}){0,3}`;
export const SAYS = String.raw`(?:says?|said|told|tells|writes|wrote|explains|explained|recalls|recalled|reports|reported|put\s+it|puts\s+it)`;
const CREDIT_AFTER = new RegExp(
  String.raw`^\s*(?:,|\(|-{1,2}|by|from|${SAYS}|according\s+to|\s)*\s*(${NAME})(?=\s*(?:$|[.,;:()-]|\{(?:claim|term):)|\s+${SAYS}\b)`, "u");

/** The person named right after a quotation, such as `- Ana Ruiz` or `, says Ana Ruiz`. */
export const creditAfter = (rest: string): string | null => CREDIT_AFTER.exec(rest)?.[1] ?? null;

// --- Lines ------------------------------------------------------------------

type Line = { text: string; starts: { at: number; line: number }[] };

const BLOCK_TAG = /<\/?(?:br|hr|p|div|li|ul|ol|tr|td|th|table|h[1-6]|section|article|header|footer|button|blockquote)\b[^>]*>/giu;
const LINK = /\[([^\]]*)\]\(\s*(?:<[^>]*>|(?:[^()\s]|\([^()\s]*\))*)(?:\s+["']([^"']*)["'])?\s*\)/gu;
const IMAGE = new RegExp(`!${LINK.source}`, "gu");
const ADDRESS = /<https?:\/\/[^\s<>"'{}]*>|\bhttps?:\/\/[^\s<>"'{}]*[^\s<>"'{}.,;:!?)\]]/giu;
const linkText = (_: string, label: string, title?: string): string => (title ? `${label} (${title})` : label);

/** One line of Markdown or HTML without its marks. The words of a picture or a tooltip stay in, and so do markers. */
function visible(line: string): string {
  return normalize(
    line
      .replace(/&(?:quot|[lr]dquo);|[\u201E\u00AB\u00BB]/giu, '"')
      .replace(/&(?:apos|[lr]squo);/giu, "'")
      .replace(IMAGE, linkText)
      .replace(LINK, linkText)
      .replace(/\[([^\]]+)\]\[[^\]]*\]/gu, "$1")
      .replace(/^\s*\[[^\]]+\]:\s*\S+/u, "")
      .replace(/<\/?[a-z][^>]*>/giu, (tag) => [...tag.matchAll(/\b(?:alt|title|aria-label)=(["'])(.*?)\1/giu)].map((m) => m[2]).join(" "))
      .replace(/\\(?=[^\p{L}\p{N}\s])|[*`|]|~~/gu, (mark) => (mark === "|" ? " " : ""))
      .replace(/(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, ""),
  );
}

/** A block quote has no quotation marks, but a reader takes it as somebody's words. */
function asQuotation(text: string): string {
  if (text.startsWith('"')) return text;
  const [, words, credit] = /^(.+)\s-{1,2}\s?(\p{Lu}[^.!?"]{0,80})$/u.exec(text) ?? [null, text, null];
  return `"${words!.replaceAll('"', "'")}"${credit ? ` - ${credit}` : ""}`;
}

/** A line that is only a full name, with or without a role: `Ana Ruiz, shop owner`. */
const NAME_LINE = new RegExp(String.raw`^(?=\S+\s+\p{Lu})${NAME}\s*(?:$|,|\{(?:claim|term):)`, "u");

const ENDS_IN_QUOTE = new RegExp(`"${MARKERS}$`, "u");
const ENDS_SENTENCE = /(?:[.!?]["')\]]*|\})$/u;

/** Takes the Markdown marks off the start of a line. `counted` remembers the last number of each list. */
function withoutMarks(raw: string, counted: Map<string, number>): { rest: string; marks: string; quote: boolean } {
  let rest = raw;
  let marks = "";
  for (let m; (m = /^\s*(?:(>)[>\s]*|#{1,6}\s+|[-*+]\s+(?:\[[ x]\]\s+)?|(\d{1,9})[.)]\s+)/iu.exec(rest)); ) {
    if (m[2]) {
      // `2.` counts a list only after `1.`. Otherwise the number is part of the text.
      const n = Number(m[2]);
      if (n > 1 && n !== (counted.get(marks) ?? 0) + 1) break;
      counted.set(marks, n);
    }
    marks += m[0].replace(/\d+/u, "1");
    rest = rest.slice(m[0].length);
    if (m[1]) return { rest, marks, quote: true };
  }
  return { rest, marks, quote: false };
}

/** Splits an asset into the lines a reader sees, with wrapped lines joined again and a credit joined to its quotation. */
function lines(source: string): Line[] {
  const out: (Line & { quote: boolean })[] = [];
  const counted = new Map<string, number>();
  let open = false;

  const add = (raw: string, line: number): void => {
    const { rest, marks, quote } = withoutMarks(raw, counted);
    const text = visible(rest);
    if (!/[\p{L}\p{N}]/u.test(text)) {
      open = false;
      return;
    }
    const previous = out.at(-1);
    const plain = !marks && !raw.trimStart().startsWith("|");
    const wrapped = previous && open && previous.quote === quote &&
      (quote || (plain && /^\p{Ll}/u.test(text) && !ENDS_SENTENCE.test(previous.text)));
    const credits = previous && !quote && (previous.quote || ENDS_IN_QUOTE.test(previous.text)) &&
      ((plain && /^\s*(?:\u2014|\u2013|--)/u.test(rest)) || (marks.trim() === "-" && creditAfter(text) !== null) || (plain && open && NAME_LINE.test(text)));
    if (wrapped || credits) {
      previous.starts.push({ at: previous.text.length + 1, line });
      previous.text += credits && !text.startsWith("-") ? ` - ${text}` : ` ${text}`;
    } else out.push({ text, quote, starts: [{ at: 0, line }] });
    open = !marks.includes("#");
  };

  for (const [i, raw] of source.split(/\r?\n/u).entries()) for (const part of raw.split(BLOCK_TAG)) add(part, i + 1);
  return out.map(({ text, starts, quote }) => ({ text: quote ? asQuotation(text) : text, starts }));
}

const ATTRIBUTES = String.raw`(?:\s+[^\s=>"']+(?:=(?:"[^"]*"|'[^']*'|[^\s>"']*))?)*?`;
/** A browser shows nothing in the place of a comment, not even a space. */
const COMMENT = /<!--[\s\S]*?(?:-->|$)/gu;
/** Code, hidden elements, and the lines that give the address of a Markdown link. An open one hides the rest. */
const HIDDEN = new RegExp([
  String.raw`<(script|style|template|title|noscript)\b[\s\S]*?(?:</\1\s*>|$(?![\s\S]))`,
  String.raw`<([a-z][a-z0-9]*)${ATTRIBUTES}\s+(?:hidden(?=[\s=>/])|style=(["'])(?:(?!\3).)*?(?:display\s*:\s*none|visibility\s*:\s*hidden|(?:opacity|font-size)\s*:\s*0(?:\.0+)?(?![.\d])))[^>]*>[\s\S]*?(?:</\2\s*>|$(?![\s\S]))`,
  String.raw`^[ \t]{0,3}\[[^\]\n]+\]:.*$`,
].join("|"), "gimu");

/** The words that every reader sees, line by line: no comments, pictures, tooltips or tags. Wrapped lines are joined again. */
export function asRead(text: string): string {
  const onThePage = text.replace(COMMENT, "").replace(HIDDEN, " ").replace(IMAGE, " ").replace(LINK, "$1").replace(/<(\/?[a-z][a-z0-9]*)\b[^>]*>/giu, "<$1>");
  return lines(onThePage).map((line) => normalize(decodeEntities(line.text))).join("\n");
}

// --- Sentences --------------------------------------------------------------

/** A period after the first pattern does not end a sentence when the second pattern follows. */
const NOT_AN_END: readonly [before: RegExp, after: RegExp][] = [
  [/(?:^|[\s("'])(?:mr|mrs|ms|dr|prof|st|vs|approx|e\.g|i\.e)$/iu, /^/u],
  [/(?:^|[\s("'])[A-HJ-Z]$/u, /^/u],
  // "At 7 p.m. ET" goes on. A sentence that does end there is rare.
  [/(?:^|[\s("'\d])[ap]\.m$/iu, /^/u],
  [/(?:^|[\s("'])no$/iu, /^\s*\d/u],
  [/(?:^|[\s("'])(?:etc|inc|ltd|co|jr|sr|u\.s|u\.k)$/iu, /^\s*[\p{Ll}\d]/u],
];

const STOP = new RegExp(String.raw`([.!?]+)(${MARKERS}["')\]]*)${MARKERS}`, "gu");

/**
 * The positions where a new sentence starts. In doubt it cuts: a sentence that is too short asks for one more marker,
 * but one that is too long lets a marker cover words it was not written for.
 */
function cuts(text: string): number[] {
  const quotes = quoteSpans(text).filter((span) => span.closed);
  return [...text.matchAll(STOP)].flatMap((m) => {
    const [whole, stop, closers] = m as unknown as [string, string, string];
    const before = text.slice(0, m.index);
    const after = text.slice(m.index + whole.length);
    const afterClosers = m.index + stop.length + closers.length;
    const insideQuote = quotes.some((q) => q.start < m.index && afterClosers < q.end);
    const creditFollows = /["']/u.test(closers) && (/^\s*[\p{Ll},(-]/u.test(after) || creditAfter(after) !== null);
    const ends = whole.includes("{") ||
      (/^\s/u.test(after) && !(stop === "." && NOT_AN_END.some(([left, right]) => left.test(before) && right.test(after))));
    return ends && !insideQuote && !creditFollows ? [m.index + whole.length] : [];
  });
}

/** The sentences a reader sees with their markers, everything marked anywhere in the asset, and what each blank needs. */
export function parseAsset(text: string): { sentences: Sentence[]; claims: string[]; terms: string[]; blanks: string[] } {
  // The digits in an address are not a claim, and neither are the words of a blank.
  const sentences = lines(text.replace(ADDRESS, "(link)").replace(BLANK, "(blank)")).flatMap(({ text: whole, starts }) => {
    const edges = [0, ...cuts(whole), whole.length];
    return edges.slice(1).flatMap((end, i) => {
      const piece = whole.slice(edges[i], end);
      const plain = normalize(publishable(piece));
      const at = edges[i]! + piece.search(/\S/u);
      return /[\p{L}\p{N}]/u.test(plain) ? [{ text: plain, claims: markerIds("claim", piece), terms: markerIds("term", piece), line: starts.findLast((s) => s.at <= at)!.line }] : [];
    });
  });
  const whole = normalize(text);
  return { sentences, claims: markerIds("claim", whole), terms: markerIds("term", whole), blanks: [...new Set([...whole.matchAll(BLANK)].map((m) => m[1]!))] };
}
