# The copy engine

This page explains how gtm-stack writes texts for customers: how you use it, what each part does and why it is built this way. [how-it-works.md](how-it-works.md) explains the rest of the suite. [copy-mapping.md](copy-mapping.md) shows what each part of pstack became here.

**Contents**

1. [What you do, and what it does](#1-what-you-do-and-what-it-does)
2. [The playbooks](#2-the-playbooks)
3. [The seven gates](#3-the-seven-gates)
4. [Who sees what](#4-who-sees-what)
5. [Voices](#5-voices)
6. [Kinds of text](#6-kinds-of-text)
7. [The lexicon](#7-the-lexicon)
8. [Your desk](#8-your-desk)
9. [Copy in a launch](#9-copy-in-a-launch)
10. [How it learns](#10-how-it-learns)
11. [The commands](#11-the-commands)
12. [Where everything is](#12-where-everything-is)
13. [What was measured](#13-what-was-measured)
14. [What it cannot do](#14-what-it-cannot-do)

## 1. What you do, and what it does

You do two things. Once, you set up a **book**: your facts with their sources, your customers' own words, and the places where your texts go. After that you visit your **desk**, one page in your browser where finished texts wait. For each one you approve a version, change it or turn it down, and then you copy it. You can also let the reviewer pick the best version of each.

Everything in between runs without you. You say, for example, "fill my desk from this week's threads and mails". Claude opens the skill `copy-mode`, which picks one playbook. From there a program runs the work. It builds every prompt, starts every model, checks every fact and keeps the record.

<img src="pictures/copy.png" width="504" alt="Your book and what people wrote go to a scout, which names what is worth a post or an answer. Each opening gets a plan with eight angles. Five of them are taken, and a sixth writer gets none. All six write alone. Seven gates check the drafts, and repair happens only while fewer than three have passed. What passed is ranked. On your desk you approve, change or turn down, or you let the reviewer pick. The approved texts wait in an outbox, and you post them yourself.">

For each opening, six writers write at the same time, each alone. Five get an angle each, and one finds a way in without help. When three drafts pass, the others are dropped and nobody repairs them. That is faster than repairing, and you choose between texts that differ in their idea and not only in their words.

Three rules hold for every job:

> Truth outranks voice, and voice outranks the rules of style.
> Two rounds of repair, then a person.
> Agents write, check and rank. You approve a version, or you let the reviewer pick one.

A text needs at least one fact with its source, and one phrase in your customers' own words. Without them the job does not start, and the program says what is missing. Where a fact is missing later on, the writers write around it.

**It posts nothing.** Approved texts wait in the `outbox`. You copy them from your desk and mark them as posted.

## 2. The playbooks

| You say something like | Playbook | You get |
| --- | --- | --- |
| "What should we post or answer this week? Write it." | `fill-desk` | Up to 20 texts on your desk, each in up to three versions |
| "Write a landing page for this." | `produce-asset` | One text on your desk, in up to three versions |
| "What words do our customers use?" | `mine-voice-of-customer` | Phrases, each with source, date and permission |
| "Show me some directions first." | `explore-angles` | Eight angles and no draft |
| "This page does not convert. Why?" | `diagnose-copy` | The first gate that the text fails, and nothing repaired |
| "Say the same, but better or shorter." | `rewrite` | New words for the same promise, and a list of what was dropped |
| "Give me a better headline." | `tune-element` | Candidates for one element, one change at a time |
| "Do our ad and our page say the same?" | `message-match` | Every place where promise, price, words or action change |
| "Get this ready for me to approve." | `submit-copy` | The text, its reasons, its evidence and what is open |
| "Is the new version really better?" | `blind-compare` | Your own verdict on twelve pairs, without knowing which is new |
| "Never use that phrase again." | `author-entry` | A tested proposal for a rule, a voice or a kind of text |
| "Three emails and a page for the same offer." | `campaign-set` | Several texts with one message, all on your desk |

`fill-desk` starts from two files, which [`book.md`](../skills/copy-mode/book.md) explains: the book, and the messages that people wrote. The scout is a model that names openings. The program keeps an opening only when its words stand in a message or in what a customer said. It drops an answer that would go somewhere else than under its message. What was written before or turned down does not come again, and your reasons for turning a text down go to the next scout.

The skills behind them are short: `message-architecture`, `draft-arena`, `hook-swarm`, `copy-interrogate`, `acceptance-first`, `slop-edit`, `style-rules`, `voice-capture` and `learn-from-edits`.

## 3. The seven gates

Each draft is judged in this order. What code can settle, code settles. The rest goes to two reviewer calls, one for meaning and one for wording, and to a cold reader who never saw the brief. A judge rules on what is in doubt. That includes a small thing that both reviewers marked, each without knowing of the other, and a term that the cold reader did not understand, because your readers may know it.

| Gate | Code checks | A reader asks |
| --- | --- | --- |
| Relevance | The action is there, and no other one | Would this reader care, at this moment? |
| Veracity | Each number, quotation, name and address stands in the request, or a sum of its facts gives it. So does each date and hour that is said of the product. | What is implied, borrowed or inflated? |
| Density | Repeated sentences, length | What is lost when this sentence goes? |
| Distinctiveness | Lines shared with competitors or with the samples of a voice | Could a competitor publish this line? |
| Voice | Clear breaks, such as a contraction in a voice that has none | Does the voice hold from start to end? |
| Clarity | Reading level, letters that nobody explains | What is offered, and what do I do next? |
| Slop | 32 patterns | The patterns that no rule can find |

Every finding quotes the text, names the defect, gives a severity and offers new words. A finding whose quote does not stand in the text is dropped. "No findings" is a valid answer. The writer then changes only the passages that were quoted, and the program puts them in, so that the rest cannot drift.

When no draft passed after two rounds, you get the one with the least wrong, and its findings with it. What you can do then depends on what it is:

- An invented quotation, person or address, a broken rule of the channel or a line copied from a sample has to be repaired. Nobody can set it aside. Where code only had a suspicion and a judge agreed with it, you can answer in writing.
- A figure that no fact gives needs a source. You name it on the desk, and it stays in the record of the job.
- A reviewer's doubt about truth needs your reason, which the record keeps as well.
- Everything else is taste, and there you decide.

**Figures.** A figure passes when a fact states it, or when a price for a size of business follows from the prices of the facts, such as $149 for 20 people. Any other figure waits for the judge. The judge can clear it with a sum, which the program works out again. A sum proves only what its numbers measure, so 30 days are no proof of 30 states. What a fact calls free costs $0, and the judge reads whether the text says it of the same thing. A made-up example, such as "Say the pool is $600 for 120 hours", passes when its results come out and the judge agrees that it promises nothing. In a text with headings, an example that says it is made up reaches to the end of its section, with its tables. What a sentence says about the product never counts as made up. A date or an hour in such a sentence needs a fact too, or a judge who sees that it only sets a scene.

**Quotations and people.** Words in quotation marks that nobody in the material said are refused. Quoted lines that only end with a name, a question that somebody seems to have asked, and a title in capitals can be a testimonial or a person, or neither, so the judge reads them. So can a message that the text tells the reader to send, such as "Text everyone else: "The job is filled.""

**Answers.** What a stranger wrote proves nothing about your product. An answer may use the numbers of the message that it goes under only where it speaks of the author, and the judge reads whether it does. In a sentence about the product they need a fact like any other number. What the scout suggests is kept apart from your facts for the same reason. A suggestion never reaches a writer when it names a person, an address or a saying that is not in your book, or a number that neither the book nor the message holds.

Names are found with a list of about 300 first names, so an unusual name can pass the code. The reviewer looks for people too. A phrase that a customer said in confidence is marked `internal only`. It may shape a text, and a draft that repeats it, or six of its words in a row, is refused. It proves nothing either, so a name or a number that stands only there needs another source.

## 4. Who sees what

Each role is a separate model call without tools. It gets only the text that the program hands it.

| Material | Scout | Writer | Reviewer | Cold reader | Judge | Ranker |
| --- | --- | --- | --- | --- | --- | --- |
| Brief and facts | facts | yes | yes | no | yes | yes |
| Criteria and the order of the parts | no | for repairs | yes | no | yes | yes |
| What people wrote | yes | only a message that it answers | the same | the same | the same | the same |
| Customers' words | yes | yes | yes | no | no | no |
| Tone and samples of the voice | no | yes | yes | no | no | no |
| Moves, taboos and counts of the voice | no | for repairs | yes | no | no | no |
| What competitors publish | no | no | yes | no | no | no |
| The list of slop patterns | no | **no** | yes | no | only the entry that a finding cites | no |
| What you took and passed over before | what you turned down | no | no | no | no | yes |

A writer who knows the list writes around it, and the text gets smooth and empty. So the writer never sees it. Two loaders with two types keep the halves of the lexicon apart, and a test plants a marker in every entry and looks for it in everything that a writer receives.

**A first draft gets a short request.** It holds what a good copywriter would ask for: the reader, the action, the facts, the customers' words, the tone and the length. The writers used to get the criteria, the order of the parts, a list of moves and some rhetorical devices as well. They ticked them off, and the texts sounded like it. In blind rankings by a model that knew nothing, one plain request won. Section 13 has the numbers. The full list still goes to the reviewers, and to the writer who repairs a text.

Your earlier choices reach only the ranker and the scout. If the writer read them, every text would slowly turn into the last one that you liked.

The writer is Claude, and the reviewer is Gemini when it is there. When both are of one family, the record calls the review weaker.

A text whose drafts all pass takes 20 calls, and the longest one 40. A job stops for good at 50, so one that goes wrong cannot spend on. A call that a model never answered does not count, so a job goes on once the model is back. When an answer cannot be used, the second try tells the model why. Up to 16 models run at the same time, fewer when they would leave you less than 2 GB of free memory, and never fewer than three. When Gemini is not installed, Claude reviews and no call is lost. When Gemini stays silent twice, Claude does the rest of that run. When it is interrupted, the same command goes on where it stopped and pays for nothing twice.

## 5. Voices

A voice is a set of traits: moves, limits, rhythm, kind of humor and what it never does. Twenty of them come with the suite. Each has at least five real samples with source, date, channel, audience and rights.

| Family | Voices |
| --- | --- |
| Authority | `factual-authority`, `reason-why`, `expert-explainer`, `public-service` |
| Warmth | `friendly-translator`, `accountable-human`, `kitchen-table-letter`, `peer-note` |
| Narrative | `story-lead`, `natural-speech` |
| Conviction | `deadpan-honesty`, `opinionated-builder`, `moral-clarity`, `imperative` |
| Wit | `dry-wit`, `self-aware-oddball`, `absurdist`, `cheeky-mascot` |
| Restraint | `crisp-technologist`, `luxury` |

**Learn traits, never copy lines. Store links and brief excerpts. Do not impersonate a real person or brand.** Profiles are named by trait. The repository holds links, counts and excerpts of at most 25 words, or 60 when the text is in the public domain or under an open licence. Fingerprints of each sample let the program catch a copied line without keeping the text.

`peer-note` is marked as incomplete, because its samples are stand-ins. A voice that is marked like this works in practice jobs only.

**Your own voice** is called `owner`. It is built with `voice-capture` from about twenty of your own texts. You read the profile and put it in with `adopt`. From then on it outranks every default. It stays in your private folder and never in this repository.

**One voice leads.** A second one may lend humor and attitude and nothing that can be counted. Two voices that contradict each other are refused.

Counting cannot confirm a voice. On short texts by four known authors, the best method that we tried named the right one 58% of the time, where luck gives 25%. So counts can only rule a voice out, and your ear confirms it.

**You confirm each voice once.** When a voice has written six texts, your desk shows twelve short passages, and half of them come from voices close to it. You mark the ones that sound like it. The voice counts as confirmed when luck would do as well in fewer than one of twenty tries. Until then your desk says that you have not confirmed it. A voice that changes is heard again.

## 6. Kinds of text

| Kind | For |
| --- | --- |
| `brand` | Being remembered |
| `direct-response` | An action now, with the full argument |
| `conversion-page` | A visitor who compares |
| `sales-email` | One person writing to one person |
| `seo-aeo` | A question that somebody searched for |
| `social` | A stranger who is scrolling |
| `product-microcopy` | Buttons, errors and empty screens |
| `narrative` | A true story with a turn |
| `answer` | One person who asked, in front of everybody who reads along |

The program chooses by channel, action and what the reader knows. A text that goes under somebody's message is always an `answer`: it helps first, works without the product, and says who is writing. Each kind has a worked example in `copy/examples/`, with the request, the plan, the drafts and what the review found. The products in them are made up, and so are their facts.

## 7. The lexicon

One file for each entry. The 18 in `generative/` are devices and exemplars. `hooks` gives one of them to each writer of headlines. Whole texts are written without them, because blind rankings put texts with a device last. The 32 in `diagnostic/` are defects that only reviewers see.

- Each entry holds a definition, an example, a counterexample and where it is allowed. A test checks that the example is caught and the counterexample is not.
- A permit names one voice, one channel or one kind of text, and how often. Without permits, a filter would delete the voices that you want: seven common slop rules hit eight of twenty lines by admired brands.
- An entry may block a text by itself only when it raises no false alarm on strong copy.
- Words that a customer really said are never slop.

## 8. Your desk

`desk` opens one page in your browser. Run it yourself, or tell an agent to open it for you. There is no key and no password: your click is the approval.

- **One text at a time.** You see why it is worth writing, the message that it answers, and up to three versions side by side, best first. The order is a proposal from a model, and it says nothing about truth.
- **Approve** a version with a click, or with the keys 1, 2 or 3. It is ready to post at once, and you can still approve another one. **Change** it, and the program checks your words in the background while you go on. Your taste wins. A new statement still needs proof. What you type stays when you look at another text first.
- **Checked again by itself.** When the brief, a voice or a check changed since the review, the program reviews the text once more before it counts as ready.
- **Still to fill in** names places such as `[trial link]`. Put the link into `action.link` and the name of the writer into `sender`, and the texts use them.
- **Turn it down** with X, and then a number for the reason. The next scout reads the reason.
- **What it rests on** shows the fact under each sentence, and every small doubt that is left.
- **Ready to post** lists what is approved, with a button to copy each text and one to say that you posted it. A text that still needs a proof is listed below them with the reason.

The page is served to your own computer only. Its address works once, for one browser, and no other site can send anything to it. It is gone when you close the desk.

What still stops a text is the truth, whoever took it: an invented quotation or person, or a figure without a source. Practice texts with made-up facts are never ready to post.

`pace` tells you how many minutes a text took you on average, and how often the first version was the one that you took. When that is no better than luck, the order is worth nothing, and you should know it.

### Let agents pick

You do not have to read every version. The reviewer that ranks the drafts can take its first one:

- **On the desk,** "Let the reviewer pick the rest" decides every text that you have not decided.
- **For a whole run,** add `--pick` to `fill`, `run` or `go`, or tell the agent to pick for you. `pick` does the same later.

The reviewer picks only what passed every gate. A text without such a version waits for you. The desk marks each pick, you can approve another version, and nobody learns your taste from a choice that you did not make.

## 9. Copy in a launch

The playbook `launch` does not use this engine. A writer of its own writes the whole package at once, because in blind comparisons its texts won. [The numbers](architecture.md#compared-with-a-plain-agent) are in the design document.

The older playbook `launch-records` uses it. `facts` prints the claims behind the offer, the words of customers and your decisions as the facts of a request. It leaves out guesses, and what a customer costs you. You do not choose there, so that nothing waits for you between your request and your signature. `marked` writes the version that the program ranked first, with its evidence after each sentence, or the one that you took on your desk. `gtm-drafter` saves it in the package without changing a word. The record behind the brief names the other versions. If you like one of them better, say so before you sign.

You do not approve such a text by itself, because your approval of the launch covers it. The four reviews of a launch still judge it, since they see the whole plan and the gates here see one brief. When they prove a mistake, the agent changes the words that the finding names, and the text is reviewed again.

## 10. How it learns

- What you take and what you pass over goes to the ranker, so that the order gets closer to your taste. It changes no writer and no check.
- `edits` shows what you changed in the drafts, sentence by sentence. A change that comes back becomes a proposal.
- `propose` tests it. A pattern has to catch what the linter misses today and leave strong copy alone. A device, and the tone of a voice, go to a blind comparison of twelve pairs on fresh drafts. A new device has to beat writing without one.
- You compare. Ten wins of twelve let a change in. Guessing reaches that in 1.9% of all tries.
- `prune` names the patterns that do nothing, so that the prompts stay short.

**Agents may not alter their own evaluators or approval gates.** The folder `copy/` is on the protected list. The hook refuses changes in it to an agent, and in the program files, channel rules and skills that it works with, unless your project is a checkout of this plugin and no launch is running. An agent can write a proposal, and only you can put it in.

## 11. The commands

Start each one with `node copy/cli.ts`, in the folder of your project. Add `--in <folder>` from anywhere else. In the skills, `copy <command>` stands for this.

| Command | What it does |
| --- | --- |
| `fill <book.json> [signals.json]` | Finds what is worth writing, and takes each text to your desk |
| `run <request.json ...>` | Takes one text to your desk, or several that share their facts |
| `start <request.json ...>` | Only makes the plan |
| `go <job ...>` | Goes on from a plan. `--angles 1,4,6` takes the angles that you picked. |
| `pick [job ...]` | Lets the reviewer take the best version of these jobs, or of every one that nobody has decided |
| `status [job]` | Shows one job, or all of them |
| `outbox` | Lists the texts that are ready to paste, as JSON, and says who took each one. `held` names the others and what keeps them back. |
| `pace` | Your minutes for each text, and how good the order was |
| `submission <job>` | Writes the text with its reasons and evidence to a file |
| `check <request.json> <text>` | Takes an existing text through the gates |
| `hooks <request.json> "<element>"` | Writes one element many times |
| `match <places.json>` | Compares advert, page and product |
| `mine <sources.json>` | Collects customers' words |
| `lint <file>` | Runs the patterns over any text |
| `facts <product>`, `marked <job>` | The way out of a launch package and back in |
| `edits`, `propose <proposal.json>`, `prune` | Learning |
| `voice collect`, `voice build` | Real samples and a new profile |
| `desk` | Opens everything that waits for you: voices to hear, texts to approve, texts to copy |
| **Yours alone** | |
| `compare <proposal>` | The twelve pairs |
| `adopt <profile.json>` | Puts the profile of your own voice in |

What a request holds is explained in [`request.md`](../skills/copy-mode/request.md), and a book in [`book.md`](../skills/copy-mode/book.md).

## 12. Where everything is

| Place | What is in it |
| --- | --- |
| `copy/kernel/` | Jobs, states, prompts for each role, the record. It knows nothing about style, and a test holds it to that. |
| `copy/gates/` | The exact checks, the linter and the questions to the readers |
| `copy/engine.ts` | The steps of a job |
| `copy/playbooks/` | The code behind the other playbooks |
| `copy/commands/`, `copy/cli.ts` | The commands |
| `copy/desk/` | The page, and the small server that shows it to you alone |
| `copy/taste.ts` | What you took before, for the ranker, and your pace |
| `copy/outbox.ts` | The texts that are ready to post. A program that posts would start here. None does. |
| `copy/submission.ts` | What you read before you decide |
| `copy/lexicon/` | The entries and their form |
| `copy/voices/` | The profiles and what builds them |
| `copy/styles/` | The nine kinds of text |
| `copy/examples/` | One worked example for each kind, and a practice book with messages |
| `copy/evals/` | Strong copy, weak copy and copy with planted defects |
| `copy-jobs/` in your project | One folder for each job. The program writes it, and nobody else does. Each record is sealed, so a changed or missing one is noticed. |

## 13. What was measured

All numbers are from 2026-12-24. Models wrote the test sets, apart from the samples of real copy, and the sets are small. The reviewers do not answer the same way twice, so the important sets ran three times. No row measures a person, because nobody has used the desk for real texts yet.

| Question | Result |
| --- | --- |
| Do the gates find defects? | 147 were planted in 21 texts, one for each gate in each text. Three reviews found 139, 140 and 142. The version before the desk found 131, 138 and 139. |
| Do they invent some? | On the 21 texts without a planted defect, the same three reviews raised 9, 7 and 7 serious findings. Two in each review are right, because one of those texts holds an open `[NEED PROOF]` gap. |
| Do they catch weak copy? | 21 of 21 weak texts that were written by hand failed at the gate they were written for |
| Can it tell a made-up example from a promise? | 8 of 8 examples passed, and 14 of 14 promises that look like one, such as "Imagine getting 12 hours back every week", were stopped. |
| Can it tell a question from a testimonial? | 4 of 4 plain questions in quotation marks passed, and 4 of 4 invented testimonials without plain marks were stopped. |
| Would a second review agree? | 24 drafts had passed before. In a new review, 18 of them had no serious finding. |
| One reviewer call or more? | In an earlier version, one call found 123 of the 147, two calls 136, and seven calls 142. Seven calls also raised 34 serious findings on the clean texts, and two calls raised 7. So there are two. |
| Does a short request make better first drafts than a long one? | Yes. A model that knew nothing ranked them blind, and the short request won 20 of 24 and 24 of 24 votes. On briefs that nobody had tuned it for, it won 10 of 12 and 9 of 12. |
| Are the texts better than those of the version before the desk? | Two models compared 14 pairs blind. One preferred the new text in 11.5 of them, where half a point means that it changed its mind when the order changed, and the other in 11. You have not compared them. |
| Does a request reach the right playbook? | 14 of 14 requests about copy reached it. The router started by itself for 13 of the 14. |
| Can code do it alone? | No. Before the reviewers were added, code found 7 of 38 defects in texts that it had not seen. |
| What does a batch take? | From the practice book, 15 of 15 texts reached the desk in 4.4 minutes, with 55 versions that passed every gate. It took 376 model calls, about 25 for each text, and $4.95 for the calls to Claude, about $0.33 for each text. Gemini reports no price. With little free memory, 18 texts took 18 minutes. |
| How often are you asked? | The version before stopped for you five times for each text. Now there is one sitting for all of them, with one click for each text, or none when the reviewer picks. `pace` measures your minutes from your first sitting on. |

You can repeat them with `node copy/evals/planted.ts run`, `node copy/evals/known.ts`, `node copy/evals/examples.ts` and `node copy/evals/alarms.ts`. All but the last call real models.

## 14. What it cannot do

- It cannot tell you that a text will sell. Only results can.
- It shows that a statement matches its source, and not that the source is right.
- It misses things. The reviewers found about 140 of 147 planted defects, and real defects can be harder. What they miss most is a sentence that could go.
- Whether it saves you a hundred times the work is not known. The stops went from five for each text to one sitting, but you still read each text, and that takes as long as it takes.
- The blind comparison shows what one person prefers.
- It writes English only. The patterns and the reading level are made for it.
- Separate processes stop leaks and shortcuts. They do not stop a hostile program that runs under your account.
