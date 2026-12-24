---
name: claim-hunter
description: "Hunt unsupported, vague or inflated claims in customer-facing copy."
disable-model-invocation: true
---

# Claim hunter

Run this on every asset after `unslop` and before review. The program finds numbers and quotes with no claim. You are here for everything it cannot see.

Give the asset and its claims to the `claim-hunter` agent, or run `gtm_review` with the `claims` lens. Then act on what comes back:

- **Kill** a sentence that nothing supports. Do not soften it into fog. "May help you" is the same claim with a mask.
- **Narrow** a sentence to what its claim shows.
- **Support** it, if the evidence exists and was only missing.

The author does not decide that a flagged claim is fine. The evidence decides, or the person who signs.

<!-- Adapted from pstack `no-comments` and `comment-sicko`, MIT, Copyright (c) 2026 Lauren Tan. -->
