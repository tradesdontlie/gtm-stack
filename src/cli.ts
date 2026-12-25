#!/usr/bin/env node
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { approvalState } from "./approval.ts";
import { publishable } from "./asset-text.ts";
import { autogtm, setUp, type Run } from "./autogtm.ts";
import { bench, importHeldout, promote, type BenchDeps } from "./bench.ts";
import { shortDigest } from "./canonical.ts";
import { doctor } from "./doctor.ts";
import { localHost } from "./host.ts";
import { LAYER_IDS, LAYERS } from "./layers.ts";
import { RUN_FILE } from "./paths.ts";
import { isPlan, readPlan, textsOf } from "./plan.ts";
import { checkProtected, isProtected } from "./protected.ts";
import { next } from "./next.ts";
import { sealList, setup, sign } from "./owner.ts";
import { REGISTRY_FILE } from "./registry.ts";
import { keyFile, signCommand } from "./signature.ts";
import { localTerminal, type Terminal } from "./terminal.ts";
import { validate } from "./validate.ts";
import { CONFIG_FILE, context, describeProblems, lockFile, openPackage, ownerCommand, readConfig, reviewers, saveJson, signersFile, type Host } from "./workspace.ts";

// The owner's commands. Agents use the tools in tools.ts.

type Command = { usage: string; about: string; run: (host: Host, args: string[], models: Models) => Done | Promise<Done> };
type Done = { text: string; ok: boolean };
/** Stand-ins, so that a test needs no real model and no AutoGTM. */
type Models = Pick<BenchDeps, "writer" | "judge"> & { autogtm?: Run; terminal?: Terminal };
const good = (text: string): Done => ({ text, ok: true });

const need = (args: string[], what: string): string => {
  if (!args[0]) throw new Error(`Say which ${what}.`);
  return args[0];
};

const COMMANDS: Record<string, Command> = {
  setup: {
    usage: "setup", about: "Check this machine, repair it, create your key and sign the protected list. Once, before the first launch.",
    run: (host, _, models) => setup(host, models.terminal ?? localTerminal()),
  },
  sign: {
    usage: "sign <product>", about: "Read the brief, sign it, and get the final texts with your links and names filled in.",
    run: (host, args, models) => sign(host, need(args, "product"), models.terminal ?? localTerminal()),
  },
  next: {
    usage: "next [accept|refuse <proposal>] [weekly]", about: "Compare the results of every signed launch with its plan, and propose the next change. weekly shows how to run it each week.",
    run: (host, args, models) => next(host, args, models.terminal ?? localTerminal()),
  },
  check: {
    usage: "check <product>", about: "Show what is still open: the points of the last check, or the gate of each layer and every problem.",
    run: (host, args) => {
      const pkg = openPackage(host, need(args, "product"));
      const { state, problems } = approvalState(host, pkg);
      if (isPlan(pkg)) {
        const { points, saved } = readPlan(host, pkg);
        return {
          ok: state !== "none" && !problems.length,
          text: [...points.map(({ id, file, words, problem, stops }) => `${stops ? "stops  " : "       "} ${id} ${file}: ${words ? `"${words.slice(0, 120)}" ` : ""}${problem}`), "", `Checked ${saved?.round ?? 0} times. Approval: ${state}.`, ...(state !== "none" && problems.length ? [`These stop a signature:\n${describeProblems(problems)}`] : [])].join("\n"),
        };
      }
      const report = validate(pkg, context(host, pkg));
      const left = report.blocks.launch.filter((problem) => !report.problems.includes(problem));
      return {
        ok: report.blocks.launch.length === 0 && problems.length === 0,
        text: [
          ...LAYER_IDS.map((id) => `${LAYERS[id].title.padEnd(22)} ${report.gates[id].result}`), "",
          report.problems.length ? `Problems:\n${describeProblems(report.problems)}` : "No rule is broken.",
          left.length ? `Still needed before a launch:\n${describeProblems(left)}` : "Nothing else is needed before a launch.",
          `Weak points: ${report.weak.length}. Approval: ${state}.`,
          ...(problems.length ? [`These stop a signature:\n${describeProblems(problems)}`] : []),
        ].join("\n"),
      };
    },
  },
  brief: {
    usage: "brief <product>", about: "Print the brief from the records, and how to sign it. Read this before you sign.",
    run: (host, args) => {
      const pkg = openPackage(host, need(args, "product"));
      const { brief, howTo, state, problems } = approvalState(host, pkg);
      if (state === "none") throw new Error("There is no approval to read yet.");
      if (!brief) throw new Error(`Do not sign. The brief does not match the records:\n${describeProblems(problems)}`);
      if (problems.length) return { ok: false, text: `${brief}\nDO NOT SIGN YET:\n${describeProblems(problems)}` };
      return good(state === "signed and valid" ? `${brief}\nYou have signed this.` : `${brief}\n${howTo}`);
    },
  },
  record: {
    usage: "record <product>", about: "Print the record behind the brief: the evidence, the guesses, the reviews and the smaller weak points.",
    run: (host, args) => {
      const { record, state, problems } = approvalState(host, openPackage(host, need(args, "product")));
      if (state === "none") throw new Error("There is no approval, so there is no record yet.");
      if (!record) throw new Error(`There is no record that fits this package:\n${describeProblems(problems)}`);
      return problems.length ? { ok: false, text: `${record}\nDO NOT SIGN YET:\n${describeProblems(problems)}` } : good(record);
    },
  },
  verify: {
    usage: "verify <product>", about: "Check your signature against the package, the brief and the protected list.",
    run: (host, args) => {
      const pkg = openPackage(host, need(args, "product"));
      const { state, approval, problems, fingerprint } = approvalState(host, pkg);
      const signed = fingerprint ? [`Signed with key ${fingerprint}`, "Compare it with the fingerprint you wrote down. If they differ, someone else signed."] : [];
      return {
        ok: state === "signed and valid",
        text: [
          `Approval: ${state}`, ...signed,
          ...(state === "signed and valid" ? [
            `At most $${approval!.spendCapUsd}, until ${approval!.expires}, and only this:`,
            ...approval!.actions.map(({ type, channel, asset }) => `- ${type} on ${channel}${asset ? `, with the text ${asset}` : ""}`),
          ] : []),
          ...(problems.length ? [describeProblems(problems)] : []),
        ].join("\n"),
      };
    },
  },
  texts: {
    usage: "texts <product>", about: "Write the signed texts to texts/<product>/, ready to use.",
    run: (host, args) => {
      const pkg = openPackage(host, need(args, "product"));
      const { state, approval, problems } = approvalState(host, pkg);
      if (state !== "signed and valid") throw new Error([`No text is ready to go out, because the approval is ${state}.`, ...(problems.length ? [describeProblems(problems)] : [])].join("\n"));
      const folder = join(host.project, "texts", basename(pkg.root));
      const texts = textsOf(pkg).filter(({ id }) => approval!.actions.some(({ asset }) => asset === id));
      mkdirSync(folder, { recursive: true });
      const lines = texts.map(({ file, text }) => {
        const path = join(folder, file);
        // The owner fills in blanks there, so a second run must not take their words away.
        if (existsSync(path)) return `- kept as you have it: ${path}`;
        writeFileSync(path, publishable(text));
        return `- ${path}`;
      });
      return good(["These are the texts you signed, without the marks for evidence. Fill in what stands in square brackets, and change nothing else:", "", ...lines].join("\n"));
    },
  },
  "key-help": {
    usage: "key-help", about: "Show how to create your signing key.",
    run: (host) => good([
      "Do this yourself, in your own terminal. An agent must not do it for you.", "",
      "1. Create a key. Choose a passphrase that no program knows:", "",
      `   ssh-keygen -t ed25519 -C approver -f "${keyFile()}"`, "",
      "2. Trust that key and no other. In PowerShell:", "",
      `   [IO.File]::WriteAllText("${signersFile(host)}", "approver " + (Get-Content -Raw "${keyFile()}.pub"))`, "",
      "   In bash:", "",
      `   (printf 'approver '; cat "${keyFile()}.pub") > "${signersFile(host)}"`, "",
      "3. Write down the fingerprint, on paper or in your password manager:", "",
      `   ssh-keygen -lf "${keyFile()}.pub"`, "",
      "Do not add the key to ssh-agent. Any program could then sign as you.",
    ].join("\n")),
  },
  lock: {
    usage: "lock", about: "Seal the protected files as they are now, ready for you to sign.",
    run: (host) => {
      const { file, text, lock, changed } = sealList(host);
      return good([
        `Sealed ${Object.keys(lock.files).length} protected files of ${host.plugin} in ${file}, ${Object.keys(lock.benchmarked).length} that may also change through a benchmark, and ${Object.keys(lock.heldout).length} held-out tasks.`,
        changed ? `Changed since you last signed:\n${changed.join("\n") || "- nothing"}` : "There is no signed list to compare with, so every file counts as new.",
        "Your signature accepts all of it. Review it first (git diff shows the changes). Then sign:", "",
        `   ${signCommand(file, "gtm-protected", shortDigest(text))}`,
      ].join("\n"));
    },
  },
  config: {
    usage: "config [reviewers <name>...]", about: "Show or choose the reviewers, best first.",
    run: (host, [key, ...values]) => {
      if (key === "reviewers" && values.length) {
        const unknown = values.filter((name) => !Object.hasOwn(reviewers(host), name));
        if (unknown.length) throw new Error(`Not a known reviewer: ${unknown.join(", ")}. The choices are ${Object.keys(reviewers(host)).join(", ")}.`);
        saveJson(host.home, CONFIG_FILE, { ...readConfig(host), reviewers: values });
      } else if (key) throw new Error("Use: config reviewers <name>...");
      return good(JSON.stringify(readConfig(host), null, 2));
    },
  },
  doctor: {
    usage: "doctor", about: "Check that this machine is ready.",
    run: (host) => {
      const { ready, checks } = doctor(host);
      return { ok: ready, text: checks.map((c) => `${c.ok ? "ok     " : "missing"} ${c.name}: ${c.found}${c.fix ? `\n        ${c.fix}` : ""}`).join("\n") };
    },
  },
  heldout: {
    usage: "heldout <folder>", about: "Add your own test tasks for new versions of a skill. Agents never see them.",
    run: (host, args) => {
      const names = importHeldout(need(args, "folder"), host.home);
      return good([
        `Added ${names.length} tasks to ${join(host.home, "heldout")}.`,
        "Move the folder you added them from to a place where no agent works.",
        `A benchmark uses only tasks that you signed, so sign again: ${ownerCommand(host, "setup")}`,
      ].join("\n"));
    },
  },
  bench: {
    usage: "bench <proposal>", about: "Compare a skill from proposals/ with the current one, blind, on your test tasks.",
    run: async (host, args, models) => {
      const { problems, heldout = {} } = checkProtected(host.plugin, lockFile(host), signersFile(host), host.sealer);
      if (problems.length) throw new Error(`A benchmark needs judges that you signed:\n${describeProblems(problems)}`);
      const lines: string[] = [];
      const id = need(args, "proposal");
      const { result } = await bench(host.plugin, host.home, id, { sealer: host.sealer, now: host.now, isProtected, project: host.project, signed: heldout, ...models, say: (line) => void lines.push(line) });
      if (result === "promoted") lines.push("", `   ${ownerCommand(host, "promote", id)}`);
      return good(lines.join("\n"));
    },
  },
  promote: {
    usage: "promote <proposal>", about: "Put a proposal that won its benchmark in the place of the old version.",
    run: (host, args) => {
      const target = promote(host.plugin, need(args, "proposal"), { sealer: host.sealer, project: host.project, isProtected });
      return good([
        `${target} in ${host.plugin} now has the text that won. Commit it together with ${REGISTRY_FILE}, which proves the win.`,
        "Agents use it from their next session. If you installed the plugin from another place than this folder, install it again from here.",
      ].join("\n"));
    },
  },
  autogtm: {
    usage: "autogtm <create|status|outcomes> <product> [site]", about: "Rehearse an approved package in AutoGTM. Nothing is sent.",
    run: (host, args, models) => good(args[0] === "setup" ? setUp(host, args.slice(1)) : autogtm(host, args, models.autogtm)),
  },
  finish: {
    usage: "finish", about: "End a run that you give up, or stop the questions of the hook after you signed.",
    run: (host) => {
      rmSync(join(host.project, RUN_FILE), { force: true });
      return good("No run is active in this folder, so the hook allows outward actions again. The next work on a package that is not signed starts a run.");
    },
  },
};

const HELP = [
  "gtm: the owner's commands for gtm-stack", "",
  ...Object.values(COMMANDS).map(({ usage, about }) => `  ${usage.padEnd(52)} ${about}`), "",
  "  --in <folder>                                        The folder that holds launch/. The current folder if left out.",
].join("\n");

/** Runs one command and returns what to print and the exit code. */
export async function runCli(argv: string[], makeHost: (project: string) => Host = localHost, models: Models = {}): Promise<{ text: string; code: number }> {
  try {
    const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { in: { type: "string", default: process.cwd() }, help: { type: "boolean" } } });
    const [name = "", ...args] = positionals;
    const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
    if (!command || values.help) return { text: HELP, code: command || values.help || !name ? 0 : 2 };
    const { text, ok } = await command.run(makeHost(values.in), args, models);
    return { text, code: ok ? 0 : 1 };
  } catch (error) {
    return { text: (error as Error).message, code: 2 };
  }
}

if (import.meta.main) {
  const { text, code } = await runCli(process.argv.slice(2));
  console.log(text);
  process.exitCode = code;
}
