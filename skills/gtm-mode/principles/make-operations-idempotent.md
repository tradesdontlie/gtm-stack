# Make Operations Idempotent

Repeating a step must not repeat its effect. No buyer is contacted twice because a run crashed.

- Work from what exists now, not from what the last run meant to do. Read the state, compare, do only the difference.
- Give each outward action a stable ID, and check the receipt before doing it again.
- An unclear result, such as a timeout after "send", counts as possibly sent. A person looks before any retry.

The test: what happens if this runs twice, or stopped halfway?

<!-- Adapted from pstack `principle-make-operations-idempotent`, MIT, Copyright (c) 2026 Lauren Tan. -->
