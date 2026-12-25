# Release

**You own the run sheet. In version 1 a person carries it out.**

1. Run `gtm_check` and `gtm verify` (`gtm_doctor` shows the full command). Go on only when the signature is valid, not expired, and covers this exact package. The owner compared the fingerprint of the key when they signed. Remind them if they have not.
2. If anything changed after signing, even a comma, stop. It needs a new signature. The program refuses changes to a signed package, so a correction starts as a copy: `gtm_start` with a new product ID and `from`.
3. Write the run sheet from the signed actions only, in order, up to the first one that is not signed. For each: the exact content, where it goes, the check just before, the check just after, and how to undo it.
4. Put the action that is easiest to undo first. Wait for its check before the next one.
5. After each action the person reports what happened. Log it with `decision-ledger`: done, not done, or unclear. An unclear send counts as sent. Never tell someone to repeat it without looking.
6. When all are done, run `message-parity`.
7. Put every result into the package with the `learn` skill as it comes in. The owner runs `gtm next`, which compares the results with the plan and writes a proposal. `gtm next weekly` prints how to have that done each week.

**Reply:** the run sheet, what is covered and what is not, what was reported done, and what is unclear.

<!-- Adapted from pstack playbook `shipping`, MIT, Copyright (c) 2026 Lauren Tan. -->
