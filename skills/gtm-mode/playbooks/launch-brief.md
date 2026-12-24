# Launch brief

**You own the submission. A person owns the decision.** Every playbook that wants something published, sent or bought ends here.

1. Run `gtm_check`. If a gate is `fail`, `stale` or not started, go back. Do not explain it away in the brief. An open decision of the owner or an empty link is no reason to go back: it belongs in `gtm_terms` or in a `{fill:...}`, and the brief lists it.
2. Prepare the exact actions: the final text, the channel, the target, the cost, the time and how to undo it.
3. Write the questions, for `questions`. They are the few facts that only the owner can find out and that could make a promise false or the result worthless, such as whether the shop can keep the old price for current customers. Ask the most important one first, and at most five. Each one has a day and a way out, such as "Do not send the email", so that a missing answer stops one part and not everything. If it decides whether to sign at all, its day comes before the day of signing.
4. Write the plan by day, for a person who carries it out with nothing else in hand. It starts today, not on launch day:
   - what they prepare and check first, such as the checkout, and by when they fill in the blanks;
   - whom they ask first. People who already use the product come before anyone else, and if nobody has paid yet, ask them whether they would before the launch;
   - each action, the days on which they count, and what they do next if it works, up to the last decision date in the metrics;
   - in `stopIf`, the result that ends the plan there;
   - in `hours`, the work it takes them. Compare the sum with the time the owner has. If it is too much, cut steps, and not the hours.
   A text may promise something that a system, a checkout or another company has to keep. Then a question asks about that promise, with a day before the text goes out, and its way out holds the text back.
   Keep it to the steps that change something, often five to nine, each in one or two short sentences.
   Then run `gtm_propose` with the actions, the steps, the spend cap and an expiry date. Then run `gtm_brief`. The program writes the brief from the package. You never edit it by hand. If it reads badly, fix the records.
5. If you would advise something else than the package does, such as fewer readers for an email, change the package first. Your reply and the brief recommend the same thing.
6. Read the brief once as the person who signs: **Decision**, **Find out first**, **Why**, **What only you can settle**, **The plan by day**, **How we will judge it**, **Weak points you accept**, **What goes out**. The evidence and the reviews stand in the record beside it, for looking things up. Say each thing in one place only. If the list of links says that nobody opened an address, open it with `gtm_capture` and prepare the brief again.
7. Write "why" so that it takes a minute: the strongest reason, the strongest objection, and what was rejected. The objection also names what must exist before the first sale and was not seen, such as a working checkout or terms of service, with the `{term:id}` that asks for it. No hype and no history of the work.
8. **Stop.** Do not sign, do not ask for the passphrase, and do not start the release.

**Reply:** in at most 200 words: the decision needed in one sentence, your recommendation, the questions to answer first, the cost, the largest risk, and the command from `gtm_propose` that prints the brief. That command also shows the owner how to sign. Never write a signing command yourself.

<!-- Adapted from pstack playbook `opening-a-pr`, MIT, Copyright (c) 2026 Lauren Tan. -->
