# Models per role

`setup-gtm` proposes these. The owner changes this file, because it decides who may judge whom.

| Role | Model | Why |
| --- | --- | --- |
| Lead | The session's model | Owns decisions and synthesis |
| `gtm-researcher`, `gtm-drafter` | `claude-opus-5-6` | Work that needs judgment about evidence |
| `claim-hunter` | `claude-opus-5-6` | Reads closely |
| Writer, planner and judge of a copy job | `claude-opus-5-6`, set in `copy/kernel/ask.ts` | They get only the material of their role and no tools |
| Reviewer, first choice | A model from another vendor | Shares fewer blind spots with the author |
| Reviewer, fallback | A fresh Claude that did not write the work | Recorded as `reviewed-same-family`, which the brief shows as a weak point |

The reviewer commands are in `~/.gtm-stack/config.json`. Agents cannot write that folder. With no second vendor set up, every review is the weaker kind, and the brief says so.

<!-- Adapted from pstack `setup-pstack`, MIT, Copyright (c) 2026 Lauren Tan. -->
