#!/usr/bin/env node
import { rmSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { approvalState } from "./approval.ts";
import { autogtm, setUp, type Run } from "./autogtm.ts";
import { bench, importHeldout, promote, type BenchDeps } from "./bench.ts";
import { doctor } from "./doctor.ts";
import { localHost } from "./host.ts";
import { LAYER_IDS, LAYERS } from "./layers.ts";
import { RUN_FILE } from "./paths.ts";
import { isPlan, readPlan } from "./plan.ts";
import { isProtected } from "./protected.ts";
import { next } from "./next.ts";
import { acceptTasks, changedChecks, knownChecks } from "./owner.ts";
import { REGISTRY_FILE } from "./registry.ts";
import { validate } from "./validate.ts";
import { CONFIG_FILE, context, describeProblems, openPackage, ownerCommand, readConfig, reviewers, saveJson, type Host } from "./workspace.ts";

// Commands for a terminal. Nobody needs one for a launch: agents use the tools in tools.ts, and the owner says yes in the chat.

type Command = { usage: string; about: string; run: (host: Host, args: string[], models: Models) => Done | Promise<Done> };
type Done = { text: string; ok: boolean };
/** Stand-ins, so that a test needs no real model and no AutoGTM. */
type Models = Pick<BenchDeps, "writer" | "judge"> & { autogtm?: Run };
const good = (text: string): Done => ({ text, ok: true });

const need = (args: string[], what: string): string => {
  if (!args[0]) throw new Error(`Say which ${what}.`);
  return args[0];
};

const COMMANDS: Record<string, Command> = {
  next: {
    usage: "next [accept|refuse <proposal>] [weekly]", about: "Compare the results of every approved launch with its plan, and propose the next change. weekly shows how to run it each week.",
    run: (host, args) => next(host, args),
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
          text: [...points.map(({ id, file, words, problem, stops }) => `${stops ? "stops  " : "       "} ${id} ${file}: ${words ? `"${words.slice(0, 120)}" ` : ""}${problem}`), "", `Checked ${saved?.round ?? 0} times. Approval: ${state}.`, ...(state !== "none" && problems.length ? [`These stop an approval:\n${describeProblems(problems)}`] : [])].join("\n"),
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
          ...(problems.length ? [`These stop an approval:\n${describeProblems(problems)}`] : []),
        ].join("\n"),
      };
    },
  },
  brief: {
    usage: "brief <product>", about: "Print the brief from the records. Read this before you say yes.",
    run: (host, args) => {
      const pkg = openPackage(host, need(args, "product"));
      const { brief, yes, state, problems } = approvalState(host, pkg);
      if (state === "none") throw new Error("There is no approval to read yet.");
      if (!brief) throw new Error(`Say no. The brief does not match the records:\n${describeProblems(problems)}`);
      if (problems.length) return { ok: false, text: `${brief}\nDO NOT SAY YES YET:\n${describeProblems(problems)}` };
      return good(`${brief}\n${yes ? `You said yes to this on ${yes.at.slice(0, 10)}: "${yes.words}"` : "To agree, say yes to your agent in the chat, in your own words. If you do not agree, say what should change."}`);
    },
  },
  record: {
    usage: "record <product>", about: "Print the record behind the brief: the evidence, the guesses, the reviews and the smaller weak points.",
    run: (host, args) => {
      const { record, state, problems } = approvalState(host, openPackage(host, need(args, "product")));
      if (state === "none") throw new Error("There is no approval, so there is no record yet.");
      if (!record) throw new Error(`There is no record that fits this package:\n${describeProblems(problems)}`);
      return problems.length ? { ok: false, text: `${record}\nDO NOT SAY YES YET:\n${describeProblems(problems)}` } : good(record);
    },
  },
  verify: {
    usage: "verify <product>", about: "Check that your yes still fits the package and the brief.",
    run: (host, args) => {
      const pkg = openPackage(host, need(args, "product"));
      const { state, approval, problems, yes } = approvalState(host, pkg);
      return {
        ok: state === "approved",
        text: [
          `Approval: ${state}`, ...(yes ? [`You said on ${yes.at.slice(0, 10)}: "${yes.words}"`] : []),
          ...(state === "approved" ? [
            `At most $${approval!.spendCapUsd}, until ${approval!.expires}, and only this:`,
            ...approval!.actions.map(({ type, channel, asset }) => `- ${type} on ${channel}${asset ? `, with the text ${asset}` : ""}`),
          ] : []),
          ...(problems.length ? [describeProblems(problems)] : []),
        ].join("\n"),
      };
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
      acceptTasks(host);
      return good([
        `Added ${names.length} tasks to ${join(host.home, "heldout")}.`,
        "Move the folder you added them from to a place where no agent works.",
      ].join("\n"));
    },
  },
  bench: {
    usage: "bench <proposal>", about: "Compare a skill from proposals/ with the current one, blind, on your test tasks.",
    run: async (host, args, models) => {
      const changed = changedChecks(host);
      const lines = changed.length ? [`These checks changed since you last said yes, so look at them first when you did not update the suite: ${changed.join(", ")}.`, ""] : [];
      const id = need(args, "proposal");
      const { result } = await bench(host.plugin, host.home, id, { sealer: host.sealer, now: host.now, isProtected, project: host.project, known: knownChecks(host).heldout, ...models, say: (line) => void lines.push(line) });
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
    usage: "finish", about: "End a run that you give up, or stop the questions of the hook after your yes.",
    run: (host) => {
      rmSync(join(host.project, RUN_FILE), { force: true });
      return good("No run is active in this folder, so the hook allows outward actions again. The next work on a package that is not approved starts a run.");
    },
  },
};

const HELP = [
  "gtm: commands of gtm-stack for a terminal", "",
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
