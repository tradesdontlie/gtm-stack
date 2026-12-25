#!/usr/bin/env node
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { localHost } from "../src/host.ts";
import { askBeforeSending } from "../src/workspace.ts";
import type { Ask, Command } from "./commands/command.ts";
import { JOBS } from "./commands/jobs.ts";
import { LAUNCH } from "./commands/launch.ts";
import { OWNER_COMMANDS } from "./commands/owner.ts";
import { TOOLS } from "./commands/tools.ts";
import type { Engine } from "./engine.ts";

export const COMMANDS: Record<string, Command> = { ...JOBS, ...OWNER_COMMANDS, ...TOOLS, ...LAUNCH };

const askAtTerminal: Ask = async (question) => {
  const lines = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await lines.question(question)).trim();
  } finally {
    lines.close();
  }
};

type Setting = { engineOf?: (project: string) => Engine; isTerminal?: boolean; ask?: Ask };
export async function runCopy(args: readonly string[], { engineOf = (project) => ({ host: localHost(project) }), isTerminal = process.stdin.isTTY, ask = askAtTerminal }: Setting = {}): Promise<string> {
  const { positionals: [name = "help", ...rest], values } = parseArgs({
    args: [...args], allowPositionals: true,
    options: { in: { type: "string" }, angles: { type: "string" }, data: { type: "string" }, voice: { type: "string" }, channel: { type: "string" }, from: { type: "string" }, most: { type: "string" }, pick: { type: "boolean" } },
  });
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name]! : undefined;
  if (!command) return ["Commands:", ...Object.values(COMMANDS).map(({ usage, about, owner }) => `  ${usage}\n      ${about}${owner ? " For the owner, in their own terminal." : ""}`)].join("\n");
  if (command.owner && !isTerminal) throw new Error(`"${name}" is for a person at their own terminal. Give them the command and wait.`);
  const engine = engineOf(values.in ?? process.cwd());
  askBeforeSending(engine.host);
  return command.run(engine, rest, values, ask);
}

if (import.meta.main) {
  try {
    console.log(await runCopy(process.argv.slice(2)));
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
