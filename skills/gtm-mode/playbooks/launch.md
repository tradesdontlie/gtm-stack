# Launch

**A writer of its own writes the whole package, the program proves it, you repair it, and the owner says yes.** The owner asks once and says yes once, so nothing in between waits for them. The result is a plan that a person can say yes to, or the exact reasons why not yet.

`gtm_go` has started the package, saved the owner's files and shown them to you.

1. **Write** with `gtm_write`. Give it the owner's request word for word, and every fact about the product that they told you. It takes about eight minutes. Do nothing else meanwhile, no search and no draft. The answer names the files. In the folder `plan` are a brief of one page for the owner, the texts that the first buyers meet, and one file with every sum and source. The writer chose their names, so keep them. What it made for the owner besides, such as a script, is in the folder `extras`.
2. **Repair.** Read the files, then go through the points, at most twelve, the worst first. Change every point that is right, in every place where its words or its number stand. Give the wrong ones back in one call of `gtm_check`, each with a reason. **A repair replaces words or cuts them.** It adds no condition, no plan B and no new message, so no text gets longer, except by a line that the law asks for. Keep the writer's words everywhere else. A page that needs a login or a script, and a PDF, shows the program nothing, so name another page or say in the text that it is your estimate. The second round reads only what changed. The third is the last.
3. **Propose** with `gtm_propose`: the actions with their day, each with its text as `asset` (the name of the file without its ending, in small letters with hyphens) and, when a file holds several messages, the heading of its message as `part`, the spend cap, the end date within 90 days, and in `numbers` the numbers that decide, as they stand in the brief. If it refuses, do what it says.
4. **Ask, then stop.** Link the brief, and ask in one message for their yes and for the words of every blank in `stillBlank`. Publish, send and buy nothing.
5. **When they say yes,** in whatever words, call `gtm_approve` with those words and the blanks they filled, and link the finished texts. If they want something else, change it and propose again. Never record a yes that they did not give for this brief.

A blank that the owner fills once, such as `[postal address]` or `[signup link]`, becomes `{fill:postal address}` in every text, so that they are asked for it once. One that changes with each reader, such as `[first name]`, stays. Everything a buyer will read or hear has to be true on the day it goes out.

When the owner wants something else in a package that is already written, change the files yourself and call `gtm_check`. If the brief says that the launch should not happen, that is a finished job too: propose the smaller step that would show more, or stop and say why.

**Reply:** what the owner decides, in one sentence. The strongest reason for it and against it, what is not proven, the link to the brief, the blanks that only they can fill, and the question whether they agree. If `gtm_propose` returned `tellOwner`, say that in one line too.
