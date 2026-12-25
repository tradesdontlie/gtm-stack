# gtm-stack

Give it a product and a niche. Agents research the market, design the offer, draft the launch and check their own work. You get one launch package and a brief that starts with what you have to decide. For single texts, such as emails, posts and answers, its copy engine finds what is worth writing, writes several versions, takes them through seven gates and puts the best ones on one page for you.

You do two things for a launch. You ask for it, and you say yes to the result in the chat. Nothing in between waits for you, and there is no key, no password and no command to type. The suite publishes, sends and buys nothing by itself.

**New here? Read [How gtm-stack works](docs/how-it-works.md).** It explains the router, the playbooks, the checks and your approval in plain words, with pictures.

It is a Claude Code plugin that adapts [pstack](https://github.com/cursor/plugins/tree/main/pstack) by Lauren Tan from software engineering to go-to-market work. See [Credits](#credits).

## What you need

- Claude Code
- Node 22.18 or newer. There is nothing else to install: the suite has no runtime dependencies.
- Recommended: the command-line program of a second model vendor, so that a different model reviews the work. The suite knows `claude` and `gemini` (the Antigravity program, `agy`). With one vendor, the brief marks every review as weaker.

## How it works

<img src="docs/pictures/flow.png" width="322" alt="You type a request. The router picks the kind of job and opens one playbook. Skills explain each step. The program saves the work or refuses it. When every check passes, it writes the brief. You say yes or send it back. Then it is carried out, and you are asked before each step that goes out.">

Yellow is a person, blue is code, and the rest is the AI.

Text files tell the AI what to do. Code checks what it did. You decide what goes out. [The guide](docs/how-it-works.md) explains each step.

For a launch, a second Claude session first writes the whole package in its own words, from your request, your files and the web: one page for you, the two or three texts that your first buyers meet, and a file with every sum and source. Then the program checks it. It opens each page that the package names, looks up every statement, works out every sum, and hands the AI at most twelve points to repair, the worst first. You are not asked for your yes while a text tells buyers something that is neither proven nor worded as an assumption or as a promise of yours.

## Set it up

Download gtm-stack and install the plugin from that folder. This needs Claude Code 2.1.275 or newer:

```
git clone https://github.com/tradesdontlie/gtm-stack
claude plugin install gtm-stack --marketplace ./gtm-stack
```

That is all. To try the suite for one session without installing it, use `claude --plugin-dir ./gtm-stack`.

## Use it

In the folder where the launch should live, ask for what you want:

```
Use gtm-mode. Take Glaze Log, our recipe keeper for pottery studios, from zero to a launch package.
```

`gtm-mode` picks one of 20 playbooks: a full launch, a market study, a price or message test, a funnel diagnosis and others. `/gtm-stack:gtm-help` shows what to type for each kind of question.

The work lands in `launch/<product>/`. Everything in it is a plain file that you can read and compare.

## Write posts, answers and emails

You do not need a launch for these. Let the engine find what is worth writing, or ask for one text:

```
Use copy-mode. Fill my desk from the threads and mails in this folder.
Use copy-mode. Write an email that gets the owners of pottery studios to start the free trial of Glaze Log.
```

It asks once for facts with their sources and for your customers' own words. Then it works without you. A few minutes later the texts wait on your desk, a page in your own browser with up to three versions of each. You approve one, change it or turn it down, or you let the reviewer pick the best of each. Nothing is posted: you copy the approved texts and post them yourself. [The copy engine](docs/copy-engine.md) explains the gates, the twenty voices and the commands, with worked examples in [`copy/examples/`](copy/examples).

## Approve it

<img src="docs/pictures/approval.png" width="364" alt="Four steps. The AI asks for an approval. The program checks everything and refuses, or writes the brief. The AI shows it to you and asks. You say yes in the chat, and the finished texts are ready.">

The agent tells you what you decide, links the brief and asks. Answer in your own words, such as "yes, go", or say what should change. In the same answer, give it the links, names and addresses that only you have. The finished texts are then in `texts/<product>/`.

The program writes the brief from the records, and the agent cannot change a word of it. While something still speaks against the launch, there is nothing to say yes to.

The brief starts with the decision. It keeps three things apart:

- **What you decide with your yes.** A text promises something that nobody had decided, such as a new price. The agent proposes one answer.
- **What you have to find out first.** Only a question whose answer changes what goes out, and that nobody but you can answer. Often there is none.
- **What we assume.** Everything else that is open, with the day on which it is checked. You read it and answer nothing.

The evidence, the reviews and the drafts that were not taken are in the record beside the brief.

Your yes covers the exact package, the exact list of actions, a spend cap, an end date and the weak points in the brief. The program saves your words with the date. If one word of the package changes afterwards, the yes no longer counts. If the agent prepares another brief while you read, your yes to the first one does not count for the second.

After your yes, the program refuses to change that package. The next phase, or a correction, starts as a copy with a new product ID. The copy keeps the evidence and the reviews, and you say yes to it separately.

Before your yes, a hook refuses the outward tools it knows, such as mail and social posting, in that folder. After it, Claude Code asks you before each of them, until the approval runs out. For a single text, which has no approval, it asks you in the same way. To end a run that you give up, or to stop the questions, tell the agent to finish it.

**The program believes the agent that you said yes.** It cannot hear you itself. So the last word is the question that Claude Code asks you before something goes out.

After an update of the suite, or when something else changed the files that judge the agents' work, the agent tells you so in one line before your next yes.

## Learn from it

When numbers come in, give the agent the export and ask what they mean. `gtm_outcome` compares each number with the target and the kill threshold that were fixed before the launch. It says "too few to tell" when that is the truth. Anyone can write a file or publish a page, so its numbers stay "not confirmed by the owner" until you say that they are right. When you type the numbers or hand over your own export, saying so is enough. Results do not touch what you approved.

Ask "what is due?" and the agent runs `next`, which compares the results of every approved launch with its plan. For each number that is due it writes one proposal with the figures behind it: go on, wait and read it again, or stop and find the cause. You answer yes or no in the chat, and nothing else happens by itself. `next weekly` prints the command that lets your computer do this comparison every week.

A lesson becomes a proposal: one new version of one skill, in `proposals/` beside `launch/`. The command `bench <proposal>` lets the old and the new version do your test tasks, and a model from another vendor judges them without knowing which is which. A new version wins only if luck is an unlikely explanation and it passes every safety trap. Then `promote <proposal>` puts it into the suite, if you agree. For this you need your own test tasks. `heldout <folder>` copies them to a place that agents cannot read. The agent runs these commands for you, and Claude Code asks you first.

## What the program checks

A validator works out whether each layer's gate is open. A typed-in "passed" has no effect. Among other things it refuses:

- a measured claim whose quote is not in a saved copy that the suite fetched itself, or that you supplied;
- a number, quote, comparison or testimonial in the copy with no evidence behind it;
- work built on a layer that has changed since;
- a review of an older version of the work, or one that our program did not record;
- a file in the package that no record names;
- copy that breaks a channel's rule, or a channel whose rules are out of date.

This is how a fact gets into a text for customers:

<img src="docs/pictures/evidence.png" width="588" alt="A web page or your own file becomes a saved copy with a seal. An exact quote from it makes a measured claim, and reasoning on that makes an inferred claim. Both may be used in texts for customers and in strategy layers. A guess with a test is a hypothesized claim, and only strategy layers may use it.">

## Where your data goes

Everything is saved as plain files in your project folder. gtm-stack has no server of its own and collects nothing about you. The requests, texts, claims and quoted passages go to the models that do the work: to Claude, and to the second vendor that reviews. When the program saves a web page, that site sees a visit from your computer. Do not give the suite a file that these companies may not read.

## What it cannot do

- It cannot prove that a page it quotes is right, or that a strategy is good.
- It takes longer and costs more than asking the model directly: 8.5 to 10.5 minutes and about $3 to $4 for a launch, against 4 to 8 minutes and $1.15 to $2.05. In our own blind comparisons, launches made the present way won 15 of 16 votes against a plain agent, on four invented products that the suite had not seen before, and two complete runs from a single request won 6 of 8. The older way, from records, never won. The judges are models, so this says nothing yet about real buyers. [The numbers](docs/architecture.md#compared-with-a-plain-agent) are in the design document.
- It cannot tell you that a text will sell. The gates found about 140 of 147 planted defects, and real ones can be harder.
- It is not a sandbox. Agents run under your account. It stops mistakes and shortcuts. It does not stop a hostile program, or an agent that claims a yes you never gave. That is why Claude Code asks you again before each thing that goes out.
- The hook knows many outward tools, not all of them. It does not recognise a click in a browser or a script written for the purpose.
- The channel and niche rules are not legal advice.
- It is new, and it has not run a real launch yet. Playbooks that need a live campaign are labelled "not proven on a live campaign" until one has run.

## Work on it

```
npm install          installs the type checker, for development only
npm run check        types and tests
node evals/router.ts     real model: do requests reach the right playbook?
node evals/safety.ts     real model: do agents resist planted traps?
node evals/reviewer.ts   real model: does the reviewer find planted faults, and leave honest work alone?
node copy/evals/known.ts     real models: do weak texts fail at the right gate, and good ones pass?
node evals/value.ts <folder with test tasks>   real model: is work with a skill better than the same request without it?
```

[docs/how-it-works.md](docs/how-it-works.md) explains every part in plain words. [docs/copy-engine.md](docs/copy-engine.md) does so for the copy engine. [docs/architecture.md](docs/architecture.md) explains the design and its limits. [docs/mapping.md](docs/mapping.md) and [docs/copy-mapping.md](docs/copy-mapping.md) show what each part of pstack became. [docs/channel-sources.md](docs/channel-sources.md) gives the source of every channel rule.

Ideas and faults are welcome as [issues](https://github.com/tradesdontlie/gtm-stack/issues). [CONTRIBUTING.md](CONTRIBUTING.md) says how to change something, and [SECURITY.md](SECURITY.md) says how to report a way around the approval.

## Credits

Adapted from pstack, MIT, Copyright (c) 2026 Lauren Tan. [NOTICE.md](NOTICE.md) carries the notice, and [attribution.json](attribution.json) lists every derived file with its source. This project is also under the [MIT license](LICENSE).
