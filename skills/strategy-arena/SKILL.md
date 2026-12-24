---
name: strategy-arena
description: "Competing strategies written by separate agents and judged by one that wrote none of them. Use for contested, expensive-to-undo choices of position, offer or lead channel."
disable-model-invocation: true
---

# Strategy arena

For a choice that is hard to undo. Do not use it for wording, or for a choice that a cheap test could settle.

1. **Frame.** One brief for everyone: the decision, the open layers and claims, the limits, and the form of the answer. Write three to six criteria **before** anyone starts, such as provable today, reaches a buyer this month, survives a price cut by the main alternative, and money at risk. Keep the criteria from the candidates.
2. **Fan out.** At least two candidates, from different model families when you can. Each gets its own output folder and does not know about the others. Ask each to name what it rejected and what would prove it wrong. No candidate may add facts without claims.
3. **Judge.** One agent that wrote none of them scores each one on each criterion, by neutral label, never told whose it is. It should come from another model family than the lead. Swap the order and score again. If the winner changes, call it a tie.
4. **Pick.** Read all of them yourself, end to end. Score them before you read the judge's result. Agreement confirms. Disagreement means that a criterion was vague or one of you is biased. Find out which.
5. **Take the best parts** of the losers, one or two each, worked into one strategy. Do not paste.
   If all candidates agree, note it. Agents trained on similar text agree easily, so it is weak evidence about buyers.
6. **Check** the result against the claims, and run `score` if money or time is at stake. Log the choice, the losers and why.

**Return:** the choice, why, the scores, what came from the others, what was rejected, and the first observation that would change your mind.

<!-- Adapted from pstack `arena`, MIT, Copyright (c) 2026 Lauren Tan. -->
