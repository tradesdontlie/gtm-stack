import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { supply } from "./capture.ts";
import { appendDecision } from "./ledger.ts";
import { isPlan, readPlan } from "./plan.ts";
import { CLAUDE_SETTINGS, NoAnswer, run } from "./reviewers.ts";
import { EXTRAS_FOLDER, PLAN_FOLDER } from "./store.ts";
import { openPackage, packageRoot, save, type Host } from "./workspace.ts";

// The first version of a launch comes from a session of its own: the request, the owner's files, ten lines of advice and the web, and nothing of this suite.
// On 14 products that it had not seen, packages written that way won 52 of 56 blind votes against a plain agent (2026-12-24). Three attempts to improve the
// advice, or to fix the names and the form of the files, won fewer. So the writer names its files as it likes, and the program sorts them.

const TASK_FILE = "skills/gtm-mode/launch-writer.txt";
const TOOLS = ["Read", "Write", "Edit", "Glob", "Grep", "WebSearch", "WebFetch", "Agent"];

/**
 * It reads and writes in its own temporary folder and reads the web. It has no program to run, and none of the user's settings, so no right that was given for other work.
 */
export const WRITER: readonly string[] = [
  "claude", "-p", "--model", "claude-opus-5-6", "--effort", "medium",
  "--tools", TOOLS.join(","), "--allowedTools", "WebSearch,WebFetch,Agent", "--permission-mode", "acceptEdits",
  "--strict-mcp-config", "--setting-sources", "", "--safe-mode", "--disable-slash-commands", "--no-session-persistence",
  "--max-budget-usd", "15", "--settings", JSON.stringify(CLAUDE_SETTINGS),
];
const WRITING_MS = 20 * 60_000;

export type Written = { files: string[]; seconds: number; extras?: string[]; stopped?: string } | { files: []; stopped: string; task: string };

/** The task as the writer gets it. A session that has to write by itself gets the same one. */
export const taskFor = (host: Host, request: string): string => readFileSync(join(host.plugin, TASK_FILE), "utf8").replace("{request}", () => request.trim());

/** Has the package written, and puts the files into the folder `plan`. When the writer stops early, what it finished counts. */
export async function writePlan(host: Host, product: string, request: string, timeoutMs = WRITING_MS): Promise<Written> {
  const root = packageRoot(host, product);
  const started = performance.now();
  const mustBeEmpty = (): void => {
    if (isPlan(openPackage(host, product))) throw new Error(`The folder ${PLAN_FOLDER} already has files, so nothing was written. Change them there and call gtm_check. To start over, take a new product ID.`);
  };
  mustBeEmpty();
  const task = taskFor(host, request);
  const folder = mkdtempSync(join(tmpdir(), "gtm-write-"));
  try {
    for (const name of ["owner", "launch"]) mkdirSync(join(folder, name));
    const given = readPlan(host, openPackage(host, product)).sources.filter(({ by }) => by === "owner");
    for (const { name, raw } of given) writeFileSync(join(folder, "owner", name), raw);
    // What the owner says in the request counts as their word, so the check has to find it.
    writeFileSync(join(folder, "request.txt"), request);
    if (!given.some(({ raw }) => raw === request)) supply(root, join(folder, "request.txt"), "request", "What the owner asked for, as the agent passed it on", host);

    const stopped = await run(host.writer ?? WRITER, folder, task, timeoutMs, "writer").then(() => undefined, (error: unknown) => {
      if (error instanceof NoAnswer) return error.message;
      throw error;
    });
    const launch = join(folder, "launch");
    const made = existsSync(launch) ? readdirSync(launch, { withFileTypes: true, recursive: true }).filter((entry) => entry.isFile()).map((entry) => relative(launch, join(entry.parentPath, entry.name))).sort() : [];
    // Only texts can be checked. A folder holds what belongs together, such as a script and how to run it, so it stays together.
    const isText = (path: string): boolean => /^[\w.-]+\.(?:md|txt|html?)$/iu.test(path);
    const [files, extras] = [made.filter(isText), made.filter((path) => !isText(path)).map((path) => path.split(sep).join("/"))];
    if (!files.length) return { files: [], stopped: stopped ?? "The writer stopped without writing a file.", task };
    mustBeEmpty();
    for (const name of files) save(root, `${PLAN_FOLDER}/${name}`, readFileSync(join(launch, name), "utf8"));
    for (const path of extras) cpSync(join(launch, path), join(root, EXTRAS_FOLDER, path));
    appendDecision(root, { at: host.now().toISOString(), actor: "program", decision: "Write the first version", why: "A session of its own writes better than one that is full of tools and rules", evidence: PLAN_FOLDER, result: stopped ? `stopped early: ${stopped}` : files.join(", ") });
    return { files, seconds: Math.round((performance.now() - started) / 1000), ...(extras.length && { extras: extras.map((path) => `${EXTRAS_FOLDER}/${path}`) }), ...(stopped && { stopped }) };
  } finally {
    try {
      rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // A program that is still closing can hold the folder. A leftover temporary folder must not void the work.
    }
  }
}
