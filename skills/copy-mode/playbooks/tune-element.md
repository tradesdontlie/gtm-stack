# Tune an element

**One element, one change at a time, and the measure is fixed first.**

1. Name the element, the number that should move, and the size of change that would matter. Write that down before you see a new version. Run the `success-first` skill when the test is live.
2. Run the `hook-swarm` skill for the element.
3. The person picks one candidate, or none. "The current one stays" is a result.
4. Change that element and nothing else. When people see it live, run the test as in the host's `message-test` playbook.
5. Keep the change only when it wins by the size set in step 1. Otherwise put the old one back.
6. Write the result down with the `decision-ledger` skill, losses too. After three losses in a row, stop and look at the promise.

**Reply:** the element, old and new words, the result against the mark, and keep or revert.

<!-- Adapted from pstack playbook `hillclimb`, MIT, Copyright (c) 2026 Lauren Tan. -->
