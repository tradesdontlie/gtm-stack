# Campaign set

**One message, several texts, one visit to the desk.**

1. Write the message in one sentence, and list the texts: channel, moment, job of each one. Each text has its own action. Cut the ones that repeat another.
2. Write one request for each, as in `../request.md`. They share the same facts with the same IDs.
3. `copy run a.json b.json c.json`. It refuses facts that contradict one another, and takes all of them to the desk side by side.
4. Open the `desk` command that it prints, or give it to them. This is the end of the run.
5. When all are chosen, follow `message-match` across them.

## In a launch

For the playbook `launch-records`. The owner asked once and approves the whole package once, so no text waits on the desk. This comes in place of steps 4 and 5:

1. `copy marked <job>` for each text. It writes the version that the program ranked first, with its evidence after each sentence, and names the others.
2. Read all the texts across, as in `message-match`. They state one offer in the same words.
3. Hand each one to `gtm-drafter`, with the first sentence of every other version. The reviews of the launch follow.

When no version of a text passed, leave the text out and say so.

**Reply:** the message, the list of texts with what each one is for, the state of each, and the one command. In a launch, no command.

<!-- Adapted from pstack playbooks `autopilot-stack` and `multi-phase-plan`, MIT, Copyright (c) 2026 Lauren Tan. -->
