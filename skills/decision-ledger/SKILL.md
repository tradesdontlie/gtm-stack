---
name: decision-ledger
description: "Keep the decision trail. Use for each fork, pivot, rejected option, gate result and approval in go-to-market work."
disable-model-invocation: true
---

# Decision ledger

One append-only log per package, `decisions.tsv`. Each row is chained to the one before, so an edit shows.

Add a row with `gtm_decide`: what was decided, why in plain words, a pointer to the evidence, and the result.

**Log** a fork chosen and what lost, a guess that survived or died, a gate that failed and why, a pivot, a reviewer finding you rejected, an approval, and each outward action a person reports. **Skip** routine steps.

- Write it as you would tell a colleague. "Dropped the annual plan because the two studios we asked could not pay ahead", not "Optimized monetization".
- Evidence is a claim ID, a file or a review ID. Never a paragraph.
- A wrong row gets a new row that corrects it. Never edit one.
- Log the loss as carefully as the win. A trail of only good decisions is not true.

**At the end of a run**, read the log from the start against what really happened. Each row must match a real decision, and its evidence must show what it says. Add what is missing. Then have a reviewer from another model family read the log, with this question: which decision has weak evidence, which check was claimed but not shown, and what would the owner miss? Put its answers under **Attention** in your reply.

<!-- Adapted from pstack `show-me-your-work`, MIT, Copyright (c) 2026 Lauren Tan. -->
