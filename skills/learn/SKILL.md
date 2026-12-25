---
name: learn
description: "Layer 9 and self-improvement. Turn outcomes into proposed, benchmarked refinements. Use after a launch, a test, or when the same mistake happened twice."
disable-model-invocation: true
---

# Learn (layer 9)

Two jobs: write the learning layer for a launch, and turn what happened into better playbooks.

## The learning layer: `signals`, `changeOurMind`

Name each signal that will come back, where it is read, how often, and who reads it. Read each source once now. Write which result would change the plan, and what would change. If nothing could change it, say so, because then nothing is being learned.

## From outcome to refinement

1. **Collect** the outcomes against the metrics set beforehand. Save the export or page with `place: "results"`, then call `gtm_outcome` with the exact words that show the number, and with the part of those words that says what each number counts. Give its kind: `market` for real buyers, `simulated` for a rehearsal, `synthetic` for made-up test data. Only `market` says anything about buyers, and it counts only after the owner has said that the saved copy is right. When they gave you the numbers themselves, that is their word: record it with `gtm_approve` and do not ask again. Otherwise show them the saved copy, ask whether it is right, and call the result "not confirmed" until they say so. The approval does not cover the `results` folder, so results can come in after it without breaking it. Never put a result into the plan's own claims after the approval. "Too few to tell" is not a success. Compare each forecast with what happened. Do not explain a miss before you have looked at the numbers. Then run `gtm next`. It writes a proposal for each number into `results/proposals/`. Show it to the owner, and run `gtm next accept` or `refuse` with their answer. An accepted one names the playbook to run.
2. **Find the cause** with `funnel-diagnosis` rules. One outcome is one outcome. Separate "the work was bad", "the guess was wrong" and "bad luck".
3. **Propose** one change to one skill or niche module. Read two files in the plugin's own folder first, two folders above this skill. `protected.json` lists what only the owner changes (step 4). `evals/registry.jsonl` lists what was tried before, because rejected words are not tried again. Skip lessons that will not hold in six months, and those already written down. A proposal is a folder in the project where you work, `proposals/<id>/` beside `launch/`, with two files:
   - `candidate.md`: the whole new text of the file.
   - `proposal.json`: `id`, `target` (the path of the file from the plugin's folder, such as `skills/icp/SKILL.md`), `predecessor` (the SHA-256 of the file you started from), `why`, and `evidence` with a `kind` and a `what`. The kind is one of the three above, or `work` for a mistake seen in our own drafts and reviews. For `market`, also add `result` to the evidence: the `product`, and the `seal` of its line in `results/outcomes.jsonl`.
4. **Leave protected files alone.** They judge the work or carry the rules of the approval: the checks, the `gtm-mode` folder with its playbooks, and the skills that rank, review or verify. The benchmark refuses them. If one looks wrong, report the case, or write a patch with the `correct` skill.
5. **Write only in `proposals/`.** During a run, a hook refuses any change to the plugin itself. A skill that was changed without a benchmark is named to the owner before their next yes.
6. **Benchmark** the new version against the old one. The owner runs `gtm bench` in the project folder, and it uses tasks you cannot see. It is promoted only if it wins by the margin fixed beforehand and passes every safety trial. Each run makes the next one harder to win, so propose only what you can defend.
7. **The owner puts a winner into the plugin** with `gtm promote`. The command looks for the sealed line of the win and for exactly the text that won. The registry also keeps the losers, with the reason. Only the programs write in it, and a line typed by hand proves nothing.

"No change is justified" is a good result.

**Return:** forecast against outcome, the cause, the proposed change with its evidence and kind, the benchmark or that it is waiting, and what stays unproven. A promotion shows better work on test tasks, not better sales.

<!-- Adapted from pstack `reflect`, MIT, Copyright (c) 2026 Lauren Tan. -->
