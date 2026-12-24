---
name: success-first
description: "Define success metrics, kill thresholds and decision dates before any launch asset, test or campaign exists."
disable-model-invocation: true
---

# Success first

Write down how you will judge it before you make it. Someone who has seen the result cannot choose the threshold honestly.

1. **Name the decision** the result will drive: go on, change or stop. If every result leads to "go on", there is nothing to measure.
2. **Pick one success metric** as close to money or repeated use as you can see within the window. Add at most three guardrails that must not get worse, such as refunds, complaints or opt-outs.
3. For each one, fill in every field of `gtm_metrics`: unit (`share`, `money` or `count`), numerator, denominator (`none` for a total such as "40 paying studios"), direction, baseline, target, kill threshold, window, decision date, where it is read, and in `why` where the target and the threshold come from. The owner asks about a number that nobody explains. Any number in `why` that is not a level of a metric needs a `{claim:...}`. You can add it when the claim exists, and the texts stay valid. A missing baseline is `unknown`.
   If the owner's files already say how a test is judged or when it ends, use exactly that rule. A better rule is a proposal for `gtm_terms`, with the old one named, because it is the owner's to change.
4. **Set the kill threshold** where continuing would be a mistake, not where you would be sad. Work back from cost: at what rate does this lose money even after we improve it?
5. **Check that it can be read.** Open the source once and find the number. A metric that nobody can read is a wish.
6. **Check the sample.** With the traffic you will really get, can the window tell the target from the kill threshold? If not, choose an earlier behavior, a longer window or a bigger change.
7. Save it, and log the row. Changing a metric later makes every asset stale on purpose, and the brief shows how often it changed.

## Traps

- Impressions, followers and "engagement" as success metrics.
- A rate with no minimum count.
- A target copied from an industry average that has no source.
- A window that ends before a buyer could reasonably decide.

<!-- Adapted from pstack `tdd`, MIT, Copyright (c) 2026 Lauren Tan. -->
