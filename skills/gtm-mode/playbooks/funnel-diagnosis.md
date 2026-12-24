# Funnel diagnosis

**You own the cause. Every change you recommend traces to evidence.** Something that "might help" is a guess and does not ship.

1. **Reproduce the drop** in the source data: the same number, dates and definition. Run `number-check`. Rule out a changed definition and a broken tag before anything else.
2. **Map the stages** with `funnel-map`, with counts from one source. Find the first stage that differs from the baseline.
3. **Split to find it.** Stage first, then segment, then date. Each time, take the split that rules out the most. Write the explanations still alive and what each one predicts.
4. **Confirm the mechanism.** Find an observation that would come out differently if the cause were something else. Walk the step yourself, as a buyer, on the device that dropped.
5. **Recommend the smallest change** the evidence supports, and the measurement that would show it worked. If two changes with the same belief have failed already, stop and test the belief.
6. A change to anything live goes through `launch-brief`.

**Reply:** what dropped, the cause, the evidence for it, what was ruled out and how, the smallest fix, and how you will know. If the cause is not found, say which explanations are left and what would separate them.

<!-- Adapted from pstack playbook `bug-fix`, MIT, Copyright (c) 2026 Lauren Tan. -->
