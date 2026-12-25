---
name: acceptance-first
description: "Fix what a good text has to do before anyone writes it, and prove that a weak text fails. Use at the start of every copy job."
disable-model-invocation: true
---

# Acceptance first

A criterion is a yes-or-no question about what the text does for the reader. It says nothing about style.

- Good: "Can a reader who has never heard of us say what happens after they sign up?"
- Bad: "Is it engaging?" Nobody can check that.

`copy start` writes three to five and tests each one on a weak text that fits any product. A criterion that the weak text meets tells nobody anything, so it is dropped.

Ask the person two things: which question is missing, and which one would they not care about?

**The criteria are locked once drafting starts.** Changing them later means a new job, `copy start request.json --from <job>`, that takes over no draft. Criteria written after the draft only describe the draft.

<!-- Adapted from pstack `tdd`, MIT, Copyright (c) 2026 Lauren Tan. -->
