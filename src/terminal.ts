import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";

/** The owner's own terminal. A command that signs works only there, because a person has to be at the keys. */
export type Terminal = {
  interactive: boolean;
  say: (text: string) => void;
  ask: (question: string) => Promise<string>;
  /** Starts a program that talks to the person itself, such as `ssh-keygen` asking for the passphrase. This program never sees it. */
  run: (program: string, args: readonly string[]) => boolean;
  /** The same, for a program whose answer we need. Gives what it printed, or null when it failed. */
  read: (program: string, args: readonly string[]) => string | null;
};

export const localTerminal = (): Terminal => ({
  interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
  say: (text) => console.log(text),
  ask: async (question) => {
    const lines = createInterface({ input: process.stdin, output: process.stdout });
    try {
      return (await lines.question(question)).trim();
    } finally {
      lines.close();
    }
  },
  run: (program, args) => spawnSync(program, args, { stdio: "inherit" }).status === 0,
  read: (program, args) => {
    const { status, stdout } = spawnSync(program, args, { stdio: ["inherit", "pipe", "inherit"], encoding: "utf8" });
    return status === 0 ? stdout : null;
  },
});

export function needPerson({ interactive }: Terminal): void {
  if (!interactive) throw new Error("This command works only for a person at a terminal. An agent gives the owner the command and stops.");
}
