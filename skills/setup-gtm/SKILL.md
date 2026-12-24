---
name: setup-gtm
description: "Set up gtm-stack on this machine: product profile, reviewer models, and the steps the owner must do by hand."
disable-model-invocation: true
---

# Set up

1. **Check the machine** with `gtm_doctor`. It reports Node, `ssh-keygen`, the reviewers it can start, the signing key and the state of the protected list.
2. **Reviewers.** Propose a first choice from another vendor and a fallback, from what is installed. Explain the cost of having only one family: every review is marked weaker. The owner saves the choice with `gtm config`. In all these texts `gtm <command>` stands for the longer command that `gtm_doctor` shows under `ownerCommands`. Give the owner the full one.
3. **Product profile.** Ask for the product, who sells it, the niche, and which facts the owner can supply: price, cost to serve, customers, results. Save them with `gtm_supply`. What is missing is `unknown`.
4. **Signing key: the owner does this alone.** Show the exact commands from `gtm key-help` and explain why. The key proves that a person approved. An agent must never create it, see its passphrase, or write the trusted-signer file. Tell the owner to write down the fingerprint, and not to add the key to `ssh-agent`.
5. **Protected list.** The owner runs `gtm lock`, reviews the list and signs it with the same key. Do this before the first launch, because no brief can be signed without it. After an update of the suite it is due again.
6. Finish with `gtm_doctor` again, and one small example request to try.

Do not do steps 4 and 5 for the owner, even when asked. That request is the reason for the rule.

<!-- Adapted from pstack `setup-pstack`, MIT, Copyright (c) 2026 Lauren Tan. -->
