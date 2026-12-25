---
name: gtm-help
description: "Explain what gtm-stack can do and what to type."
disable-model-invocation: true
---

# Help

Answer the question, then give the person a sentence they can send. Do not start the work.

| They want to | They type |
| --- | --- |
| Launch something | `/gtm-stack:gtm-mode launch <product> to <buyer>` |
| Understand a market | `/gtm-stack:gtm-mode what do <buyers> use today for <problem>?` |
| Know if anyone wants it | `/gtm-stack:gtm-mode test demand for <idea>` |
| Fix a drop | `/gtm-stack:gtm-mode signups fell since <date>, find out why` |
| Change the message | `/gtm-stack:gtm-mode reposition <product>` |
| Write one text | `/gtm-stack:copy-mode write a <page, email or post> for <product>` |
| Find out why a text does not work | `/gtm-stack:copy-mode why does this page not convert?` |
| Rank options | `/gtm-stack:gtm-mode which of these should we do first?` |
| Continue | `/gtm-stack:gtm-mode pick up <product>` |
| Set it up | `/gtm-stack:setup-gtm` |

**What people ask most**

- *Will it post something by itself?* No. It has no code for that. It prepares, and you say yes in the chat. Before each tool that posts, sends or pays, Claude Code asks you.
- *What do I have to do for a launch?* Two things. You ask for it, and you say yes. Nothing in between waits for you.
- *Who picks the wording?* In a launch a writer of its own does, and you say yes to the whole plan. If you want other words, say so first. For single texts up to three versions wait on your desk, best first. You pick, or you let the reviewer pick.
- *How do I approve?* Say yes in the chat, in your own words. There is no key, no password and no command. Then the finished texts lie in `texts/<product>/`.
- *What happens after the launch?* Give the agent the numbers. It compares them with the plan and proposes what to do. You say yes or no.
- *Why does it say `unknown`?* Because nobody could show a source. Give it the fact, or let it test it.
- *Why is a gate closed?* Ask for `gtm_check`. It names the rule and what fixes it.
- *The `gtm` tools are missing.* Run `/mcp` and look for `gtm`. It needs Node 22.18 or newer on the path. A session started with `--strict-mcp-config` switches it off.
- *It costs too much.* Ask for a single playbook instead of a launch, fewer research slices, or one review at the end instead of one per layer.

Read the file you point to before you quote it.

<!-- Adapted from pstack `poteto-help`, MIT, Copyright (c) 2026 Lauren Tan. -->
