---
name: launch-verifier
description: "Walk a live or staged funnel as a buyer and prove that it works. Use to create or refresh a project's launch check."
disable-model-invocation: true
---

# Launch verifier

Every launch needs a repeatable way to walk the real path as a buyer would. This skill writes that check for one project, or repairs it.

## Create

1. **Learn the path** from the package: entry points, page, price, form, payment page, confirmation, first use. Look at each one.
2. **Write `launch/verify.md`**, beside the packages and not inside one, with a section for each product. Write for an agent that has never seen it:
   - **Open:** each address and what shows that it is really ready.
   - **Walk:** exact steps, with names of buttons as shown, on a phone and on a computer.
   - **Check:** price, promise, link, tracking tag, preview text and opt-out against the approved package.
   - **Stop line:** never submit a real form, pay or create an account, unless the owner gave a test mode. Say how to recognize test mode.
   - **Evidence:** which pages to save with `gtm_capture` and `place: "results"`.
3. **Prove it.** Run it once from the start. Then break one thing on purpose in a copy, such as the price, and see that the check catches it. A check that was never seen to fail is a draft.

## Maintain

When a page or offer changed, run the check, find the steps that no longer match, and repair those. If a step fails, first ask whether the product is broken, not the check. Never change a step to make it pass.

**Return:** the path, what was proven with evidence, the deliberate break and how it was caught, and what could not be checked.

<!-- Adapted from pstack `create-verification-skill` and `maintain-verification-skill`, MIT, Copyright (c) 2026 Lauren Tan. -->
