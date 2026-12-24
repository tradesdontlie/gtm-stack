---
name: correct
description: "Find mistakes that agents keep repeating in go-to-market work and make each one impossible."
disable-model-invocation: true
---

# Correct

An instruction that has to be repeated is a missing check.

1. **Find repeats.** Read the decision logs, reviewer findings, owner corrections and rejected drafts. Group them. A mistake counts once it happened twice.
2. **Fix each at the highest level that works:**
   1. Make it impossible: a required field, one source for the fact, one supported way.
   2. Refuse it: a validator rule or channel rule whose message says how to fix it.
   3. Test it: an evaluation case that fails when it happens.
   4. Write it down. Only for judgment. Nothing fails when someone skips it.
3. **Propose, do not merge.** Rules, schemas and judges are on the protected list. Write the change as `proposals/<id>.patch` in the project where you work, beside `launch/`. Its paths start at the plugin's own folder, two folders above this skill. Add the past mistake it would have caught, and proof that the change catches it and leaves good work alone. A person merges it in the plugin and signs the list again.
4. Changes to files that are not protected go through `learn` as a proposal with `work` as its kind of evidence, so that they are benchmarked.
5. Remove the instruction once the check exists.

**Return:** each repeated mistake with its evidence, the level chosen and why not a higher one, and the patches waiting for a person.

<!-- Adapted from pstack `correct` and `no-prose`, MIT, Copyright (c) 2026 Lauren Tan. -->
