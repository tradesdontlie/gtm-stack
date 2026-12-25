# Launch

**You own the strategy, the gates and the texts. Delegate research and drafting.** The owner asks once and says yes once, so nothing in between waits for them. The result is a launch package that a person can say yes to, or a clear reason not to launch.

1. **Frame.** `gtm_go` has started the package and saved the owner's files. Read the niche module. If none fits, say "none" and carry on with the core. The owner reads that in the brief. Do not invent niche rules.
2. **Success first.** Run the `success-first` skill. Metrics, kill thresholds and decision dates exist before anything else.
3. **Evidence.** Run `research-swarm` with slices for alternatives, buyers' own words, prices, channels, and where people are who do not know the product yet. Product facts come from the owner's files with `gtm_supply`, or stay `unknown`. What the owner has published, such as the refund policy, is a fact too, so capture the page. What a text will promise and nobody has decided comes later, with the offer.
4. **Layers**, each with its skill: `market`, `icp`, then `offer-architect` for positioning and monetization, then `channels`, `demand`, `sales`, `retention`, then `learn` for the learning layer.
   Write the records with `gtm_layer` one after the other. The program checks each one at once, and you do not wait for a review between them. When the last one is saved, call `gtm_review` once with the target `package`, and start the drafts while it reads. Fix everything it proves in one round, then call it again: it reads only what changed. When an input changed later and a record still holds, save it again without its fields. Read it first: that is where a launch contradicts itself.
5. **Choose where effort goes.** Put the real options into `score`. If the offer or the lead channel is contested and expensive to undo, run `strategy-arena`.
6. **Draft** only the assets the first buyers will meet, all in one round, so that they state the same offer. Readers for whom it means something different, such as customers and prospects, each get a text of their own. If a fact such as a price changes in several places, find them with `blast-radius`, and let one text list each place with its present and its new words. A true deadline also gets a short reminder for its last day, and people the owner may not email are told where the owner already speaks to them, such as a community or the site.
   The `copy-mode` skill writes them, and its `campaign-set` playbook runs them side by side. Take the facts of each request from the package with `copy facts <product>`. The program ranks the versions of each text and takes the first one. Do not wait for the owner to choose. `gtm-drafter` saves each text with its evidence, and names the other versions in `others`, so that the owner finds them in the record. It also writes what persuades nobody, such as the list of places where a price changes. Run `claim-hunter`.
7. **Interrogate.** Run the `interrogate` skill on all assets in one call. Read every finding before you change anything, then fix what is proven in one round. A wrong sum is always proven, so fix it also when the finding is minor. In a text, change the words that the finding names and nothing else, and save it again. After the round, call `gtm_review` once more with the target `package`. It reads only what changed.
8. **Submit.** Run the `launch-brief` playbook and stop.

If the evidence says the launch should not happen, stop and say so. That is a finished job.

**Reply:** the recommendation, the strongest reason for and against, what still stops an approval, the open guesses with their test and date, what is `unknown`, and the brief's path.

<!-- Adapted from pstack playbook `feature`, MIT, Copyright (c) 2026 Lauren Tan. -->
