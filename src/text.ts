const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "-", ndash: "-",
  lsquo: "'", rsquo: "'", ldquo: '"', rdquo: '"', hellip: "...", shy: "", zwj: "", zwnj: "", copy: "(c)", reg: "(r)", trade: "(tm)",
  euro: "€", pound: "£", cent: "¢",
  colon: ":", sol: "/", bsol: "\\", period: ".", commat: "@", num: "#", tab: " ", newline: " ",
};

export const decodeEntities = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/giu, (whole, name: string) => {
    if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? whole;
    const code = name[1]?.toLowerCase() === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

const isMarkup = (text: string): boolean => /<(?:!doctype|html|head|body|div|p|span)\b/iu.test(text.slice(0, 20_000));

const visibleText = (html: string): string =>
  html
    .replace(/<!--[\s\S]*?-->/gu, " ")
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/giu, " ")
    // Block boundaries separate words. Inline tags do not.
    .replace(/<\/?(?:p|div|br|li|ul|ol|tr|td|th|table|h[1-6]|section|article|header|footer|title|option|button)\b[^>]*>/giu, " ")
    .replace(/<[^>]*>/gu, "");

/** One form for both a saved page and a quote from it: plain quotes and dashes, single spaces. */
export const normalize = (text: string): string =>
  text
    .normalize("NFKC")
    .replace(/[\u2018\u2019\u201B\u2032]/gu, "'")
    .replace(/[\u201C\u201D\u2033]/gu, '"')
    .replace(/[\u2010-\u2015\u2212]/gu, "-")
    .replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();

/** The text a person would read in a saved source. */
export function readable(bytes: Uint8Array): string {
  const text = new TextDecoder("utf-8").decode(bytes);
  return normalize(isMarkup(text) ? decodeEntities(visibleText(text)) : text);
}

/** True when the quote appears in the source, starting and ending at word boundaries. */
export function contains(sourceText: string, quote: string): boolean {
  const haystack = sourceText.toLowerCase();
  const needle = normalize(quote).toLowerCase();
  if (!needle) return false;
  const word = /[\p{L}\p{N}]/u;
  for (let i = haystack.indexOf(needle); i !== -1; i = haystack.indexOf(needle, i + 1)) {
    const before = haystack[i - 1] ?? " ";
    const after = haystack[i + needle.length] ?? " ";
    const cutsStart = word.test(needle[0]!) && word.test(before);
    const cutsEnd = word.test(needle.at(-1)!) && word.test(after);
    // "4.5" must not match inside "14.5" or "4.55".
    const cutsNumber = (/\d/u.test(needle[0]!) && /[\d][.,]$/u.test(haystack.slice(Math.max(0, i - 2), i))) ||
      (/\d/u.test(needle.at(-1)!) && /^[.,]\d/u.test(haystack.slice(i + needle.length)));
    if (!cutsStart && !cutsEnd && !cutsNumber) return true;
  }
  return false;
}

/** Numbers in a text in one form: `$1,250.00` and `1250` both give `1250`. */
export function numbers(text: string): string[] {
  const found = normalize(text).match(/\d+(?:,\d{3})*(?:\.\d+)?/gu) ?? [];
  return [...new Set(found.map((n) => String(Number(n.replaceAll(",", "")))))];
}

/** The parts of a text around each place where `words` stand. Neighbouring parts are joined. */
export function passages(text: string, words: string, around = 250): string[] {
  const haystack = text.toLowerCase();
  const needle = normalize(words).toLowerCase();
  const spans: { start: number; end: number }[] = [];
  for (let i = needle ? haystack.indexOf(needle) : -1; i !== -1; i = haystack.indexOf(needle, i + needle.length)) {
    const [start, end] = [Math.max(0, i - around), Math.min(text.length, i + needle.length + around)];
    const last = spans.at(-1);
    if (last && start <= last.end) last.end = end;
    else spans.push({ start, end });
  }
  return spans.map(({ start, end }) => text.slice(start, end));
}
