# gtm-stack

Give it a product and a niche. Agents research the market, design the offer, draft the launch and check their own work. You get one launch package and a brief that starts with what you have to decide.

The suite publishes, sends and buys nothing. A person reads the brief, signs that exact package, and carries it out.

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

A strategy is built in nine layers. A layer opens only when the layers above it have passed their checks:

<img src="docs/pictures/layers.png" width="473" alt="Market, ideal customer, positioning and monetization follow each other. Then come channels and demand, sales, and retention side by side. All of them lead to learning.">

## Set it up

Download gtm-stack and install the plugin from that folder. This needs Claude Code 2.1.275 or newer:

```
git clone https://github.com/tradesdontlie/gtm-stack
claude plugin install gtm-stack --marketplace ./gtm-stack
```

Keep the folder, because your own commands run from there. To try the suite for one session without installing it, use `claude --plugin-dir ./gtm-stack`.

Then do these things yourself, in your own terminal and in the gtm-stack folder, before the first launch. An agent must not do them for you, because they are what stops an agent from approving its own work.

1. **Create your signing key.** `node src/cli.ts key-help` prints the exact steps. Choose a passphrase that no program knows, and write down the fingerprint.
2. **Sign the protected list.** `node src/cli.ts lock` seals the files that judge the agents' work: validator, schemas, hook, reviewer prompts, channel rules and more. It then prints the signing command. The seal is kept in `~/.gtm-stack`, so it holds for this folder and for the installed copy alike. After an update of the suite, look at what changed and do this step again.
3. **Check the machine.** `node src/cli.ts doctor` lists what is ready and what is missing.
4. **Later, add your own test tasks**, before you let the suite improve its own skills. `node src/cli.ts heldout <folder>` copies them to a place that agents cannot read. Then do step 2 again, because your signature also covers these tasks. Until then only a benchmark waits, and no approval.

## Use it

In the folder where the launch should live, ask for what you want:

```
Use gtm-mode. Take Glaze Log, our recipe keeper for pottery studios, from zero to a launch package.
```

`gtm-mode` picks one of 19 playbooks: a full launch, a market study, a price or message test, a funnel diagnosis and others. `/gtm-stack:gtm-help` shows what to type for each kind of question.

The work lands in `launch/<product>/`. Everything in it is a plain file that you can read and compare.

## Approve it

<img src="docs/pictures/approval.png" width="384" alt="Seven steps. The AI asks for an approval. The program checks everything and refuses, or writes the brief. Then you read the brief, sign it, verify the fingerprint and take out the approved texts.">

In the folder of the launch:

```
node <path to gtm-stack>/src/cli.ts brief <product>     read this first
node <path to gtm-stack>/src/cli.ts record <product>    the evidence and the reviews behind it, for looking things up
ssh-keygen -Y sign ...                                   the full command stands below the brief
node <path to gtm-stack>/src/cli.ts verify <product>    compare the fingerprint with yours
node <path to gtm-stack>/src/cli.ts texts <product>     write the signed texts to texts/<product>/
```

Read the brief that this command prints, and not a brief in the chat. The command makes it from the records and checks it. If something still stops a signature, it says so and gives no signing command.

The brief also lists what only you can settle. Where you had not decided something, such as the price or how to cancel, the agent proposes an answer, and by signing you decide it. Links, names and addresses that only you have stand in the texts in square brackets. Fill them in before anything goes out, in the files that `texts` writes.

Your signature covers the exact package, the exact list of actions, a spend cap, an end date and the weak points in the brief. Any later change to any of them breaks it. If an agent prepares another approval while you read, the command on your screen signs nothing usable.

Once you have signed, the program refuses to change that package. The next phase, or a correction, starts as a copy with a new product ID. The copy keeps the evidence and the reviews, and it needs its own signature.

When the launch is over, `node <path to gtm-stack>/src/cli.ts finish` ends the run. Until then a hook refuses the outward tools it knows, such as mail and social posting, in that folder.

## Learn from it

When numbers come in, give the agent the export and ask what they mean. `gtm_outcome` compares each number with the target and the kill threshold that were fixed before the launch. It says "too few to tell" when that is the truth. Anyone can write a file or publish a page, so its numbers stay "not confirmed by the owner" until you have read the saved copy and signed it with the command that is printed. Results do not touch what you signed.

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
- It is slower and costs more than asking the model directly. In our own blind comparisons a plain agent won against the first three launch packages, the fourth ended two votes to two, and the suite was slightly ahead in a funnel diagnosis. [The numbers](docs/architecture.md#compared-with-a-plain-agent) are in the design document. Use the suite when somebody has to answer for what goes out.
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
node evals/value.ts <folder with test tasks>   real model: is work with a skill better than the same request without it?
```

[docs/how-it-works.md](docs/how-it-works.md) explains every part in plain words. [docs/architecture.md](docs/architecture.md) explains the design and its limits. [docs/mapping.md](docs/mapping.md) shows what each part of pstack became. [docs/channel-sources.md](docs/channel-sources.md) gives the source of every channel rule.

Ideas and faults are welcome as [issues](https://github.com/tradesdontlie/gtm-stack/issues). [CONTRIBUTING.md](CONTRIBUTING.md) says how to change something, and [SECURITY.md](SECURITY.md) says how to report a way around the approval.

## Credits

Adapted from pstack, MIT, Copyright (c) 2026 Lauren Tan. [NOTICE.md](NOTICE.md) carries the notice, and [attribution.json](attribution.json) lists every derived file with its source. This project is also under the [MIT license](LICENSE).
