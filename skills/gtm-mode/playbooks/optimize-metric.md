# Optimize one metric

**You own the metric and the honesty of the experiment.** One change, one measurement, keep or revert.

1. **Fix the metric.** Numerator, denominator, window, source, direction. Pick it with "test behavior, not implementation". Add a guardrail that must not get worse, such as refunds or complaints.
2. **Check that the measurement can see a change.** Compare two periods or groups that should differ. If it cannot tell them apart, fix the measurement. Then freeze it. Nobody changes it during the climb.
3. **Work out the sample** needed to see the smallest change worth having. If the traffic cannot reach it in a sensible time, say so. Choose a bigger change or an earlier stage. Do not run a test that cannot answer.
4. **Write the stop rule** as a target and a minimum number of attempts, so that one lucky win does not end it.
5. **Loop.** Each round has one hypothesis that names a mechanism, one change, an approval if it is live, one measurement, keep or revert. Log every row, including the failures.
6. After several failures in a row, change the kind of idea, not the wording. If they share a belief, test the belief.
7. Stop at the rule. Do not relax it to declare a win.

**Reply:** baseline and final with sample sizes, attempts kept and reverted, what each kept change did, the guardrail, and the best idea not yet tried.

<!-- Adapted from pstack playbook `hillclimb`, MIT, Copyright (c) 2026 Lauren Tan. -->
