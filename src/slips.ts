import { amount } from "./sums.ts";
import { normalize } from "./text.ts";

// Mistakes that a program sees without asking anybody: a weekday that does not fit its date, a total that does not add up.

export type Slip = { words: string; problem: string; change: string };

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DATED = new RegExp(String.raw`\b(Sun|Mon|Tues?|Wed(?:nes)?|Thu(?:rs)?|Fri|Sat(?:ur)?)(?:day)?\b[.,]?\s+(?:the\s+)?(?:(${MONTHS.join("|")})[a-z]*\.?\s+(\d{1,2})|(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(${MONTHS.join("|")})[a-z]*)\b(?:st|nd|rd|th)?(?:,?\s+(20\d\d))?`, "gu");
const DAY_MS = 86_400_000;

function weekdays(text: string, now: Date): Slip[] {
  return [...text.matchAll(DATED)].flatMap(([words, weekday, monthA, dayA, dayB, monthB, year]) => {
    const [month, day] = [MONTHS.indexOf((monthA ?? monthB)!), Number(dayA ?? dayB)];
    const years = year ? [Number(year)] : [0, 1, -1].map((more) => now.getUTCFullYear() + more);
    const dates = years.map((one) => new Date(Date.UTC(one, month, day))).filter((date) => date.getUTCMonth() === month && (year || Math.abs(date.getTime() - now.getTime()) < 366 * DAY_MS));
    if (dates.some((date) => DAYS[date.getUTCDay()]!.startsWith(weekday!))) return [];
    const next = dates.find((date) => date >= now) ?? dates[0];
    return [{ words, problem: next ? `${next.toISOString().slice(0, 10)} is a ${DAYS[next.getUTCDay()]}.` : "There is no such day.", change: "Correct the weekday or the date." }];
  });
}

function tables(text: string): string[][][] {
  const cells = (row: string): string[] => row.replace(/^\s*\||\|\s*$/gu, "").split("|").map((cell) => normalize(cell.replace(/[*_`]/gu, "")));
  const markdown = [...text.matchAll(/(?:^[ \t]*\|.*(?:\r?\n|$)){3,}/gmu)].map(([table]) => table.trim().split(/\r?\n/u).map(cells));
  const html = [...text.matchAll(/<table\b[\s\S]*?<\/table>/giu)].map(([table]) =>
    [...table.matchAll(/<tr\b[\s\S]*?(?=<tr\b|<\/table>)/giu)].map(([row]) => row.split(/<t[dh]\b[^>]*>/iu).slice(1).map((cell) => normalize(cell.replace(/<[^>]*>/gu, "")))));
  return [...markdown, ...html];
}
function totals(text: string): Slip[] {
  return tables(text).flatMap((rows) => rows.flatMap((row, at) => {
    if (!/^\W*(?:total|sum|altogether|in total)\b/iu.test(row[0] ?? "")) return [];
    const from = rows.slice(0, at).findLastIndex(([first = ""]) => /total\b/iu.test(first)) + 1;
    return row.flatMap((cell, column): Slip[] => {
      const total = amount(cell);
      const above = rows.slice(from, at).map((other) => other[column] ?? "").filter((other) => /\d/u.test(other)).map(amount);
      if (!column || Number.isNaN(total) || above.length < 2 || above.some(Number.isNaN)) return [];
      // A row that already is the sum of those before it is a total under way, and counts once.
      const sum = above.reduce((all, one, i) => (i > 1 && Math.abs(all - one) < 1e-9 ? all : all + one), 0);
      const step = (shown: string): number => (/%/u.test(shown) || shown.includes(".") ? 10 ** -(/\.(\d+)/u.exec(shown)?.[1]?.length ?? 0) : 0);
      const rounding = [cell, ...rows.slice(from, at).map((other) => other[column] ?? "")].reduce((all, shown) => all + step(shown) / 2, 0);
      // A row of averages is called "total" too. It is far from the sum, and a slip is near it.
      return Math.abs(sum - total) <= rounding + 1e-9 || total < sum / 2 || total > sum * 2 ? []
        : [{ words: `${row[0]} ${cell}`, problem: `The numbers above add up to ${Number(sum.toFixed(2))}.`, change: "Correct the total or the row that is wrong, and every place that uses it." }];
    });
  }));
}

const LEFT_OVER = /\b(?:TODO|TBD|FIXME|XXX+|[Ll]orem ipsum)\b|\{\{[^}]*\}\}|\{(?:claim|term):[^}]*\}/gu;
export const slips = (text: string, now: Date): Slip[] => [
  ...[...text.matchAll(LEFT_OVER)].map(([words]) => ({ words, problem: "This was left over from the work on the text.", change: "Write what belongs there, take it out, or write {fill:what the owner has to add}." })),
  ...weekdays(normalize(text.replace(/<[^>]*>/gu, " ")), now), ...totals(text),
];
