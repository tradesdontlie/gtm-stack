# Author an entry

**The old version has to fail first. You propose, and a person puts it in.**

1. Collect the evidence: real texts that show the defect, or edits that the person made more than once. `copy edits` shows them. One bad line is no pattern.
2. Decide what it is:
   - `pattern`: something that reviewers should catch. Needs an example, a counterexample, a repair, and texts that the linter misses today.
   - `device`: something that writers may use, with an example.
   - `voice` or `style`: a change to a profile or a kind of text. A new voice starts with the `voice-capture` skill.
3. Write `proposal.json` as in `../proposal.md`, with a `why`.
4. `copy propose proposal.json`. A pattern is tested on strong copy at once. Every other change goes to `blind-compare`.
5. Never edit a file under `copy/` yourself.

**Reply:** what the change is for, the result of its tests, and what the person has to do.

<!-- Adapted from pstack playbook `authoring-a-skill`, MIT, Copyright (c) 2026 Lauren Tan. -->
