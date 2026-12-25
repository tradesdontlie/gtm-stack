---
name: slop-edit
description: "Find the marks of careless and machine-written copy in any customer-facing text. Use on a text that was not made by a copy job. Replies and internal notes go through unslop."
disable-model-invocation: true
---

# Slop edit

1. `copy lint text.md --voice dry-wit --channel email`. It prints each passage, the pattern and the repair.
2. "allowed" means that the pattern is a signature move of this voice. Leave it.
3. Words that a customer said are theirs. Leave them.
4. Repair one passage at a time, with the reason of the text in mind. A sentence that only avoids a pattern is still empty.
5. Run it again. Stop after two rounds, because copy that is polished further gets safer and duller.

The linter finds what a pattern can find. `copy check` adds a reader.

Do not paste its output into a request or into a brief for a writer. A writer who knows the list writes around it.

<!-- Adapted from pstack `unslop`, MIT, Copyright (c) 2026 Lauren Tan. -->
