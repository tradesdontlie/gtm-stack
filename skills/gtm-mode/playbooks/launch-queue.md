# Launch queue

**You own several packages at once. All of them stop at the brief.**

1. Give each launch its own package and its own owner. Two packages never share a writable record.
2. Rank them with `score` across packages, against one budget and one calendar.
3. Look for conflicts: the same buyers contacted twice, two prices for one thing, claims that disagree, one channel's limit used by both. Settle conflicts before drafting.
4. If one depends on another, it waits for the other's result, not for its draft.
5. Run `launch` for each. A blocked one does not hold up the rest.
6. When a package that others rely on changes, recheck theirs.

**Reply:** one row per launch with its gate, its score, what it waits for and its brief. Say how many decisions are waiting, and which one to make first.

<!-- Adapted from pstack playbook `autopilot-stack`, MIT, Copyright (c) 2026 Lauren Tan. -->
