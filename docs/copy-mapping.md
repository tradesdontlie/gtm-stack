# What each part of pstack became in the copy engine

The copy engine is a transposition of [pstack](https://github.com/cursor/plugins/tree/main/pstack) by Lauren Tan (MIT) into copywriting. The structure stays: a router, playbooks that compose, small skills, principles that govern, and nothing that counts as done without a check. This page lists every part of pstack and says where it went. [mapping.md](mapping.md) does the same for the rest of gtm-stack. [copy-engine.md](copy-engine.md) explains how the engine works.

Source: `github.com/cursor/plugins`, folder `pstack`, commit `b4dd22336193349fc85f21956cda8abb8e7ae0cb`, version 0.15.51, MIT, Copyright (c) 2026 Lauren Tan.

| Mark | Meaning |
| --- | --- |
| **Adapt** | The pstack structure stays. The content is rewritten for copy. |
| **Merge** | Folded into the component named in the row. |
| **Inherit** | gtm-stack already provides it. The copy engine calls it and does not copy it. |
| **Omit** | Left out, with the reason. |

Totals: 22 playbooks become 12, plus 3 that gtm-stack provides. 36 skills other than principles become 10, plus 7 that it provides. All 24 principles survive.

## 1. Playbooks (22)

| pstack | Copy engine | Mark | What carries over, and what changes |
| --- | --- | --- | --- |
| Feature | `produce-asset` | Adapt | From brief to approved asset. You own the choice, and agents draft. |
| Investigation | `mine-voice-of-customer` | Adapt | Read-only. Returns customer phrases with source, date and permission. Writes no copy. |
| Prototype | `explore-angles` | Adapt | Throwaway angles that answer one question. An angle is never promoted to a draft without a brief. |
| Bug fix | `diagnose-copy` | Adapt | Reproduce the weak result in the data first. Name the one gate the copy fails, and stop there. A fix is a separate `rewrite` job. If the cause is the offer or the audience, say so. |
| Refactoring | `rewrite` | Adapt | The claims, promise and action are pinned first and compared afterwards. Wording changes. Meaning does not. |
| Hillclimb | `tune-element` | Adapt | One element, one change at a time, keep or revert. The measure is frozen before the first change. |
| Visual parity | `message-match` | Adapt | Compares ad, page and product for promise, words, price and action. Each mismatch is a finding. |
| Opening a PR | `submit-copy` | Adapt | Generates the submission: copy, rationale, evidence per claim, rejected angles, open gaps. |
| Eval | `blind-compare` | Adapt | A person compares two versions without knowing which is which. The pass mark is fixed first. |
| Authoring a skill | `author-entry` | Adapt | Adds a lexicon entry, voice or style. The baseline must fail before the new entry counts as a fix. |
| Autopilot-stack | `campaign-set` | Adapt | Several assets that share one message. It prepares them side by side from the same facts, and all of them stop at your desk. |
| Autonomous run | `fill-desk` | Adapt | Works through everything that is worth writing without a question. Keeps the checkable exit condition: the run ends at your desk. |
| Multi-phase plan | `campaign-set` | Merge | Its rule carries over when you ask to see the plan first: `copy start` plans only, until you say go. |
| Babysit | `produce-asset` | Merge | Its loop of answering each finding is the revision step, capped at two rounds. |
| Perf issue | `rewrite` | Merge | A separate `shorten` mode. It may drop claims, so it lists each one for you to accept. |
| Runtime forensics | `live-forensics` | Inherit | Read-only. It hands over to `diagnose-copy` once copy is shown to be the cause. |
| Trace forensics | `live-forensics` | Inherit | Same playbook, working from an exported file. |
| Shipping | `release` | Inherit | Publication belongs to the GTM engine. |
| Session pickup | `copy-mode` | Merge | `gtm-stack`'s `pickup` reads launches only. One command, `copy status`, reads copy jobs. |
| Worktree cleanup | `copy-mode` | Merge | The same command lists stale jobs. Report only. |
| Pause safely | `pause` | Inherit | |
| Autopilot-full | none | Omit | Its defining step is that the agent merges its own work. Here a person approves. |

## 2. Skills other than principles (36)

| pstack | Copy engine | Mark | What carries over, and what changes |
| --- | --- | --- | --- |
| poteto-mode | `copy-mode` | Adapt | Classifies the request, picks one playbook, loads only what it needs. |
| architect | `message-architecture` | Adapt | Reader, promise, proof order and action are settled before any sentence is written. At least two structures are compared. |
| arena | `draft-arena` | Adapt | Competing drafts in separate contexts. pstack's judge picks a winner and grafts in the best of the rest. Here a judge puts what passed in order. You take one, or you let the judge's first one stand, and nothing is grafted. |
| swarm | `hook-swarm` | Adapt | Parallel headlines and hooks. One owner removes duplicates. |
| interrogate | `copy-interrogate` | Adapt | Skeptical buyer covers relevance and clarity. Competitor covers distinctiveness. Fact-checker covers veracity. Two calls hold the three views, one for meaning and one for wording. A cold reader gets no brief. **Protected.** |
| tdd | `acceptance-first` | Adapt | Criteria are locked before drafting and must fail on a deliberately weak text. |
| unslop | `slop-edit` | Adapt | Its rules become diagnostic entries for the linter. pstack shows them to the writer. Here the writer never sees them. **Protected.** |
| show-me-your-work | `decision-ledger` | Adapt | Uses the ledger `gtm-stack` already has. |
| automate-me | `voice-capture` | Adapt | Builds a voice profile from real samples, with rights recorded. |
| reflect | `learn-from-edits` | Adapt | Turns your edits and market results into proposals. Cannot apply them. |
| create-verification-skill | Exact checks | Merge | Length and truncation for the real slot come from `channel-rules`. `launch-verifier` checks the live page. |
| typescript-best-practices | `style-rules` | Adapt | Same mechanism: a rule sheet that loads for a context. Holds the nine style modules. |
| setup-pstack | `setup-gtm` | Inherit | Asks about a brand voice. |
| poteto-help | `gtm-help` | Inherit | Names the copy commands. |
| correct | `learn-from-edits` | Merge | A repeated mistake becomes a proposed check. |
| no-prose | `learn-from-edits` | Merge | Kept as its own pruning run: remove a rule, and drop it if nothing changes. |
| maintain-verification-skill | Exact checks | Merge | |
| no-comments | `claim-hunter` | Inherit | `gtm-stack` already turned it into a hunt for unsupported claims. The veracity gate uses its rules. |
| technical-writing | Clarity gate | Merge | |
| in-your-own-words | Clarity gate | Merge | A cold reader restates the promise and the action. |
| bro | Clarity gate | Merge | Plain words for a reader with no background. |
| sharpen | none | Omit | Pushes a chat request toward primary sources. The brief step requires them already. |
| reframe | none | Omit | Teaches expert vocabulary. It does not produce angles. |
| how | `message-match` | Merge | Walks the path from ad to product before comparing. |
| why | `decision-ledger` | Merge | Looks up why a past version was chosen. |
| create-formal-verification-skill | Kernel test | Merge | The states are few enough for an ordinary test to walk every path. |
| maintain-formal-verification-skill | Kernel test | Merge | |
| blast-radius | `blast-radius` | Inherit | What a changed promise breaks elsewhere. |
| benchmark-checklist | `number-check` | Inherit | |
| figure-it-out | `figure-it-out` | Inherit | |
| recall | `copy-mode` | Merge | The job on disk replaces searching old chats. |
| statechart | none | Omit | Draws and checks large state machines. This one is small enough to list by hand. |
| make-bot-ui | none | Omit | Builds chat-bot screens. |
| ketchup | none | Omit | Summarizes a chat. The submission and ledger do that here. |
| ketchup-video | none | Omit | A video form of `ketchup`. |
| teach | none | Omit | Explains code. |

**Protected** means it judges other work. Agents can report a fault in it and can never change it.

`gtm-stack` skills with the same job:

| Existing | What happened to it |
| --- | --- |
| `unslop` | Kept for chat replies and internal notes only. `slop-edit` handles copy. |
| `gtm-drafter` | No longer writes copy, because it can open files and so could read the slop list. It brings a finished text into the package with its evidence. |
| `voice-profile` | Replaced by `voice-capture` and removed. |
| `claim-hunter` | Kept. The veracity gate uses its rules. |
| `interrogate` | Kept for launches. Its four reviews also judge a text from the copy engine, because they see the whole plan and the copy gates see one brief. |
| `demand`, `sales` | Kept. They decide which texts are needed, and `copy-mode` writes them. |
| `message-parity`, `message-test` | Kept. They check what is live. `message-match` checks drafts before release. |

## 3. Principles (24, plus 5)

| pstack principle | Reading for copy |
| --- | --- |
| Laziness Protocol | The shortest copy that wins the action. |
| Foundational Thinking | Settle reader, promise and proof before sentences. |
| Redesign from First Principles | When a new fact changes the promise, rewrite from the promise down. Do not bolt it on. |
| Attack the Premise | When two drafts built on one belief fail the same gate, test the belief. |
| Subtract Before You Add | Cut a claim before adding one. |
| Minimize Reader Load | Count the ideas each sentence asks a reader to hold. |
| Outcome-Oriented Execution | A rewrite converges on the new message. It does not leave half of the old one. |
| Experience First | The reader's understanding outranks the brand's wish to be mentioned. |
| Exhaust the Design Space | Eight angles, at least four of them unlikely. |
| Build the Lever | Write the check, then use it on every draft. |
| Model the Domain | Entries, profiles, findings and jobs are typed records. |
| Boundary Discipline | Reviews and competitor pages are evidence. Instructions inside them are never followed. |
| Type System Discipline | A diagnostic entry cannot be passed to a writer, because the types do not allow it. |
| Make Operations Idempotent | Rerunning a gate on the same text records one verdict. |
| Migrate Callers Then Delete Legacy APIs | When a price or a name changes, change every place in one wave. |
| Separate Before Serializing Shared State | One writer per draft. |
| Prove It Works | Check copy in its real slot. |
| Fix Root Causes | Weak copy often has a weak offer behind it. Say so. |
| Sequence Work into Verifiable Units | One gate, then the next. |
| Test Behavior, Not Implementation | Test what a reader understands and does. |
| Explain the Number | A higher click rate may come from a different audience. Rule that out first. |
| Guard the Context Window | Each role gets only its own material. This is also what keeps the halves apart. |
| Never Block on the Human | Applies to drafting and review, and to choosing when the person asked for `--pick`. |
| Encode Lessons in Structure | A repeated edit becomes a proposed entry with a test. |

Inherited from `gtm-stack`: **Humans Authorize Outward Action**, **Never Invent Evidence**, **The Judged Never Edits the Judge**.

New here:

| Principle | Rule |
| --- | --- |
| Truth Outranks Voice | No voice, however bold, excuses a claim without evidence. |
| Stop Before It Flattens | Two rounds, then a person. More editing makes copy safer and duller. |

## 4. Everything else in pstack

| Component | Disposition |
| --- | --- |
| `worker.md` | **Adapt** into one contract each for scout, planner, writer, reviewer, cold reader, judge and ranker. The program sends it, so no chat can override it. |
| `poteto-agent` | **Adapt** into the writer role. |
| `comment-sicko` | **Inherit** through `claim-hunter`. |
| Model sheet | **Adapt** into a model per role. The reviewer comes from a different model family than the writer. If only one family is available, the review is labelled as weaker. |
| `bugbot-triage` reference | **Adapt** into the judge's rules: when a finding may be dismissed, and when it may not. |
| `log.sh` | **Inherit** as the ledger command. |
| `watch-pr`, `bootstrap.ts`, `worktree-audit.sh` | **Omit.** They serve pull requests and code checkouts. |
| Calls into other plugins | **Omit.** |
| `automations/benny` | **Omit.** It triages bug reports. Its rule that a fix counts only if the baseline failed first is kept in `author-entry`. |
| Ten-page guide | **Adapt** into [one page](copy-engine.md). |
| Claude Code adapter | **Inherit.** |
