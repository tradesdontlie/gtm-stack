import type { Figure } from "./figures.ts";

// Sums that a program can work out again: arithmetic, and counts, totals and averages over a table of the owner.
// A model writes them down, and nothing but this file decides what they come to. No text is ever run as code.

export type Table = { head: string[]; rows: string[][] };
/** `bare` are the numbers that somebody has to show. `chosen` are the ones that only pick rows, as in `where cases >= 95`. */
export type Result = { value: number; bare: number[]; chosen: number[] };

/** Rows of a file with commas, semicolons or tabs. A quoted cell may hold any of them. */
export function readTable(text: string): Table {
  const mark = [",", ";", "\t"].reduce((a, b) => ((text.split("\n")[0]!.split(b).length > text.split("\n")[0]!.split(a).length) ? b : a));
  const rows: string[][] = [[""]];
  let quoted = false;
  for (const [i, sign] of [...text.replaceAll("\r\n", "\n").trim()].entries()) {
    const row = rows.at(-1)!;
    if (sign === '"') quoted = !quoted;
    else if (quoted || (sign !== mark && sign !== "\n")) row[row.length - 1] += sign;
    else if (sign === mark) row.push("");
    else if (i) rows.push([""]);
  }
  const [head = [], ...rest] = rows.map((row) => row.map((cell) => cell.trim()));
  return { head, rows: rest };
}

const plain = (name: string): string => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
export const amount = (cell: string): number => (/^\p{Sc}?\s?-?[\d.,]+\s*%?$/u.test(cell) ? Number(cell.replace(/[^\d.-]/gu, "")) : NaN);
const COMPARE: Record<string, (a: number, b: number) => boolean> = { "<": (a, b) => a < b, "<=": (a, b) => a <= b, ">": (a, b) => a > b, ">=": (a, b) => a >= b };
const OVER: Record<string, (values: number[]) => number> = {
  sum: (v) => v.reduce((a, b) => a + b, 0), avg: (v) => v.reduce((a, b) => a + b, 0) / v.length, min: (v) => Math.min(...v), max: (v) => Math.max(...v), count: (v) => v.length,
};

/**
 * `(4.61 - 3.37) / 4.61`, `avg(before in pilot.csv where home != H04)`, `count(pilot.csv where state = Ohio|Indiana and cases >= 95)`,
 * `distinct(home in pilot.csv)`, `days(2026-12-24, 2027-03-02)`. Throws when anything in it is not known.
 */
export function workOut(source: string, tableOf: (name: string) => Table | null): Result {
  const text = source.replace(/[×·]/gu, "*").replace(/÷/gu, "/").replace(/[−–]/gu, "-").replace(/(?<=\d),(?=\d{3}(?!\d))/gu, "").replace(/\p{Sc}/gu, "");
  const [bare, chosen]: [number[], number[]] = [[], []];
  let at = 0;
  const take = (pattern: string): string | undefined => {
    const found = new RegExp(String.raw`\s*(${pattern})`, "yiu");
    found.lastIndex = at;
    const [whole, words] = found.exec(text) ?? [];
    if (whole !== undefined) at += whole.length;
    return words;
  };
  const need = (pattern: string, what: string): string => take(pattern) ?? fail(`${what} is missing at "${text.slice(at, at + 20)}"`);
  const fail = (why: string): never => { throw new Error(`The sum "${source}" cannot be worked out: ${why}.`); };

  type Row = (row: string[]) => number;
  const table = (): { rows: string[][]; column: (name: string) => number } => {
    const name = need(String.raw`[\p{L}\d][\p{L}\d_.-]*`, "a file");
    const { head, rows } = tableOf(name) ?? fail(`${name} is not a table of the owner`);
    const column = (wanted: string): number => {
      const i = head.findIndex((title) => plain(title) === plain(wanted));
      return i >= 0 ? i : fail(`${name} has no column "${wanted}"`);
    };
    const tests: ((row: string[]) => boolean)[] = [];
    for (let word = take(String.raw`where\b`); word; word = take(String.raw`and\b`)) {
      const i = column(need(String.raw`[\p{L}][\p{L}\p{N}_]*`, "a column"));
      const sign = need("!=|<=|>=|<|>|=+", "a comparison");
      const value = need(String.raw`"[^"]*"|'[^']*'|(?:(?!\sand\b)[^)])+`, "a value").replace(/^["']|["']$/gu, "").trim();
      chosen.push(...(value.match(/\d+(?:\.\d+)?/gu) ?? []).map(Number));
      const words = value.toLowerCase().split("|").map((one) => one.trim());
      const same = (cell: string): boolean => words.some((one) => cell.toLowerCase() === one || (amount(cell) === amount(one)));
      tests.push((row) => (COMPARE[sign] ? COMPARE[sign](amount(row[i]!), amount(value)) : same(row[i]!) === !sign.startsWith("!")));
    }
    return { rows: rows.filter((row) => row.length > 1 || row[0] !== "").filter((row) => tests.every((test) => test(row))), column };
  };

  /** Inside `sum( )` and its kin a name is a column, which is known only after the file was named, so a part is a function of the row. */
  let columnOf: ((name: string) => number) | null = null;
  const part = (inRow: boolean): Row => {
    const number = take(String.raw`\d+(?:\.\d+)?(?!\d)`);
    if (number !== undefined) {
      const share = take("%");
      bare.push(Number(number));
      return () => Number(number) / (share ? 100 : 1);
    }
    if (take("-")) { const value = part(inRow); return (row) => -value(row); }
    if (take(String.raw`\(`)) { const value = sum(inRow); need(String.raw`\)`, "a closing bracket"); return value; }
    if (take(String.raw`days\s*\(`)) {
      const day = (): number => Date.parse(need(String.raw`\d{4}-\d{2}-\d{2}`, "a day"));
      const from = day(); need(",", "a comma"); const to = day(); need(String.raw`\)`, "a closing bracket");
      return () => (to - from) / 86_400_000;
    }
    const name = need(String.raw`[\p{L}][\p{L}\p{N}_]*`, "a number");
    if (!take(String.raw`\(`)) return inRow ? (row) => amount(row[columnOf!(name)]!) : fail(`"${name}" is no number`);
    if (inRow) return fail("one table function stands inside another");
    const [over, before] = [OVER[name.toLowerCase()], at];
    if (name.toLowerCase() === "distinct") {
      const title = need(String.raw`[\p{L}][\p{L}\p{N}_]*`, "a column"); need(String.raw`in\b`, "the word in");
      const { rows, column } = table(); need(String.raw`\)`, "a closing bracket");
      return () => new Set(rows.map((row) => row[column(title)])).size;
    }
    if (!over) return fail(`"${name}" is not a function`);
    if (/^count$/iu.test(name)) {
      const { rows } = table(); need(String.raw`\)`, "a closing bracket");
      return () => rows.length;
    }
    at = before;
    const value = sum(true); need(String.raw`in\b`, "the word in");
    const { rows, column } = table(); need(String.raw`\)`, "a closing bracket");
    return () => {
      columnOf = column;
      return over(rows.map(value).filter(Number.isFinite));
    };
  };
  const chain = (next: (inRow: boolean) => Row, signs: string) => (inRow: boolean): Row => {
    let left = next(inRow);
    for (let sign = take(signs); sign; sign = take(signs)) {
      const [a, b, how] = [left, next(inRow), sign];
      left = (row) => (how === "+" ? a(row) + b(row) : how === "-" ? a(row) - b(row) : /[*x]/iu.test(how) ? a(row) * b(row) : a(row) / b(row));
    }
    return left;
  };
  const sum: (inRow: boolean) => Row = chain(chain(part, String.raw`[*/]|x(?=[\s\d(])`), "[+-]");
  const value = sum(false)([]);
  if (text.slice(at).trim()) fail(`"${text.slice(at).trim()}" is left over`);
  if (!Number.isFinite(value)) fail("it has no result");
  return { value, bare, chosen };
}

const ROUGHLY = /\b(?:about|around|roughly|nearly|almost|some|over|under|above|below|more than|less than|fewer than|at least|at most|up to|close to)\s+(?:\p{L}+\s+)?\p{Sc}?$/iu;

/** Whether a result, rounded as the figure is written, is that figure. `said` is the sentence, because `about 1,200` leaves more room. */
export function isRounded(value: number, { shown, readings }: Figure, said: string): boolean {
  const digits = /\d[\d,]*(?:\.(\d+))?/u.exec(shown);
  const scale = /\d\s?(?:k|thousand)\b/iu.test(shown) ? 1e3 : /\d\s?(?:m|mn|million)\b/iu.test(shown) ? 1e6 : 1;
  const step = scale * 10 ** -(digits?.[1]?.length ?? 0);
  const before = said.slice(0, Math.max(0, said.indexOf(shown)));
  // "One call in four" is a quarter of them.
  const oneIn = /\bone\b[^.\d]{0,20}\b(?:in|of)\s(?:every\s)?$/iu.test(before) ? [1 / value] : [];
  const cents = /^\s?(?:cents?\b|¢)/iu.test(said.slice(before.length + shown.length)) ? [value * 100] : [];
  return readings.some(({ value: figure, unit }) => [...oneIn, ...cents, ...(unit === "%" ? [value, value * 100, -value * 100] : [value, -value])].some((result) =>
    Math.abs(result - figure) <= (ROUGHLY.test(before) ? Math.max(step / 2, Math.abs(figure) * 0.05) : step / 2) + 1e-9 * Math.max(1, Math.abs(figure))));
}
