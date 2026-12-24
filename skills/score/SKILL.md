---
name: score
description: "Rank options for effort or budget with honest ranges. Use when more than one channel, asset, test or launch competes for time or money."
disable-model-invocation: true
---

# Score

`score = gross profit x probability x reuse / (compute + media + delay + risk)`, with a range for every input.

1. **List real options**, including "do nothing yet" and the cheapest test. Each must be something a person could start.
2. **Fill the inputs** as low, likely and high, each with a claim. Low and high are the outer edges: the model never goes past them. If you are thinking of a bad case that happens one time in ten, the edge is lower than that. Go wider.
   - `grossProfit`: extra profit if it works, minus what would have happened anyway.
   - `probability`: the chance that it works. For a kind of thing you never did, look for how often others managed it.
   - `reuse`: 1 if it is used once. Up to 3 when a claim shows that such things were reused. A guess is not enough.
   - `compute`, `media`: money, and people's hours at a stated rate. These two are what the budget pays. A cost of zero is shown to the owner with the claim you cite for it, so cite the one that says why.
   - `weeklyDelayLoss` and `weeks`: what each week of waiting costs, and how many weeks until you know.
   - `riskProbability` and `riskLoss`: what could go wrong, and what it would cost.
3. **Unknown stays `unknown`.** The option goes on the "find out first" list. A guess is allowed as a `hypothesized` claim with a test, and it will show in the record behind the brief.
4. **Vetoes** are not costs. Breaking the law, an invented claim or contact without permission removes the option.
5. Run `gtm_bets`. Read the middle score, then the low one. If it reports a close call, do not argue about which is first. Learn the input it names. Give `costToLearn` for every wide input, or it can only go by size.

**Return:** the ranking with ranges, what gets funded and why, the close call, what is not scored and what is missing. Say which input you trust least.

Do not adjust inputs until the answer you like comes out. If you change one, log why.
