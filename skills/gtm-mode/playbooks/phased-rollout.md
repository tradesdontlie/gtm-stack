# Phased rollout

**You own the plan. Each phase is its own approval.**

1. Skip this if one small launch would answer the question. Say so.
2. Define two or three phases, usually a private beta, a launch and an expansion. For each: who is in it and how many, the one question it answers, the metrics and kill thresholds, the spend cap, the earliest and latest end date, and what a person must decide at the end.
3. State what must be true to move on. "It went well" is not a condition. If the condition is not met, the plan says what happens instead: stop, fix or stay.
4. Promise early customers only what survives the later phases. Their price and terms are part of the contract.
5. Only the first phase gets full assets. Later phases stay as records, because the first one will change them.
6. Submit the first phase with `launch-brief`.
7. Start each later phase as a copy: `gtm_start` with a new product ID and `from`. The signed package stays as it was signed. Hand in what the last phase showed with `gtm_supply`, record how each tested guess ended, and correct what rested on one that failed.

**Reply:** the phases in a table, the condition between them, what is unproven, and the approval for phase one.

<!-- Adapted from pstack playbook `multi-phase-plan`, MIT, Copyright (c) 2026 Lauren Tan. -->
