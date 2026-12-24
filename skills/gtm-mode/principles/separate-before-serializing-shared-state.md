# Separate Before Serializing Shared State

When several workers might write the same record, first ask whether they need to share it. Usually each is publishing its own facts.

- Give each worker its own output. One owner merges.
- If one shared record is a real need, one writer owns it and the others hand over their part.
- "Please do not edit the same file" is not a safeguard.

<!-- Adapted from pstack `principle-separate-before-serializing-shared-state`, MIT, Copyright (c) 2026 Lauren Tan. -->
