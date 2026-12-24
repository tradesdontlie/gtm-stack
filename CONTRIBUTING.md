# Contributing

Thank you for looking at gtm-stack. [How gtm-stack works](docs/how-it-works.md) explains every part. Its section 17 says which file to edit for which change.

## Before you start

For a new playbook, rule or channel, open an issue first and describe the case that needs it. For a fault or a wrong sentence, a pull request is enough.

## Check your change

```
npm install
npm run check
```

This runs the type checker and all tests. It needs no account and calls no model. The scripts in `evals/` do call real models and cost money, so run them only when you changed a router text, a reviewer prompt or a skill.

## What a change needs

- **A new rule of the checker** needs a test in which a broken package fails with the name of that rule.
- **A channel or niche rule** needs an official source and its exact words in `docs/channel-sources.md`.
- **A new skill, playbook, tool or command** has to be named in `docs/how-it-works.md`. A test checks this.
- **A text adapted from pstack** keeps the notice of Lauren Tan and stands in `attribution.json`.
- **No real customer data,** also not in a test. Use invented products, and addresses that end in `.example`.
- **Plain words.** Write short sentences, and say what is measured and what is a guess.

Code that sends, posts or pays does not belong in this repository. Neither does a way for an agent to approve its own work.

## Pictures

The pictures in the guide are drawn from the `.mmd` files in `docs/pictures/`. They are saved as images because some GitHub apps show a Mermaid block as code. After a change, draw the picture again from that folder:

```
npx -p @mermaid-js/mermaid-cli mmdc -i flow.mmd -o flow.png -c style.json -s 2
```

## License

The project is under the [MIT license](LICENSE). By contributing, you agree that your change is too.
