# Release

**You own the run sheet. The owner carries it out, or tells you to do an action with a tool of theirs.** Claude Code then asks them before each one. Do only what the approval names.

1. Run `gtm_check`. Go on only when the approval is `approved`. If it waits and the owner has just said yes to this brief, record that with `gtm_approve` first.
2. If anything changed after the yes, even a comma, stop. It needs a new yes. The program refuses changes to an approved package, so a correction starts as a copy: `gtm_start` with a new product ID and `from`.
3. Write the run sheet from the approved actions only, in order. For each: the exact content, where it goes, the check just before, the check just after, and how to undo it.
4. Put the action that is easiest to undo first. Wait for its check before the next one.
5. After each action, find out what happened, or ask the owner when only they can see it. Log it with `decision-ledger`: done, not done, or unclear. An unclear send counts as sent. Never tell someone to repeat it without looking.
6. When all are done, run `message-parity`.
7. Put every result into the package with the `learn` skill as it comes in. Run `gtm next` (`gtm_doctor` shows the full command), which compares the results with the plan and writes a proposal. Tell the owner what it proposes, and run `gtm next accept` or `refuse` with their answer. `gtm next weekly` prints how to have the comparison done each week.

**Reply:** the run sheet, what is covered and what is not, what was reported done, and what is unclear.

<!-- Adapted from pstack playbook `shipping`, MIT, Copyright (c) 2026 Lauren Tan. -->
