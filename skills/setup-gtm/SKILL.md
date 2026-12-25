---
name: setup-gtm
description: "Set up gtm-stack on this machine: reviewer models and product profile."
disable-model-invocation: true
---

# Set up

1. **Check the machine** with `gtm_doctor`. It reports Node, the reviewers it can start, and whether the files that check the work changed. No key and no password is needed.
2. **Reviewers.** Propose a first choice from another vendor and a fallback, from what is installed. Explain the cost of having only one family: every review is marked weaker. Save the owner's choice with `gtm config`. In all these texts `gtm <command>` stands for the longer command that `gtm_doctor` shows under `commands`.
3. **Product profile.** Ask for the product, who sells it, the niche, and which facts the owner can supply: price, cost to serve, customers, results. Save them with `gtm_supply`. What is missing is `unknown`.
4. **Voice, only for copy.** Without a profile, copy uses one of the voices that come with the suite. For the owner's own voice, run the `voice-capture` skill. It needs their permission and about twenty of their texts.
5. Finish with one small example request to try.

<!-- Adapted from pstack `setup-pstack`, MIT, Copyright (c) 2026 Lauren Tan. -->
