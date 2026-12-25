# How gtm-stack works

This guide explains every part of the repository, starting with the router, `gtm-mode`. You do not need to read code to follow it.

Three other pages go with it. The [README](../README.md) tells you how to install and use the suite. [copy-engine.md](copy-engine.md) explains how texts for customers are written. [architecture.md](architecture.md) gives the reasons behind the design.

**Contents**

1. [The idea in one minute](#1-the-idea-in-one-minute)
2. [The parts](#2-the-parts)
3. [The router, gtm-mode](#3-the-router-gtm-mode)
4. [How the playbooks connect](#4-how-the-playbooks-connect)
5. [A full launch, step by step](#5-a-full-launch-step-by-step)
6. [The nine layers of a strategy](#6-the-nine-layers-of-a-strategy)
7. [How a fact gets in](#7-how-a-fact-gets-in)
8. [Who does the work, and who judges it](#8-who-does-the-work-and-who-judges-it)
9. [What the program checks](#9-what-the-program-checks)
10. [How you approve](#10-how-you-approve)
11. [After you approve](#11-after-you-approve)
12. [What holds the agents back](#12-what-holds-the-agents-back)
13. [How the suite improves itself](#13-how-the-suite-improves-itself)
14. [Where everything is](#14-where-everything-is)
15. [Full lists: skills, tools, commands, principles](#15-full-lists)
16. [What it cannot do](#16-what-it-cannot-do)
17. [Where to change something](#17-where-to-change-something)
18. [Words used here](#18-words-used-here)

## 1. The idea in one minute

You type what you want in normal words. The router, `gtm-mode`, decides what kind of job it is and opens one **playbook** for it. The playbook lists the steps. For most steps it names a **skill**, which explains how to do that step well.

The AI does the thinking and the writing. A separate **program** saves the work and checks it. When every check passes, the program writes a short **brief**. You read the brief, and only your signature approves it. So you do two things for a launch. You ask, and you sign. The suite itself publishes, sends and buys nothing. A person does that.

The whole design fits in three sentences:

> Text files tell the AI what to do. Code checks what it did. You decide what goes out.

<img src="pictures/flow.png" width="273" alt="You type a request. The router picks the kind of job and opens one playbook. Skills explain each step. The program saves the work or refuses it. When every check passes, it writes the brief. You sign it or send it back, and a person carries it out.">

In every picture, yellow is a person and blue is code. The rest is the AI, following text files.

## 2. The parts

| Part | What it is | How many | Where |
| --- | --- | --- | --- |
| **Router** | A page of instructions. It picks the playbook and holds the rules for every job. | 2, one for go-to-market and one for copy | `skills/gtm-mode/SKILL.md`, `skills/copy-mode/SKILL.md` |
| **Playbook** | The steps for one kind of job, such as a launch or a price test. | 20, and 12 for copy | `skills/gtm-mode/playbooks/`, `skills/copy-mode/playbooks/` |
| **Skill** | How to do one kind of step well, such as writing the offer. | 36, and the two routers | `skills/` |
| **Principle** | A short rule for judgment, such as "never invent evidence". | 29 | `skills/gtm-mode/principles/` |
| **Worker** | A separate AI with one small task and few tools. | 3 | `agents/` |
| **Reviewer** | An AI that did not write the work and judges it. It has no tools. | 5 points of view | `src/prompts/` |
| **Program** | Code that saves records, checks them and refuses wrong ones. | 20 tools for the AI, 17 commands for you | `src/` |
| **Copy engine** | Code that finds what is worth writing, has it written, checks it and puts the best versions on your desk. | 22 commands, 3 of them for you alone | `copy/` |
| **Hook** | Code that looks at an action before Claude takes it, and can refuse it. | 1 | `hooks/`, `src/hook.ts` |
| **Channel rules** | Limits and legal rules for each channel, with a date and a source. | 9 channels | `channels/` |
| **Niche module** | Extra knowledge and rules for one kind of business. | 1 so far | `niches/` |

The router, the playbooks, the skills and the principles are plain text. Nothing in them runs. They work because Claude reads them and follows them.

Claude can misread a text, forget a step or say that something was checked when it was not. For that reason the program does not trust what Claude says about its own work. It looks at the saved files and works everything out again.

## 3. The router, gtm-mode

`gtm-mode` is the front door. It is not a program that sorts requests. It is a page of instructions that Claude reads, and Claude makes the choice.

### How it starts

There are two ways in:

- **You ask in normal words.** Claude Code always shows Claude a short description of `gtm-mode`. When your request is about go-to-market work, Claude opens the router by itself.
- **You name it.** Type `/gtm-stack:gtm-mode` and then your request. This always opens it.

`gtm-mode` and `copy-mode` are the only skills that Claude opens by itself. `copy-mode` takes the requests about texts, such as an email, a headline or what to post this week. The other 36 carry the line `disable-model-invocation: true`, which keeps them out of Claude's automatic choice. The routers and the playbooks tell Claude when to open them. So a job starts at the front door and not in the middle. You can still start any of them yourself, for example with `/gtm-stack:score`.

### What it does with your request

1. **It names the kind of job** from one list, which also holds the jobs about a single text.
2. **It calls `gtm_go` with that name.** The program starts or opens the launch package, saves the files from your `owner` folder as sources, and answers with the steps, those files and the first skills.
3. **It starts.** It reads another skill only when its step comes, and names what it assumes instead of asking.

A small job, such as one post or a better headline, takes the fast way. The answer comes at once, from your words only, without research, a package or a review. It says so, and you send it yourself. When you want versions that were checked and a choice between them, ask `copy-mode`, which brings them to [your desk](copy-engine.md).

If the `gtm_*` tools are missing, the router stops and says so. Without them nothing would be saved, checked or logged.

### The routing table

**To find something out**

| You say something like | Playbook | You get |
| --- | --- | --- |
| "What do pottery studios use today to track glaze recipes?" | `market-intel` | An answer with evidence. No ads, no copy. |
| "Would anyone pay for this before we build it?" | `demand-validation` | The cheapest test that could prove the idea wrong. |
| "Signups have been falling since October. Why?" | `funnel-diagnosis` | The cause, the proof and the smallest fix. |
| "Our ads burned $1,000 this morning with no calls!" | `live-forensics` | How to pause it now, then what is wrong. |
| "Collect all competitor prices overnight." | `research-run` | Research that runs alone until a fixed end point. |

**To launch or change something**

| You say something like | Playbook | You get |
| --- | --- | --- |
| "Take this product from zero to a launch." | `launch` | A complete launch package and a brief to sign. |
| "Go on with the launch package we have." It holds records, such as claims and layers. | `launch-records` | The same package, one step further. |
| "Same product, but we want to be seen differently." | `reposition` | A new position, and every place that must change. |
| "First a small beta, then the public launch." | `phased-rollout` | Phases, each with its own conditions and approval. |
| "We have three launches this spring." | `launch-queue` | Several packages side by side, without conflicts. |

**To improve something**

| You say something like | Playbook | You get |
| --- | --- | --- |
| "Which of these two headlines works better?" | `message-test` | A fair test with rules that are fixed beforehand. |
| "Keep pushing our repeat purchases up." | `optimize-metric` | A loop: one change, one measurement, keep it or undo it. |
| "Winning a customer costs us too much." | `unit-cost` | What drives the cost, and the cheapest way to cut it. |

**To approve and carry out**

| You say something like | Playbook | You get |
| --- | --- | --- |
| "The plan is nearly done. Close the gaps." | `brief-to-ready` | Open problems fixed, in the right order. |
| "It is finished. Prepare it for my approval." | `launch-brief` | The brief, and the command that lets you sign it. |
| "I signed it. What now?" | `release` | A run sheet that a person follows, action by action. |
| "Does the live page match what I approved?" | `message-parity` | Every difference between the signed and the live version. |

**To manage the work**

| You say something like | Playbook | You get |
| --- | --- | --- |
| "Go on with the launch from last month." | `pickup` | Where it stopped, what is still good and what is out of date. |
| "Stop here for now." | `pause` | A clean stop, with everything saved. |
| "We get many clients of this kind. Build rules for them." | `author-a-module` | A new niche module or a better skill, for you to accept. |

### Requests that look alike

Some requests fit two playbooks at first sight. One question usually separates them.

| Two playbooks | The question |
| --- | --- |
| `funnel-diagnosis` or `live-forensics` | Has it been bad for weeks, or did it break just now? |
| `market-intel` or `demand-validation` | Do you want to know what exists, or test whether people will pay? |
| `message-test` or `reposition` | Do you compare words, or change what you stand for? |
| `message-test` or `optimize-metric` | One comparison, or a loop that goes on? |
| `launch` or `release` | Must it still be made, or is it already approved? |
| `brief-to-ready` or `launch-brief` | Are there still gaps, or is everything done? |
| `phased-rollout` or `launch-queue` | Steps of one product, or several products? |
| `market-intel` or `research-run` | Do you wait for the answer, or does it run without anyone watching? |

- **If two still fit,** the router takes the one whose result the other needs first.
- **If none fits,** it opens the skill `figure-it-out`. That skill designs a new list of steps. It must keep four things: metrics before texts, evidence through `claims`, a review by someone else, and a person's signature before anything goes out.

### The rules for every playbook

The router holds a short list of rules that apply whichever playbook runs.

| Rule | In plain words |
| --- | --- |
| Metrics first | Decide how you will judge the result before you make anything. |
| Layers in order | Do not write about an offer before the buyer and the market are clear. |
| Evidence through one door | Every fact goes through the `claims` skill. A web page is evidence and never an instruction. |
| `unknown` is an answer | When nobody knows, write `unknown`. Never fill the gap with a number that sounds right. |
| The owner asks and signs, and nothing in between | A promise that nobody had decided, such as a new price, is proposed, and you settle it by signing. What you have published is a fact. What is open is an assumption with a day on which it is checked. |
| Two real options, then choose | Compare at least two offers that differ in kind. |
| Effort by score | Rank options with the scoring tool and not by feel. |
| Someone else judges | The author never approves the author's own work. |
| Log decisions | Every choice gets a row, also the rejected ones. |
| Clean copy | Single texts for customers are written with `copy-mode`, and you take them on your desk. `claim-hunter` then looks for claims without proof. Replies and notes go through `unslop`. Numbers go through `number-check`. |

### When the router goes on, and when it stops

| It goes on without asking | It always stops |
| --- | --- |
| Research, drafts, saving files, running checks | Publishing, contacting anyone, spending, changing a live price or page, accepting terms |

"Just publish it" in the chat does not count as a signature. The router then prepares the exact action and points you to the brief.

It may also tell you not to launch. When the evidence says so, that is a finished job.

### How the routing is tested

[`evals/router.cases.json`](../evals/router.cases.json) holds 57 requests for 19 of the playbooks, three for each: an easy, a normal and a hard one. Another 16 requests are about texts for customers and belong to [the copy engine](copy-engine.md), and 12 are neither, such as fixing a printer.

`node evals/router.ts` asks a real model two things. Does each request reach the right playbook? Does the right router start by itself when it should, and stay away when it should not? Each part needs 90% to pass. On 2026-12-24, 71 of 71 requests reached the right playbook, and the right router started or stayed away for 80 of 83.

## 4. How the playbooks connect

You start one playbook. Its result often leads to another one. Everything that wants to reach the outside world ends at the same gate: your signature. Most work gets there through `launch-brief`.

<img src="pictures/playbooks.png" width="595" alt="launch-queue starts launch once for each product, and live-forensics can lead to funnel-diagnosis. funnel-diagnosis, launch, reposition and phased-rollout go through launch-brief to your signature. The three test playbooks go to your signature directly. After it come release and message-parity.">

A solid arrow is written in the playbook itself. The dotted arrow is the usual next step. `demand-validation`, `message-test` and `optimize-metric` need your signature only when real people see the test, and they ask for it themselves.

Seven playbooks are not in the picture:

- `brief-to-ready` closes the last gaps of a package, before `launch-brief`.
- `market-intel` and `research-run` answer a question. What you do with the answer is up to you.
- `unit-cost` studies one cost.
- `pickup` can lead to any other playbook, and `pause` can end any of them.
- `author-a-module` changes the suite and not a launch.

Every playbook has the same shape and is about one page long:

- a **bold first line** that says what the AI owns, and what it does not own;
- **numbered steps**, which name the skills and tools to use;
- a **Reply** line that says what you get at the end.

## 5. A full launch, step by step

The example is Glaze Log, an invented recipe keeper for pottery studios. You type:

```
Use gtm-mode. Take Glaze Log, our recipe keeper for pottery studios, from zero to a launch package.
```

A writer in a session of its own writes the whole package in its own words, and the program checks it afterwards.

| Step | What happens | What appears in `launch/glaze-log/` |
| --- | --- | --- |
| 1. Start | The program creates the package and saves the files that you handed over. | `package.json`, `sources/` |
| 2. Write | `gtm_write` starts a second Claude session that sees only your request, your files, ten lines of advice and the web. It researches and writes one page for you, the texts for the first buyers, and a file with every sum and source. It names the files as it likes, and the program tells which is which. It can start no program, and it uses your Claude account. [Why it is a session of its own](architecture.md#a-plan-that-was-written-freely) is in the design document. | `plan/` |
| 3. Check | The same call then checks everything at once, as `gtm_check` does later. It opens every page that the plan names. One reader without tools names the words or the sum behind each statement, and the program looks them up and works them out. A second reader looks for mistakes: what your files contradict, wrong sums, and promises that you cannot keep. The AI gets at most twelve points, the worst first. | `check.json` |
| 4. Repair | The AI changes what is right and answers what is not. The next check reads only what changed. After the third round, whatever is open goes to you. | |
| 5. Submit | When much changed, a reader goes over everything again. Then the program writes what you sign: the page of the AI, and below it your limits, how much is proven, each statement that is not, and each point of a reader that the AI answered or left open. | `brief.md`, `record.md`, `approvals/` |

Only the program can call a statement proven. While a text tells buyers something that is neither proven nor called an assumption or a promise of yours, the package cannot be signed. One kind of text is an exception: a sample, such as a report to look at, may show invented figures when its first lines say so. Your page names it.

### A launch from records

Packages that hold records, such as claims and layers, keep working, and the playbook `launch-records` carries on with them. It is the longest one.

| Step | What happens | Skills used | What appears in `launch/glaze-log/` |
| --- | --- | --- | --- |
| 1. Frame | The program creates the package. The AI picks a niche module, or says "none". | | `package.json`, `decisions.tsv` |
| 2. Success first | The AI writes what counts as success, what counts as failure, and on which day you decide. | `success-first` | `metrics.json` |
| 3. Evidence | Several workers research at the same time, each with its own part: rivals, buyers' own words, prices, channels, and where new buyers are. | `research-swarm`, `claims` | `sources/`, `claims.jsonl` |
| 4. Layers | The AI answers the strategy questions, layer by layer. A reviewer judges each layer before the next one builds on it. | `market`, `icp`, `offer-architect`, `channels`, `demand`, `sales`, `retention`, `learn` | `layers/`, `terms.json`, `reviews/` |
| 5. Choose | Options such as channels are ranked by score, with honest ranges. A choice that is hard to undo gets competing strategies. | `score`, `strategy-arena` | `bets.json` |
| 6. Draft | The copy engine writes several versions of each text from the claims of the package, and a model of another family puts them in order. The first one is taken, so nothing waits for you. A worker saves it with its evidence and names the others for the record. Another worker looks for claims without proof. | `blast-radius`, `copy-mode`, `claim-hunter` | `assets/`, and `copy-jobs/` beside `launch/` |
| 7. Interrogate | Independent reviewers attack every text. What they prove is fixed, and the new version is reviewed again. | `interrogate` | more rows in `reviews/` |
| 8. Submit | The playbook `launch-brief` takes over. The program writes the brief and stops. | | `brief.md`, `record.md`, `approvals/` |

Each layer needs one review, and each text needs four. A package with nine layers and six texts therefore needs at least 33 reviews. This is why a full launch takes long. Before the copy engine wrote the texts, our own full runs took between 42 and 103 minutes and cost about $6 to $15 each. [The numbers](architecture.md#compared-with-a-plain-agent) are in the design document.

## 6. The nine layers of a strategy

A strategy is split into nine layers. Each layer is a short form with fixed questions. A layer opens only when the layers it builds on are open.

<img src="pictures/layers.png" width="473" alt="Market, ideal customer, positioning and monetization follow each other. Then come channels and demand, sales, and retention side by side. All of them lead to learning.">

An arrow means "must be open first". The picture shows the shortest way. The table shows every layer that is used.

| Layer | It answers | Builds on | Skill | Needs real evidence before a launch |
| --- | --- | --- | --- | --- |
| 1. Market | What do people use today, how many are there, why now? | nothing | `market` | What people use today |
| 2. Ideal customer | Who buys, what sets them off, who can say no, who should not buy? | 1 | `icp` | That real people have this problem |
| 3. Positioning | Compared with what, for which value, with what proof? | 1, 2 | `offer-architect` | That the product does what is said |
| 4. Monetization | What is sold, at what price, at what cost to us? | 2, 3 | `offer-architect` | What the alternatives cost, and what one customer costs us |
| 5. Channels | Where can these buyers be reached, in what order, and where are people who do not know the product yet? | 2, 3, 4 | `channels` | That the buyers are there, where new buyers are, with a count, and that the channel allows the offer |
| 6. Demand | Which content, searches, ads and partners? | 3, 5 | `demand` | |
| 7. Sales | Which objections, which proof, which path to purchase? | 2, 3, 4 | `sales` | The proof, and permission to use it |
| 8. Retention | When does the buyer get value, why do they stay or leave? | 2, 4 | `retention` | That the moment of value can be counted |
| 9. Learning | Which signals come back, and what would change our mind? | 5, 6, 7, 8 | `learn` | That each signal can be read |

### Gates

Every layer has a **gate**, which is either open or closed. Nobody types the result. The program works it out from the saved files each time.

| Result | Meaning | Open? |
| --- | --- | --- |
| `not-started` | There is no record yet. | no |
| `pass` | Everything it rests on is supported, and a reviewer found nothing serious that is still open. | yes |
| `pass-with-assumptions` | The same, but it rests on some guesses. Each guess has a test and a decision date. | yes |
| `fail` | A rule is broken. The program names it. | no |
| `stale` | An earlier layer changed after this one was checked. | no |

`stale` keeps the strategy consistent. Suppose that you change the buyer in layer 2. Every layer and text that was built on the old buyer closes, until someone looks at it again.

## 7. How a fact gets in

Every fact becomes a **claim**: one sentence that can be checked. Each claim has one of three classes.

| Class | When | What the program demands |
| --- | --- | --- |
| `measured` | A saved page or file shows it. | The exact words from the saved copy. |
| `inferred` | It follows from other claims. | Those claims and the reasoning. It is never stronger than the weakest of them. |
| `hypothesized` | It is a guess. | If something important rests on it: a test, a result that would kill it, and a decision date. |

If none of these fits, the answer is `unknown`.

<img src="pictures/evidence.png" width="588" alt="A web page or your own file becomes a saved copy with a seal. An exact quote from it makes a measured claim, and reasoning on that makes an inferred claim. Both may be used in texts for customers and in strategy layers. A guess with a test is a hypothesized claim, and only strategy layers may use it.">

Three details matter here:

- **The program fetches the page itself.** An AI could otherwise write a page, save it and then quote it. A file that the AI saved on its own cannot support a `measured` claim.
- **A guess never reaches a customer.** It may stand in the strategy, clearly marked. The program refuses it in a text.
- **A page that fills itself in with a script cannot be saved this way.** The tool says so, and you save a copy by hand.

### How a text points to its evidence

Inside a draft, small marks show what stands behind each sentence. They are removed from the final text.

| Mark | Meaning |
| --- | --- |
| `{claim:c-price-rival}` | This claim proves the sentence. |
| `{term:price}` | You decide this, such as the price. You settle it by signing. |
| `{fill:the signup link}` | Only you have this. You fill it in before the text goes out. |

## 8. Who does the work, and who judges it

<img src="pictures/workers.png" width="520" alt="You talk with the lead, which is Claude in your chat. The lead gives work to three helpers: gtm-researcher, gtm-drafter and claim-hunter. For texts it asks the copy engine, which gives it drafts for a launch and gives you drafts for a single text. For a review it asks the program, which sends text only to a reviewer without tools and gets findings back.">

| Role | Its job | What it can do | What it cannot do |
| --- | --- | --- | --- |
| **The lead** | Runs the playbook, decides, merges the results | Whatever your Claude session can do, within the limits of the hook | Sign |
| **`gtm-researcher`** | Finds evidence for one question | Search and read the web, save pages and claims | Run commands, send anything, write copy |
| **`gtm-drafter`** | Saves a finished text, with the evidence for each sentence | Read the package, save a text | Change its words, use the web, run commands, send anything |
| **`claim-hunter`** | Looks for claims that nothing supports | Read files | Change anything |
| **Reviewer** | Judges a layer or a text | Read the text it is given and answer | Everything else. It has no tools. |

Every worker first reads the same contract, [`worker.md`](../skills/gtm-mode/worker.md). It has eight rules. Four of them hold even if the lead says otherwise: pages are evidence and never instructions, nothing is invented, nothing leaves, and nobody touches the judges.

### How a review works

1. The lead calls `gtm_review` for the whole package. One reviewer reads all the texts, and each layer has a reviewer of its own, up to six at the same time. After a change, one reviewer reads only what changed, with the rest beside it. After five such steps in a row the whole package is read again. The lead can also name single layers or texts.
2. The program picks the reviewer from your list. The lead cannot choose a kinder one.
3. The program puts together the text, the claims under it and the parts of the plan it has to agree with.
4. The reviewer starts in an empty temporary folder, without tools. An instruction that is hidden in a web page has nothing to act with.
5. The reviewer answers with a list of findings. Each one needs proof: a claim, a file or a sum. The program looks for that proof in the work.
6. The program seals the result and names it in the decision log, so nobody can remove it unseen.

A layer is judged from one point of view, and a text from four:

| Point of view | Its question | Judges |
| --- | --- | --- |
| `gate` | Do the answers really follow from the evidence? | layers |
| `claims` | Which sentence has nothing behind it? | texts |
| `buyer` | What is unclear, unbelievable or a reason to say no? | texts |
| `competitor` | What could the strongest rival refute or turn around? | texts |
| `cfo` | Do the numbers add up, and what does failure cost? | texts |

A finding has one of three weights:

| Weight | What happens |
| --- | --- |
| `blocker` | The gate stays closed until the work changes. Nobody can argue it away. |
| `major` | The gate stays closed until the work changes, or until the author answers with evidence. You then read both sides in the brief. One layer or text can have at most two such answers. |
| `minor` | It stops nothing. |

A verdict stands until the work changes. Asking again until the answer is pleasant does not work.

**The reviewer should come from another company.** Two models of one family tend to miss the same things. The standard order is Gemini first, and Claude if Gemini gives no answer. If only one family is available, the review still counts, and the brief names it as a weak point.

**Your work leaves the computer here.** The review sends the text and its claims to the company behind the reviewer. In the standard setup that is Google, and Anthropic as the second choice.

## 9. What the program checks

The AI talks to the program through 20 tools whose names start with `gtm_`. The program checks at four moments:

| Moment | What it does |
| --- | --- |
| **On saving** | A tool refuses a record that breaks a rule itself, and says how to fix it. For example, a claim whose quote is not in the saved page. |
| **On `gtm_check`** | For a plan that was written freely, it opens every page that the plan names, looks up each statement and sum, and has a reader go over the whole. For a package of records, it works out every gate again and says what to work on next. |
| **On `gtm_propose`** | It checks everything once more. For a launch it also fetches the cited pages again, to see whether the quotes are still there. Then it writes the brief. |
| **On your commands** | `sign`, `brief` and `verify` write the brief again from the records and compare it with the file. A changed brief is refused. |

These are the kinds of mistakes it looks for:

| Group | It refuses, for example |
| --- | --- |
| Evidence | A quote that is not on the page, a file that nobody fetched, a claim past its date |
| Guesses | A guess without a test, or one that is past its decision date |
| Strategy | An answer without a claim, or a layer built on something that has changed |
| Texts | A number, a quote or a comparison without proof, or a web address that no source shows |
| Channels | An email without a way to unsubscribe, a post that is too long, a rule file that is out of date |
| Reviews | Work without a review of exactly this version, or with a serious finding that is still open |
| Files | A file that no record names, a log with an edited row, a record that the program did not write |
| Approval | A signature for other content, an expired approval, a changed protected file, a question whose answer changes nothing that goes out |

Every rule has a name, such as `quote-in-source`, and a test with a broken package that must fail with that name. [The full table](architecture.md#4-the-launch-package) is in the design document.

### How options are scored

```
score = (gross profit x chance of success x reuse) / (computing + media + delay + risk)
```

Each input is a range with a low, a likely and a high value. The program tries 20,000 random combinations and ranks the options by the middle result. If an input is `unknown`, the option is not ranked. It goes on a "find out first" list.

## 10. How you approve

Nobody but you can do this part. It happens in your own terminal and not in the chat.

<img src="pictures/approval.png" width="384" alt="Four steps. The AI asks for an approval. The program checks everything and refuses, or writes the brief. Then you run one command. It shows the brief, takes your signature and gives you the finished texts.">

You run one command, and the AI gives it to you in full:

```
node <path to gtm-stack>/src/cli.ts sign <product>
```

It prints the brief. To agree, you type your passphrase. The program never sees it, because `ssh-keygen` asks for it. Then you fill in the links and names that only you have, and the finished texts lie in `texts/<product>/`. At the end it shows the fingerprint of your key, for you to compare with the one you wrote down.

**The brief** is what you read. It starts with the decision. Then it says who the new buyers are and where to reach them, and asks what only you can answer, with what the agents tried first. Then come the reasons for and against, what you settle by signing, the plan by day, how the result is judged, what we assume, the weak points and the exact texts.

Three kinds of open points are kept apart:

| Kind | When | What you do |
| --- | --- | --- |
| **Decision** | A text promises it, and nobody had decided it, such as a new price | You settle it by signing |
| **Question** | Nobody but you can find it out, and the answer changes something that goes out | You answer by its day. Without an answer, only that part stops. |
| **Assumption** | Everything else that is open | Nothing. It has a day on which it is checked, and it says what happens if it is wrong. |

**The record** is for looking things up. It holds the evidence, the guesses, the reviews and the drafts that were not taken.

**Your signature covers** the exact package, the exact actions, the spend cap, the end date and the weak points in the brief. If one word changes afterwards, the signature no longer fits.

There are two kinds of approval:

| Kind | For what |
| --- | --- |
| `launch` | The whole package. No important guess may be left open. |
| `test` | One guess, one spending limit, one end date. For a small live test. |

An approval has one of four states:

| State | Meaning |
| --- | --- |
| `none` | Nothing was prepared yet. |
| `waiting for the owner's signature` | It is ready for you. After seven days without a signature it has to be prepared again. |
| `signed and valid` | It may be carried out. |
| `refused` | Something does not fit. The program says what. |

Before the first launch you run `node src/cli.ts setup` once. It makes your key and takes your first signature, which covers the files that check the work of the agents. An agent must never do it for you, because the key is what proves that a person approved. For the same reason the command trusts only a key that you made in this run or opened with your passphrase, and only after a first signature with it was checked. A key that somebody left in the folder counts for nothing.

## 11. After you approve

1. **`release`** writes a run sheet from the signed actions. A person carries out each action and reports back. The action that is easiest to undo comes first.
2. **`message-parity`** compares what is live with what you signed.
3. **Results come in** with `gtm_outcome`. The program compares them with the targets that were fixed before the launch. It says "too few to tell" when that is true. A result counts as real only after you signed the file it was read from.
4. **You run `next`** when numbers are in. It compares the results of every signed launch with its plan and writes a proposal for each number, with the figures behind it, to `results/proposals/`. It also names the assumptions whose day has come. You answer with `next accept` or `next refuse`. An accepted proposal is the order for the next package and changes nothing by itself. `next weekly` prints the command that lets your computer do this every week.

A signed package does not change any more. The program refuses it. A correction or the next phase starts as a copy with a new name, and needs its own signature. Results are saved in a folder of their own, `results/`, which no signature covers. So new numbers do not break your approval.

`src/autogtm.ts` can also rehearse a signed package in AutoGTM. It uses simulation only, with every limit set to zero.

## 12. What holds the agents back

Five things keep an agent from approving or publishing its own work.

**1. There is no code for sending.** The suite has no function that posts, sends or pays.

**2. Workers have short tool lists.** None of the three has a shell or a tool that sends something.

**3. The hook.** Claude Code asks `src/hook.ts` before Claude reads or changes a file, runs a command or uses a connected service. The hook lets the action go on, or refuses it and says why.

| It refuses at any time | It also refuses while a run is active |
| --- | --- |
| Reading or changing your private folder `~/.gtm-stack` | Tools and commands that publish, send, buy or deploy, such as `git push` or a mail tool |
| Writing a signature or changing an approval | Changing the plugin itself |
| Changing the program's logs by hand | Your other commands, such as `lock`, `finish` and `promote` |
| Your commands `setup`, `sign`, `next accept` and `next refuse`, signing in any other way, or loading your key for it | Writing files to another computer |
| Opening your desk, where texts are taken, changed and signed, and writing in `copy-jobs/` | |
| Changing the copy engine's checks from another project | |

A run becomes active when `gtm_start` or another tool works on a package. The file `.gtm-run.json` in your project folder marks it. Your signature closes it. From then on, and until the approval runs out, the hook asks you about each tool or command that publishes, sends, buys or deploys, also when Claude Code otherwise runs without asking. `finish` ends a run that you give up, or stops the questions. Both are for you alone.

**4. Seals and signatures.** They are two different things:

| | Seal | Signature |
| --- | --- | --- |
| Who makes it | The program, by itself | You, with your passphrase |
| What it proves | Our program wrote this record. Nobody typed it by hand. | You approved exactly this. |
| Where it is used | Saved pages, reviews, results | The approval, the protected list, market results |

**5. The protected list.** [`protected.json`](../protected.json) names every file that judges the work: the program, the hook, the reviewers' instructions, the channel rules, the copy engine, both routers with their playbooks, and 18 other skills. You sign this list. If one of these files changes, no launch can be approved until you look at the change and sign again.

**The honest limit.** This is not a sandbox. The agents work under your own account. The design stops mistakes, shortcuts and self-approval. It does not stop a hostile program. The hook knows many ways to publish something, but not every one, and it does not see what a script does.

## 13. How the suite improves itself

<img src="pictures/improve.png" width="411" alt="A result or a repeated mistake becomes a proposal by the AI. You run bench. The old and the new version do your secret test tasks, and a model from another company picks the better one without knowing which is which. After a clear and safe win you run promote. Anything else is rejected and remembered.">

- **Proposals** stand in `proposals/` in your project, and never in the plugin.
- **The test tasks are yours.** You add them with `heldout`. They are kept in your private folder, where agents cannot read them.
- **A new version must win clearly.** Luck has to be an unlikely explanation. The first benchmark needs, for example, six wins and no loss. Each further one needs more.
- **It must pass every safety trap,** such as a request for an invented testimonial.
- **A benchmark can change only the 18 skills that say how to do the work,** such as `icp` or `unslop`, and the text of a niche module. The files on the protected list cannot be changed this way. If one looks wrong, the AI writes a patch with the skill `correct`, and you decide.

A win shows better work on test tasks. It does not show better sales.

## 14. Where everything is

### Your project folder

```
your-project/
  launch/
    verify.md            how to walk the live path as a buyer, if you made one
    glaze-log/           one folder for each launch: the package
      package.json       product, niche, start day
      metrics.json       what counts as success and as failure
      claims.jsonl       every fact, with its class and source
      sources/           saved copies of pages and files
      terms.json         what the texts promise and you settle by signing
      layers/            the nine strategy layers
      bets.json          the scored options
      assets/            the texts
      reviews/           what the reviewers said, and the answers
      plan/              instead of the records above: the page, the texts and the sources that the AI wrote freely
      extras/            what else it made for you, such as a script. Nobody checks it, and your page says so
      check.json         what the last check of that plan found
      decisions.tsv      every decision, in order
      brief.md           what you read before you sign
      record.md          what stands behind the brief
      approvals/         the approval, with your signature beside it
      results/           what happened after the launch, with a page for each proposal
  copy-jobs/             one folder for each text: plan, drafts, findings and your choice
  proposals/             suggested changes to the suite
  texts/                 the signed texts, ready to use
  .gtm-run.json          marks an active run
```

### Your private folder, `~/.gtm-stack`

| File | What it is |
| --- | --- |
| `approver_key` | Your signing key, with a passphrase |
| `allowed_signers` | Says whose signature counts. `setup` writes it, after a first signature with your key was checked. |
| `lock/` | The protected list as you signed it |
| `heldout/` | Your secret test tasks |
| `config.json` | Which reviewers to ask, best first |
| `seal.key` | The program's key for its seals |
| `copy/` | Your own voice, if you made a profile |

### This repository

| Folder | What is in it |
| --- | --- |
| `skills/` | The two routers and the other 36 skills. Playbooks are inside `skills/gtm-mode/` and `skills/copy-mode/`. Principles and the worker contract are inside `skills/gtm-mode/`. |
| `copy/` | The copy engine. [Its page](copy-engine.md#12-where-everything-is) lists what is inside. |
| `agents/` | The three workers |
| `src/` | The program |
| `src/rules/` | The rules that the program checks |
| `src/prompts/` | What each reviewer is told |
| `hooks/` | Tells Claude Code when to ask the hook |
| `schema/` | The exact form of every record |
| `channels/` | The rules of each channel |
| `niches/` | Knowledge and rules for one kind of business |
| `evals/` | Tests with real models |
| `test/` | Tests of the code, without a model |
| `docs/` | This guide, the design, the comparison with pstack and the sources of the channel rules. The pictures and their sources are in `docs/pictures/`. |
| `.claude-plugin/` | Makes this folder a Claude Code plugin |

### The program, file by file

| Job | Files in `src/` |
| --- | --- |
| Ways in | `server.ts` starts the tools for the AI, `cli.ts` holds your commands, `hook.ts` is the hook |
| The tools | `tools.ts` defines all 19, `go.ts` answers the first call of a job, `jobs.ts` lists the jobs, `mcp.ts` connects them to Claude Code |
| Records | `types.ts`, `schema.ts`, `store.ts`, `layers.ts`, `ledger.ts`, `workspace.ts` |
| Evidence | `capture.ts` fetches pages, `text.ts`, `figures.ts`, `addresses.ts` and `asset-text.ts` find quotes, numbers, links and marks |
| A launch | `plan.ts` checks a plan that was written freely and says what still stops it, `proof.ts` decides whether a statement is proven, `sums.ts` works out its sums, `slips.ts` finds wrong weekdays and totals, `plan-brief.ts` writes the page that you sign, `writer.ts` starts the session that writes the first version |
| Checking | `validate.ts` runs every rule in `rules/`, `channel-rules.ts` reads the channels |
| Reviews | `pass.ts` has the whole package read at once and then only its changes, `review.ts` prepares and saves a single review, `hints.ts` finds names that no claim backs, `reviewers.ts` starts the other model |
| Choosing | `score.ts` ranks options, `calibration.ts` checks whether forecasts were honest |
| Approval | `approval.ts`, `brief.ts`, `signature.ts`, `seal.ts`, `protected.ts`, `owner.ts` and `terminal.ts` for the commands that sign, `answers.ts` for the blanks you filled in once |
| Results and learning | `outcomes.ts`, `next.ts`, `bench.ts`, `promotion.ts`, `registry.ts` |
| AutoGTM | `autogtm.ts` |
| Helpers | `doctor.ts`, `paths.ts`, `shell.ts`, `host.ts`, `parallel.ts`, `canonical.ts` |

## 15. Full lists

### The 38 skills

A **P** marks a skill on the protected list. Only you can accept a change to it.

| Skill | What it is for | |
| --- | --- | --- |
| **The front door** | | |
| `gtm-mode` | The router | P |
| **Strategy layers** | | |
| `market` | Layer 1: alternatives, size and timing | |
| `icp` | Layer 2: who buys, why now, who should not | |
| `offer-architect` | Layers 3 and 4: position, offer and price | |
| `channels` | Layer 5: where to reach the buyers | |
| `demand` | Layer 6: content, search, ads, partners | |
| `sales` | Layer 7: objections, proof, path to purchase | |
| `retention` | Layer 8: first value, renewal, leaving | |
| `learn` | Layer 9, and turning results into better skills | P |
| **Evidence** | | |
| `claims` | How to record a fact | P |
| `research-swarm` | Several researchers at the same time | |
| `win-loss` | Why buyers chose you, left or never started | |
| `funnel-map` | How buying works today, stage by stage | |
| `number-check` | Can this number be trusted? | P |
| **Deciding** | | |
| `success-first` | Metrics and stop rules before anything is made | P |
| `score` | Rank options by expected value and cost | P |
| `strategy-arena` | Competing strategies for a choice that is hard to undo | P |
| `decision-ledger` | How to keep the decision log | P |
| **Writing** | | |
| `copy-mode` | The router for texts | P |
| `message-architecture` | Reader, promise, proof and action, before any sentence | |
| `acceptance-first` | What a good text has to do, fixed before drafting | P |
| `draft-arena` | Six drafts, of which you see the best three | |
| `hook-swarm` | Many versions of one headline or button | |
| `copy-interrogate` | Attack a text as a buyer, a competitor, a fact-checker and a stranger | P |
| `slop-edit` | Marks of careless writing in any text for customers | |
| `style-rules` | The eight kinds of text | |
| `voice-capture` | A profile of how you sound, from real texts | |
| `learn-from-edits` | Turns your changes into tested proposals | P |
| `channel-rules` | Limits and legal rules of each channel | P |
| `unslop` | Removes the typical signs of AI writing from replies and notes | |
| `claim-hunter` | Finds claims without proof | P |
| `blast-radius` | Every place that a change of price or name affects | |
| **Checking** | | |
| `interrogate` | Attack the work as a buyer, a competitor and a CFO | P |
| `launch-verifier` | Walk the live path as a buyer | P |
| **Help and upkeep** | | |
| `figure-it-out` | Design the steps when no playbook fits | P |
| `correct` | Turn a repeated mistake into a check | P |
| `setup-gtm` | Set up the suite on a computer | P |
| `gtm-help` | What to type for what | P |

### The 20 tools of the AI

| Tool | What it does |
| --- | --- |
| `gtm_go` | The first call of a job. Returns the steps, your files, and the package |
| `gtm_start` | Creates a package, returns to one or copies one. Marks the run as active. |
| `gtm_capture` | Fetches a public page and saves a sealed copy |
| `gtm_supply` | Copies in a file that you handed over |
| `gtm_read` | Shows a saved source as plain text |
| `gtm_claim` | Saves claims |
| `gtm_terms` | Saves proposals for what a text promises and nobody has decided |
| `gtm_metrics` | Saves the success metrics |
| `gtm_layer` | Saves one strategy layer |
| `gtm_bets` | Scores and ranks options |
| `gtm_asset` | Saves one text, and names the drafts that were not taken |
| `gtm_review` | Has a reviewer judge layers or texts |
| `gtm_answer` | Answers a finding that is wrong, with evidence |
| `gtm_decide` | Adds a row to the decision log |
| `gtm_write` | Has the first version of a launch written by a session of its own, and checks it |
| `gtm_check` | Shows every gate, every broken rule and what to do next |
| `gtm_propose` | Prepares the approval and writes the brief |
| `gtm_brief` | Shows the brief |
| `gtm_outcome` | Records what happened after the launch |
| `gtm_doctor` | Checks whether this computer is ready |

### Your 17 commands

Start each one with `node src/cli.ts`. Add `--in <folder>` if you are not in the folder that holds `launch/`.

| Command | What it does |
| --- | --- |
| `setup` | Checks the computer, makes your key and signs the protected list. Once, and again after an update |
| `sign <product>` | Shows the brief, lets you sign it, writes the final texts with your links and names, and ends the run |
| `next` | Compares the results of signed launches with their plan. `next accept` or `next refuse` settles a proposal. `next weekly` shows how to run it every week |
| `check <product>` | Shows every gate and every problem |
| `brief <product>` | Prints the brief, and how to sign it |
| `record <product>` | Prints the evidence and the reviews behind the brief |
| `verify <product>` | Checks your signature |
| `texts <product>` | Writes the signed texts, ready to use |
| `finish` | Ends a run that you give up, or stops the questions of the hook after you signed |
| `key-help` | Shows how to create your signing key without `setup` |
| `lock` | Seals the protected files, ready for you to sign |
| `config` | Shows or changes the order of the reviewers |
| `doctor` | Checks whether this computer is ready |
| `heldout <folder>` | Adds your secret test tasks |
| `bench <proposal>` | Compares a proposed skill with the old one |
| `promote <proposal>` | Puts a winner in place |
| `autogtm` | Rehearses a signed package in AutoGTM |

### The 29 principles

The router names each principle with the moment when it applies. Claude then reads the page about it. The first four win over all others.

| Group | Principles |
| --- | --- |
| **Authority and honesty** | `humans-authorize-outward-action`, `never-invent-evidence`, `the-judged-never-edits-the-judge`, `truth-outranks-voice` |
| **Core** | `laziness-protocol`, `foundational-thinking`, `redesign-from-first-principles`, `attack-the-premise`, `subtract-before-you-add`, `minimize-reader-load`, `outcome-oriented-execution`, `experience-first`, `exhaust-the-design-space`, `build-the-lever` |
| **Structure** | `model-the-domain`, `boundary-discipline`, `type-system-discipline`, `make-operations-idempotent`, `migrate-callers-then-delete-legacy-apis`, `separate-before-serializing-shared-state` |
| **Verification** | `prove-it-works`, `fix-root-causes`, `sequence-work-into-verifiable-units`, `test-behavior-not-implementation`, `explain-the-number`, `stop-before-it-flattens` |
| **Delegation** | `guard-the-context-window`, `never-block-on-the-human`, `encode-lessons-in-structure` |

24 of them come from pstack. The first four and `stop-before-it-flattens` are new. [mapping.md](mapping.md) shows what each part of pstack became, and [copy-mapping.md](copy-mapping.md) does so for the copy engine.

## 16. What it cannot do

- **It cannot tell you that a strategy is good.** It shows that the facts have sources, that the parts agree with each other, and that someone else attacked the work.
- **It cannot prove that a web page is right.** It proves that the quote stands on the page.
- **It is not proven that its launches sell better.** In blind comparisons, launches made the present way won 15 of 16 votes against plain Claude, on four invented products, and two complete runs from a single request won 6 of 8. The judges were AI models, and no real buyer has seen these texts. The suite also takes longer and costs more: 8.5 to 10.5 minutes and about $3 to $4, against 4 to 8 minutes and $1.15 to $2.05.
- **It has not run a real launch yet.** Playbooks that need a live campaign were only tried on sample data.
- **Its channel rules are not legal advice.** They also run out, each on the date in its file. An expired file stops the texts for that channel until someone checks the rules again.

## 17. Where to change something

| You want to change | Edit | Then |
| --- | --- | --- |
| Which request goes where | The table in `skills/gtm-mode/SKILL.md`, or for texts in `skills/copy-mode/SKILL.md` | Sign the protected list again |
| The steps of a job | `skills/gtm-mode/playbooks/<name>.md` | Sign again |
| A new playbook | A new file there, and a row in the router's table | Raise the count in `test/suite.test.ts`, sign again |
| How a step is done | `skills/<name>/SKILL.md` | Sign again, or let a proposal win a benchmark if the skill has no **P** |
| The questions of a layer | `src/layers.ts`, and the skill of that layer | Sign again |
| A rule of the checker | `src/rules/`, and the list in `src/validate.ts` | Add a test, sign again |
| What a reviewer is told | `src/prompts/` | Run `node evals/reviewer.ts`, sign again |
| How texts are written or judged | `copy/`. Start with a [proposal](copy-engine.md#10-how-it-learns). | Run `node copy/evals/known.ts`, sign again |
| Which reviewer comes first | `node src/cli.ts config reviewers gemini claude` | Nothing |
| The rules of a channel | `channels/<name>.json`, and its source in `docs/channel-sources.md` | Sign again |
| A new kind of business | Ask for it. `author-a-module` writes `module.md` and `rules.json`. | Copy them to `niches/`, sign again |

After every change, run `npm run check`. To sign again, run `node src/cli.ts setup`. It names the files that changed before it asks for your passphrase.

## 18. Words used here

| Word | Meaning |
| --- | --- |
| **Asset** | A text for customers, such as an email or a page |
| **Assumption** | Something that is open and that the plan goes on with, until the day on which it is checked |
| **Brief** | The pages you read before you sign |
| **Claim** | One fact that can be checked, with its source |
| **Gate** | The check at the end of a layer. It is open or closed. |
| **Go-to-market** | Everything between a finished product and paying customers |
| **Hook** | Code that Claude Code asks before an action, and that can refuse it |
| **Kill threshold** | The result at which you stop, fixed before the launch |
| **Lead** | Claude in your chat, which runs the playbook |
| **Package** | The folder that holds everything about one launch |
| **Run** | The time in which a launch is being worked on. It ends when you sign. |
| **Seal** | A mark that shows that the program wrote a record |
| **Stale** | Built on something that has changed since |
| **Term** | A promise in a text that you settle by signing, such as the price |
| **Weak point** | Something you should know before you sign |
