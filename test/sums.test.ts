import assert from "node:assert/strict";
import { test } from "node:test";
import { figures } from "../src/figures.ts";
import { slips } from "../src/slips.ts";
import { isRounded, readTable, workOut } from "../src/sums.ts";

const TABLE = readTable('home,state,calls before,calls during,note\nH01,OH,5.2,3.4,"first, rewrote it"\nH02,OH,4.8,3.1,\nH03,IN,4.1,3.0,\nH04,KY,5.4,2.0,hired help\n');
const value = (sum: string): number => workOut(sum, (name) => (name === "pilot.csv" ? TABLE : null)).value;
const near = (sum: string, expected: number): void => assert.ok(Math.abs(value(sum) - expected) < 1e-9, `${sum} came to ${value(sum)}`);

test("a sum is worked out from numbers and from the rows of a table", () => {
  near("12 x ($89 - 37 - 3)", 588);
  near("1,200 * 2.5%", 30);
  near("-(4 − 6) / 2", 1);
  near("count(pilot.csv)", 4);
  near("count(pilot.csv where state = OH|IN and home != H01)", 2);
  near("count(pilot.csv where calls_before >= 4.8)", 3);
  near("distinct(state in pilot.csv)", 3);
  near("avg(calls_before in pilot.csv where home != H04)", 4.7);
  near("max(calls_before - calls_during in pilot.csv)", 3.4);
  near("days(2026-12-24, 2027-03-02)", 68);
});

test("a sum that cannot be worked out is refused, and so is anything that is no sum", () => {
  for (const sum of ["avg(price in pilot.csv)", "count(other.csv)", "process.exit(1)", "4 +", "4 5", "price", "1 / 0", "avg(calls_before in pilot.csv where home = H99)", "sum(count(pilot.csv) in pilot.csv)"]) assert.throws(() => value(sum), /cannot be worked out/u, sum);
});

test("a result proves the figure that it is rounded to, and no other", () => {
  const fits = (result: number, said: string): boolean => isRounded(result, figures(said)[0]!, said);
  assert.deepEqual([fits(0.269, "27% fewer"), fits(4.609, "4.6 calls"), fits(1157, "about 1,200 texts"), fits(0.27, "one call in four"), fits(1874.3, "$1,874 in all")], [true, true, true, true, true]);
  assert.deepEqual([fits(0.269, "28% fewer"), fits(4.609, "4.7 calls"), fits(1157, "1,200 texts"), fits(0.27, "one call in five"), fits(1874.3, "$1,974 in all")], [false, false, false, false, false]);
});

test("code sees a wrong weekday, a wrong total and what was left over", () => {
  const found = (text: string): string[] => slips(text, new Date("2026-12-24T12:00:00Z")).map(({ words }) => words);
  assert.deepEqual(found("Call on Monday, March 2, 2027."), ["Monday, March 2, 2027"]);
  assert.deepEqual(found("Call on Tuesday, March 2, 2027, or on Fri 1 January."), []);
  assert.deepEqual(found("| Item | Cost |\n| --- | --- |\n| Bars | $50 |\n| Post | $20 |\n| **Total** | **$80** |\n"), ["Total $80"]);
  assert.deepEqual(found("| Item | Cost |\n| --- | --- |\n| Bars | $50 |\n| Post | $20 |\n| So far | $70 |\n| Ads | $5 |\n| Total | $75 |\n"), []);
  assert.deepEqual(found("<table><tr><td>Bars<td>50</tr><tr><td>Post<td>20</tr><tr><td>Total<td>90</tr></table>"), ["Total 90"]);
  assert.deepEqual(found("TODO: write this. {{NAME}}"), ["TODO", "{{NAME}}"]);
});
