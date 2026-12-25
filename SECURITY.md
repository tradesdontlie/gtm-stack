# Security

## Report a problem

Please do not open a public issue for a security problem. Use **Report a vulnerability** on the [Security page](https://github.com/tradesdontlie/gtm-stack/security) of this repository. Say what you did, what happened, and which version you used.

## What counts

- A way for an agent to approve its own work, or to change a package after the owner's yes without notice.
- A way past a check: a quote, number or review that the program accepts although it is false.
- A way for a web page or a file to make an agent or a reviewer act.
- A way for agents to read or change the private folder `~/.gtm-stack` with ordinary tools.
- Private data that ends up in a package, a log or a request where it does not belong.

## Known limits

gtm-stack is not a sandbox. Agents run under your own account. The design stops mistakes and shortcuts. The program believes the agent that you said yes, and Claude Code asks you again before each tool that publishes, sends or buys. It does not stop a hostile program that runs on your computer. The hook knows many ways to publish something, but not all of them. [Section 12 of the guide](docs/how-it-works.md#12-what-holds-the-agents-back) explains this.

Only the newest version gets fixes.
