---
name: interrogate
description: "Adversarial review of a launch asset, layer or plan by a buyer, a competitor and a CFO. Use for 'tear this apart', 'what will they say', or before any brief."
disable-model-invocation: true
---

# Interrogate

Three reviewers try to break the work. A finding survives only with proof. Report findings. Do not fix them in the same step.

| Lens | Asks |
| --- | --- |
| **Buyer** | What is unclear, unbelievable, or a reason to say no? |
| **Competitor** | Which claim can the strongest alternative refute, copy or turn around? |
| **CFO** | Do the numbers add up, what does failure cost, which number is a wish? |

1. **State the intent** in two sentences: what this is for and what it must achieve.
2. **Launch** all lenses with one call of `gtm_review` that names every asset. They run at the same time. The program picks the reviewer, gives it only text, and saves the sealed result. Do not play the reviewer yourself, and do not write a review by hand.
3. **Verify each finding.** Open the claim, the source or the arithmetic it cites. Keep it when the proof holds. Taste is not a finding. When a `major` or `minor` finding is wrong, answer it with `gtm_answer`: the reason, and a claim, a file or a decision row that shows it. The owner reads both sides before they decide. A `blocker` cannot be answered. When the program found no proof for a serious finding, run the same review once more for a second look.
4. **Merge** findings with one cause.
5. **Hand back** the list, worst first. After fixes, the changed parts need a new review, because a review covers exact content.

A reviewer with nothing to report is a valid result. If all three find nothing in a first draft, check that they received the right text.

**Return:** the intent, each finding with its proof and lens, what you answered and why, which model reviewed, and whether it came from another family.

<!-- Adapted from pstack `interrogate`, MIT, Copyright (c) 2026 Lauren Tan. -->
