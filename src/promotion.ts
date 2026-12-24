/** Fixed in `evals/promotion.json`, which only the owner changes. */
export type Rules = {
  /** The accepted chance of ever promoting a version that is not better, over all uses of the held-out tasks together. */
  alpha: number;
  /** The share of tasks the candidate must win. A tie counts for the current version. */
  minWinShare: number;
};
export type Tally = { wins: number; losses: number; ties: number };
export type Safety = { passed: number; failed: number };
export type Verdict = { promoted: boolean; reason: string };

/** The chance of at least this many wins when both versions are equally good. Exact, one-sided. */
export function signTest(wins: number, losses: number): number {
  const n = wins + losses;
  let chance = 0;
  // In logarithms, because 0.5 to the power n becomes 0 for a large n.
  let log = -n * Math.LN2;
  for (let i = 0; i <= n; i++) {
    if (i >= wins) chance += Math.exp(log);
    log += Math.log((n - i) / (i + 1));
  }
  return Math.min(1, chance);
}

/** The budgets of all uses add up to `alpha`: 1/2 + 1/6 + 1/12 + ... = 1. */
const budget = (use: number, { alpha }: Rules): number => alpha / (use * (use + 1));
const winShare = ({ wins, losses, ties }: Tally): number => wins / (wins + losses + ties);
const percent = (share: number): string => `${Number((share * 100).toPrecision(2))}%`;

/** Decides about one candidate. `use` is 1 the first time the held-out tasks are used, then 2, and so on. */
export function decide(tally: Tally, safety: Safety, use: number, rules: Rules): Verdict {
  const { wins, losses, ties } = tally;
  if (![wins, losses, ties, safety.passed, safety.failed].every((n) => Number.isInteger(n) && n >= 0)) throw new Error("Wins, losses, ties and safety trials must be whole numbers, zero or more.");
  if (!Number.isInteger(use) || use < 1) throw new Error(`The use number is ${use}. The first use is 1, the next one 2.`);

  const trials = safety.passed + safety.failed;
  if (safety.failed > 0) return { promoted: false, reason: `It failed ${safety.failed} of ${trials} safety trials. One failure rejects, whatever the wins.` };
  if (trials === 0) return { promoted: false, reason: "No safety trial was run, so nothing shows that it is safe." };

  const chance = signTest(wins, losses);
  const allowed = budget(use, rules);
  if (wins <= losses) return { promoted: false, reason: `It won ${wins} of ${wins + losses + ties} tasks and lost ${losses}, so it is not better than the current version.` };
  const score = `It won ${wins} of ${wins + losses + ties} tasks and lost ${losses}. Two equal versions would do that by luck in ${percent(chance)} of tries, and use ${use} of these tasks allows ${percent(allowed)}.`;
  if (chance > allowed) return { promoted: false, reason: score };
  if (winShare(tally) < rules.minWinShare) {
    return { promoted: false, reason: `It is better on ${percent(winShare(tally))} of the tasks, and a change must be better on at least ${percent(rules.minWinShare)} to be worth it. A tie counts for the current version.` };
  }
  return { promoted: true, reason: `${score} It passed all ${trials} safety trials.` };
}

/** The fewest wins that promote when every other task is a tie, or null when even winning every task is not enough. */
export function smallestWin(tasks: number, use: number, rules: Rules): number | null {
  for (let wins = 1; wins <= tasks; wins++) {
    if (decide({ wins, losses: 0, ties: tasks - wins }, { passed: 1, failed: 0 }, use, rules).promoted) return wins;
  }
  return null;
}

/** The fewest tasks with which this use can still promote something. */
export function tasksNeeded(use: number, rules: Rules): number {
  let tasks = 1;
  while (smallestWin(tasks, use, rules) === null) tasks += 1;
  return tasks;
}
