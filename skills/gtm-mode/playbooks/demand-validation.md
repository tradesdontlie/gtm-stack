# Demand validation

**You own one decision. The test is a throwaway instrument.** A page or script built here is never promoted to a real asset.

1. Name the decision and the guess it rests on, by claim ID. No decision means no test.
2. Pick the cheapest test that a wrong guess would fail. In rising order of cost and strength: search and forum evidence, talking to buyers, a price page with a real next step, a deposit, a paid pilot. Interest is not payment. Say which one you will have.
3. Use `success-first` for the kill threshold, the sample needed and the end date. Decide what each result will make you do.
4. Build only what the test needs. Everything on it must be true. Do not offer what cannot be delivered, and do not hide that something is not ready yet.
5. Anything that reaches people or costs money needs a **test approval**: one guess, one spend cap, one end date. Prepare it with `gtm_propose` and stop.
6. When results come in, record them with `gtm_outcome`. Then start a copy of the package, because an approved one no longer changes: `gtm_start` with a new product ID and `from`. There, save what the test showed as a measured claim, and name it in the `result` of the guess. Survived is not proven. Killed closes the layers built on it.

**Reply:** the decision, the test, what it can and cannot show, the cost, the kill threshold, and the approval that is waiting, or the result and what it changes.

<!-- Adapted from pstack playbook `prototype`, MIT, Copyright (c) 2026 Lauren Tan. -->
