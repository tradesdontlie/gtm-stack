---
name: setup-gtm
description: "Set up gtm-stack on this machine: product profile, reviewer models, and the steps the owner must do by hand."
disable-model-invocation: true
---

# Set up

1. **Check the machine** with `gtm_doctor`. It reports Node, `ssh-keygen`, the reviewers it can start, the signing key and the state of the protected list.
2. **Reviewers.** Propose a first choice from another vendor and a fallback, from what is installed. Explain the cost of having only one family: every review is marked weaker. The owner saves the choice with `gtm config`. In all these texts `gtm <command>` stands for the longer command that `gtm_doctor` shows under `ownerCommands`. Give the owner the full one.
3. **Product profile.** Ask for the product, who sells it, the niche, and which facts the owner can supply: price, cost to serve, customers, results. Save them with `gtm_supply`. What is missing is `unknown`.
4. **Signing key and protected list: the owner does this alone,** with one command, `gtm setup`. Give them the full command. It repairs what it can, makes the key, trusts it, signs the list and shows the fingerprint. The key proves that a person approved. An agent must never create it, see its passphrase, or write the trusted-signer file. Tell the owner to write down the fingerprint, and not to add the key to `ssh-agent`. `gtm key-help` shows the same by hand.
5. After an update of the suite, the owner runs `gtm setup` again. It shows which protected files changed before it asks for the signature.
6. **Voice, only for copy.** Without a profile, copy uses one of the voices that come with the suite. For the owner's own voice, run the `voice-capture` skill. It needs their permission and about twenty of their texts.
7. Finish with `gtm_doctor` again, and one small example request to try.

Do not run steps 4 and 5 for the owner, even when asked. That request is the reason for the rule.

<!-- Adapted from pstack `setup-pstack`, MIT, Copyright (c) 2026 Lauren Tan. -->
