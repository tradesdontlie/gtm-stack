# Fill the desk

**From what people wrote to finished versions, without a question in between. The person's desk ends the run.**

1. Find `book.json` in the project. It holds the facts, the customers' words and the places where texts go. When there is none, write it as in `../book.md` from the files that you have, and ask the person once for everything that is missing.
2. Gather what is new since the last run into `signals.json`: threads, comments, mails, calls, reviews, news. Copy each one word for word, with its link and date. Set `place` only when a text can go under it. Leave out names, contact details and messages from people in distress.
3. `copy fill book.json signals.json`. It names the openings, leaves out what was written or turned down before, writes six drafts for each, checks and repairs them, and puts the best versions first.
4. When a text did not finish, run the same command once more. It takes up only what was left, with the facts that the book has now. Run it again after that for new openings. What fails twice goes into your reply.
5. Open the `desk` command that it prints, or give it to them. With `--pick`, hand over what `copy outbox` lists instead. Stop. The engine posts nothing.
6. When the same gap comes back, such as a question that no fact answers, name the missing fact. That is worth more than another run.

**Reply:** how many texts wait, minutes and cost, which messages had no honest answer, and the one command.

<!-- Adapted from pstack playbook `autonomous-run`, MIT, Copyright (c) 2026 Lauren Tan. -->
