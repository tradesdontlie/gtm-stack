# Pickup

**You own the point where work resumes. Read the package. Do not redo it.** Also use this to find stale claims and offers.

1. Run `gtm_check`. Gates are computed again, so trust them over any note or summary.
2. Read `decisions.tsv` from the end. Find the last real decision and what it was waiting for.
3. Compare what is done with what was planned. Do not repeat finished research. Do check that a claim is still in date.
4. **Stale report**, always: expired claims, guesses past their decision date, offers whose end date passed, prices that a recheck no longer finds, approvals about to run out, and assumptions of an approved launch whose day has come. `gtm next` lists those together with the results that are in. When you have checked one, add a row with `decision-ledger` that starts with `Assumption <id>`. Report only. Changing live things needs approval.
5. Route the rest to its playbook.

**Reply:** where it stopped, what is still good, what went stale, and the next step.

<!-- Adapted from pstack playbook `session-pickup` and `worktree-cleanup`, MIT, Copyright (c) 2026 Lauren Tan. -->
