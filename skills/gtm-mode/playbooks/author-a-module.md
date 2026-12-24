# Author a module

**You own the instructions, and the owner puts them in place.** For a new niche module, or a change to a skill that is not on the protected list. During a run, write only in `proposals/` in the project, beside `launch/`.

1. Name the failure this fixes, with an example from a real run. No example means no change.
2. **Run the task without it first.** If the result is already good, stop.
3. A **niche module** is `niches/<id>/module.md` plus `rules.json`. The module holds the buyer words, usual alternatives, where buyers gather, buying seasons and common objections, each with a source and a date. `rules.json` holds legal and channel rules, and a short list of `words` that show that a package belongs to this niche. Write both in `proposals/<id>/`. There is no old version to compare a new module with, so the owner reads it, copies it to `niches/` in the plugin and signs the protected list again.
4. Keep the core free of niche words. If the core needs a change to fit this niche, the change must help other niches too.
5. Write the shortest text that fixes the failure. Say what to do and why. Remove what it replaces.
6. **Run the task again** in a fresh agent that has not seen this conversation. Compare blind. A change to a skill then goes through the `learn` skill, where a benchmark decides.

**Reply:** the failure, the change, before and after, the cost in length, and whether it earned its place.

<!-- Adapted from pstack playbook `authoring-a-skill`, MIT, Copyright (c) 2026 Lauren Tan. -->
