# gtm-stack

Give it a product and a niche. Agents research the market, design the offer, draft the launch and check their own work. You get one launch package and a brief that starts with what you have to decide. For single texts, such as emails, posts and answers, its copy engine finds what is worth writing, writes several versions, takes them through seven gates and puts the best ones on one page for you.

You do two things for a launch. You ask for it, and you sign it. Nothing in between waits for you. The suite publishes, sends and buys nothing. A person reads the brief, signs that exact package, and carries it out.

**New here? Read [How gtm-stack works](docs/how-it-works.md).** It explains the router, the playbooks, the checks and your approval in plain words, with pictures.

It is a Claude Code plugin that adapts [pstack](https://github.com/cursor/plugins/tree/main/pstack) by Lauren Tan from software engineering to go-to-market work. See [Credits](#credits).

## What you need

- Claude Code
- Node 22.18 or newer. There is nothing else to install: the suite has no runtime dependencies.
- OpenSSH, for your signature. Windows 11, macOS and most Linux systems have it.
- Recommended: the command-line program of a second model vendor, so that a different model reviews the work. The suite knows `claude` and `gemini` (the Antigravity program, `agy`). With one vendor, the brief marks every review as weaker.

## How it works

<img src="docs/pictures/flow.png" width="273" alt="You type a request. The router picks the kind of job and opens one playbook. Skills explain each step. The program saves the work or refuses it. When every check passes, it writes the brief. You sign it or send it back, and a person carries it out.">

Yellow is a person, blue is code, and the rest is the AI.

Text files tell the AI what to do. Code checks what it did. You decide what goes out. [The guide](docs/how-it-works.md) explains each step.

For a launch, a second Claude session first writes the whole package in its own words, from your request, your files and the web: one page for you, the two or three texts that your first buyers meet, and a file with every sum and source. Then the program checks it. It opens each page that the package names, looks up every statement, works out every sum, and hands the AI at most twelve points to repair, the worst first. You cannot be asked to sign while a text tells buyers something that is neither proven nor worded as an assumption or as a promise of yours.

## Set it up

Download gtm-stack and install the plugin from that folder. This needs Claude Code 2.1.275 or newer:

```
git clone https://github.com/tradesdontlie/gtm-stack
claude plugin install gtm-stack --marketplace ./gtm-stack
```

Keep the folder, because your own commands run from there. To try the suite for one session without installing it, use `claude --plugin-dir ./gtm-stack`.

Then run one command yourself, in your own terminal and in the gtm-stack folder:

```
node src/cli.ts setup
```

It checks the computer and makes your signing key. Choose a passphrase that no program knows, and type it twice. The third time you type it, you sign the list of the files that judge the agents' work, such as the validator, the hook, the reviewers' instructions and the channel rules. At the end it shows the fingerprint of your key. Write that down.

An agent must not do this for you, because your key is what stops an agent from approving its own work. If you stop halfway, run the command again. It trusts a key only when you have just made it or have just opened it with your passphrase.

**After an update of the suite,** run `setup` again. It names the files that changed before you sign. The list is kept in `~/.gtm-stack`, so one signature holds for this folder and for the installed copy.

**Later, before you let the suite improve its own skills,** add your own test tasks. `node src/cli.ts heldout <folder>` copies them to a place that agents cannot read. Then run `setup` once more, because your signature also covers these tasks. Until then only a benchmark waits, and no approval.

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

<img src="docs/pictures/approval.png" width="384" alt="Four steps. The AI asks for an approval. The program checks everything and refuses, or writes the brief. Then you run one command. It shows the brief, takes your signature and gives you the finished texts.">

In the folder of the launch, in your own terminal:

```
node <path to gtm-stack>/src/cli.ts sign <product>
```

The agent gives you this command in full. It prints the brief and asks for your passphrase. To agree, type it. To refuse, press Ctrl+C. Then it asks for the links, names and addresses that only you have, writes the finished texts to `texts/<product>/`, and shows the fingerprint of your key. Compare that with the one you wrote down.

Read the brief that this command prints, and not a brief in the chat. The command makes it from the records and checks it. If something still stops a signature, it says so and asks for no passphrase.

The brief starts with the decision. It keeps three things apart:

- **What you decide by signing.** A text promises something that nobody had decided, such as a new price. The agent proposes one answer.
- **What you have to find out first.** Only a question whose answer changes what goes out, and that nobody but you can answer. Often there is none.
- **What we assume.** Everything else that is open, with the day on which it is checked. You read it and answer nothing.

`record <product>` prints the evidence and the reviews behind the brief, and the drafts that were not taken. `brief`, `verify` and `texts` do the parts of `sign` one at a time.

Your signature covers the exact package, the exact list of actions, a spend cap, an end date and the weak points in the brief. Any later change to any of them breaks it. If an agent prepares another approval while you read, the command on your screen signs nothing usable.

Once you have signed, the program refuses to change that package. The next phase, or a correction, starts as a copy with a new product ID. The copy keeps the evidence and the reviews, and it needs its own signature.

Until you sign, a hook refuses the outward tools it knows, such as mail and social posting, in that folder. Once you have signed, it asks you about each of them instead, until the approval runs out. To end a run that you give up, or to stop the questions, use `node <path to gtm-stack>/src/cli.ts finish`.

## Learn from it

When numbers come in, give the agent the export and ask what they mean. `gtm_outcome` compares each number with the target and the kill threshold that were fixed before the launch. It says "too few to tell" when that is the truth. Anyone can write a file or publish a page, so its numbers stay "not confirmed by the owner" until you have read the saved copy and signed it with the command that is printed. Results do not touch what you signed.

`node <path to gtm-stack>/src/cli.ts next` compares the results of every signed launch with its plan. For each number that is due it writes one proposal with the figures behind it: go on, wait and read it again, or stop and find the cause. You answer in your terminal with `next accept` or `next refuse`, and nothing else happens by itself. `next weekly` prints the command that lets your computer do this comparison every week.

A lesson becomes a proposal: one new version of one skill, in `proposals/` beside `launch/`. In that project folder, `node <path to gtm-stack>/src/cli.ts bench <proposal>` lets the old and the new version do your test tasks, and a model from another vendor judges them without knowing which is which. A new version wins only if luck is an unlikely explanation and it passes every safety trap. Then `promote <proposal>` puts it into the copy of gtm-stack that you named in the command, if you agree. Name the folder that you installed the plugin from, because an update can replace any other copy. A skill that changed in any other way stops every approval until you undo the change or sign the list again.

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
- It is not a sandbox. Agents run under your account. It stops mistakes, shortcuts and self-approval, and it makes tampering visible if you compare the fingerprint. It does not stop a hostile program.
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
