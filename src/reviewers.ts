import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Family } from "./types.ts";

export type ReviewerConfig = {
  family: Family;
  model: string;
  /** Program and arguments. The prompt goes in on stdin, and the answer comes out on stdout. */
  command: string[];
  /** Setup files the program reads from its working folder, which is otherwise empty. */
  files?: Record<string, string>;
  /** The level for a re-check that reads one small change. In evals/pass.ts, low found 9 of 9 planted faults in about 13 seconds each (2026-12-24). */
  quick?: string;
};

/** The reviewer could not be asked or said nothing, so another one may be asked instead. An answer in the wrong form is not this. */
export class NoAnswer extends Error {}
/** Its program never ran, so nothing was paid and asking again changes nothing. */
export class CannotStart extends NoAnswer {}

/** Replaces each program's own system prompt, which describes tools and this computer. */
const ROLE = "You review the text you are given and answer in the format it asks for. You have no tools.";

export const CLAUDE_SETTINGS = {
  env: {
    // Without this, a page that contains `@C:/some/file` makes `claude` paste that file into the prompt, even with no tools.
    CLAUDE_CODE_DISABLE_ATTACHMENTS: "1",
    // Without this, `claude` also sends the prompt to a smaller model to name the session.
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  },
};

const AGY_AGENT = "gtm-reviewer";
/**
 * The last word is how long the model thinks. In evals/reviewer.ts, medium found 18 of 18 planted faults and passed 6 of 6 honest
 * records, in about 40 seconds each. High was no better and took 140, and xhigh took about 7 minutes in a real run (2026-12-24).
 */
const AGY_MODEL = "gemini-4-neon-medium";
/** Denies every action `agy` asks permission for. A deny rule beats any allow rule in the user's own settings. */
const AGY_SETTINGS = {
  toolPermission: "strict",
  permissions: {
    deny: ["command(*)", "read_file(*)", "write_file(*)", "read_url(*)", "execute_url(*)", "download_url(*)", "mcp(*)"],
  },
};

/** Reviewers that start from the user's own login and have no way to act. */
export const REVIEWERS = {
  claude: {
    family: "claude",
    model: "claude-opus-5-6",
    command: [
      "claude", "-p", "--model", "claude-opus-5-6", "--effort", "high",
      "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--safe-mode", "--disable-slash-commands",
      "--no-session-persistence", "--system-prompt", ROLE, "--settings", JSON.stringify(CLAUDE_SETTINGS),
    ],
  },
  gemini: {
    family: "gemini",
    model: AGY_MODEL,
    quick: "low",
    // Without `-p`, `agy` takes the prompt from stdin and prints the answer.
    // Plan mode is left out on purpose. It adds a request for a written plan to the prompt and takes no tool away.
    command: [
      "agy", "--agent", AGY_AGENT, "--model", AGY_MODEL, "--sandbox", "--no-server", "--disable-slash-commands",
      "--settings", JSON.stringify(AGY_SETTINGS),
    ],
    // `agy` has no flag that removes its tools. An agent with an empty tool list leaves only `manage_task`,
    // which lists and stops background tasks of the same run. There are none, because nothing can start one.
    files: {
      [`.agents/agents/${AGY_AGENT}.md`]: `---
name: ${AGY_AGENT}
description: Reads text and answers with findings. Has no tools.
tools: []
excludeDefaultComponents: true
mainAgent: true
subagent: false
commandExecutionPolicy: off
---
${ROLE}
`,
    },
  },
} satisfies Record<string, ReviewerConfig>;

/** The same reviewer with more or less time to think, for a program that has the level in the name of the model. */
export const atLevel = (reviewer: ReviewerConfig, level: string): ReviewerConfig => {
  const model = reviewer.model.replace(/-[a-z]+$/u, `-${level}`);
  return { ...reviewer, model, command: reviewer.command.map((word) => (word === reviewer.model ? model : word)) };
};

function stop(child: ChildProcess): void {
  // Windows leaves the programs a stopped program had started running.
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
  else child.kill("SIGKILL");
}

/** Runs a program with the prompt on stdin and returns what it prints. `who` names it in a message. */
export function run([program = "", ...args]: readonly string[], cwd: string, prompt: string, timeoutMs: number, who = "reviewer"): Promise<string> {
  return new Promise((done, failed) => {
    const child = spawn(program, args, { cwd, windowsHide: true });
    let answer = "";
    let errors = "";
    child.stdout.setEncoding("utf8").on("data", (text: string) => (answer += text));
    child.stderr.setEncoding("utf8").on("data", (text: string) => (errors += text));
    // A program that stops early closes its input. Its exit code tells the story.
    child.stdin.on("error", () => {});
    child.stdin.end(prompt);
    const timer = setTimeout(() => {
      stop(child);
      failed(new NoAnswer(`The ${who} "${program}" gave no answer within ${Math.round(timeoutMs / 1000)} seconds.`));
    }, timeoutMs);
    child.on("error", (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      failed(new CannotStart(error.code === "ENOENT" ? `The ${who} program "${program}" is not installed, or is not on the PATH.` : `The ${who} "${program}" could not start: ${error.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) done(answer);
      else failed(new NoAnswer(`The ${who} "${program}" stopped with code ${code}. It said: ${(errors.trim() || answer.trim()).slice(-300) || "nothing"}`));
    });
  });
}

/** Starts the reviewer in a temporary folder and returns what it prints. */
export async function askReviewer(reviewer: ReviewerConfig, prompt: string, timeoutMs: number): Promise<string> {
  const folder = mkdtempSync(join(tmpdir(), "gtm-review-"));
  try {
    for (const [path, text] of Object.entries(reviewer.files ?? {})) {
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), text);
    }
    const answer = await run(reviewer.command, folder, prompt, timeoutMs);
    if (!answer.trim()) throw new NoAnswer(`The reviewer "${reviewer.command[0]}" stopped without saying anything.`);
    // `claude` adds the account's email address to every prompt and has no switch for it. It must not reach a record or another vendor.
    return answer.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gu, (address) => (prompt.includes(address) ? address : "[address removed]"));
  } finally {
    try {
      rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // A program that is still closing can hold the folder. A leftover temporary folder must not void the review.
    }
  }
}
