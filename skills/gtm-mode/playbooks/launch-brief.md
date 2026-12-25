# Launch brief

**You own the submission. A person owns the decision.** Every playbook that wants something published, sent or bought ends here.

1. Run `gtm_check`. If a gate is `fail`, `stale` or not started, go back. Do not explain it away in the brief. An open decision or an empty link is no reason to go back. A promise in a text belongs in `gtm_terms`, a link in a `{fill:...}`, and the brief lists both.
2. Prepare the exact actions: the final text, the channel, the target, the cost, the day and how to undo it.
3. Sort what is still open. Try each point yourself first. Read the help pages of the shop or tool, and any account you may read. What is left goes to one of two places:
   - **A question**, when nobody but the owner can find it out **and** the answer changes an action before or on its day. An example is whether another company agrees to the offer. It names those actions in `changes` and what you did in `tried`. It has a day and a way out, such as "Do not send the email", so that a missing answer stops one part and not everything. No question at all is normal.
   - **An assumption**, for all the rest, such as how many bought last year or how many people will open the email. Take the case that does the least harm when it is wrong. Say why, on which day somebody checks it, how, and what happens if it is wrong. The owner reads it and answers nothing.
4. Write the plan by day, for a person who carries it out with nothing else in hand. It starts today, not on launch day:
   - what they prepare and check first, such as the checkout, and by when they fill in the blanks;
   - whom they ask first. People who already use the product come before anyone else, and if nobody has paid yet, ask them whether they would before the launch;
   - each action, the days on which they count, and what they do next if it works, up to the last decision date in the metrics;
   - in `stopIf`, the result that ends the plan there;
   - in `hours`, the work it takes them. Compare the sum with the time the owner has. If it is too much, cut steps, and not the hours.
   A text may promise something that a checkout or another system has to keep. Then a step before the text goes out tries it, and says what to do when it fails. If the promise depends on another company, it is a question.
   Keep it to the steps that change something, often five to nine, each in one or two short sentences.
   Then run `gtm_propose` with the actions, the questions, the assumptions, the steps, the spend cap and an expiry date. Then run `gtm_brief`. The program writes the brief from the package. You never edit it by hand. If it reads badly, fix the records.
5. If you would advise something else than the package does, such as fewer readers for an email, change the package first. Your reply and the brief recommend the same thing.
6. Read the brief once as the person who decides: **Decision**, **New buyers**, **Find out first**, **Why**, **What only you can settle**, **The plan by day**, **How we will judge it**, **What we assume**, **Weak points you accept**, **What goes out**. The evidence and the reviews stand in the record beside it, for looking things up. Say each thing in one place only. If the list of links says that nobody opened an address, open it with `gtm_capture` and prepare the brief again.
7. Write "why" so that it takes a minute: the strongest reason, the strongest objection, and what was rejected. The objection also names what must exist before the first sale and was not seen, such as a working checkout or terms of service, and the day of the step that checks it. No hype and no history of the work.
8. **Ask, then stop.** Link the brief and ask for their yes, and in the same message for the words of every blank in `stillBlank`. Do not start the release before they answer.
9. **When they say yes,** in whatever words, call `gtm_approve` with those words and the blanks they filled. If they want something else, change it and prepare the brief again. A yes counts only for the brief that they had when they gave it, so never record one that they did not give.

**Reply:** in at most 200 words: the decision needed in one sentence, your recommendation, a question to answer first if there is one, the cost, the largest risk, the link to the brief, the blanks that only they can fill, and the question whether they agree. If `gtm_propose` returned `tellOwner`, say that in one line too.

<!-- Adapted from pstack playbook `opening-a-pr`, MIT, Copyright (c) 2026 Lauren Tan. -->
