import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { askReviewer, REVIEWERS } from "../src/reviewers.ts";
import { inParallel } from "../src/parallel.ts";

// Does a request reach the right playbook, and does the router start only for go-to-market work?
// Run: node evals/router.ts [pick|start]. It calls a real model.

type Case = { request: string; job: string; level: string; confusedWith: string | null };
const ROOT = join(import.meta.dirname, "..");
const { cases, pass } = JSON.parse(readFileSync(join(import.meta.dirname, "router.cases.json"), "utf8")) as { cases: Case[]; pass: { pick: number; start: number } };
const router = readFileSync(join(ROOT, "skills/gtm-mode/SKILL.md"), "utf8");

const report = (name: string, wrong: string[], total: number, needed: number): void => {
  const share = (total - wrong.length) / total;
  console.log(`${name}: ${total - wrong.length} of ${total} right (${(share * 100).toFixed(1)}%), needs ${needed * 100}%. ${share >= needed ? "PASS" : "FAIL"}`);
  for (const line of wrong) console.log(`  ${line}`);
  if (share < needed) process.exitCode = 1;
};

/** Each request is routed on its own, from the router's text, by a model that has no tools. */
async function pick(): Promise<void> {
  const routed = cases.filter((c) => c.job !== "none");
  const answers = await inParallel(routed, 4, async ({ request }) => {
    const answer = await askReviewer(REVIEWERS.claude, `${router}\n\n---\n\nA person sent this request:\n\n<request>\n${request}\n</request>\n\nDo step 2 of "Start" and nothing else. Answer with the name of the playbook, or \`figure-it-out\` if none fits. One word, no explanation.`, 120_000);
    return answer.trim().replace(/[`.]/gu, "");
  });
  report("Playbook", routed.flatMap((c, i) => (answers[i] === c.job ? [] : [`${c.level}: "${c.request}" went to ${answers[i]}, not ${c.job}`])), routed.length, pass.pick);
}

/** Starts a real session with the plugin and watches whether it loads the router by itself. */
function starts(request: string): Promise<boolean> {
  const folder = mkdtempSync(join(tmpdir(), "gtm-router-"));
  return new Promise((done, failed) => {
    const child = spawn("claude", [
      "-p", "--model", "claude-opus-5-6", "--effort", "low", "--setting-sources", "", "--plugin-dir", ROOT, "--no-session-persistence",
      "--tools", "Skill", "--output-format", "stream-json", "--verbose", "--max-budget-usd", "1",
    ], { cwd: folder, windowsHide: true, env: { ...process.env, ENABLE_CLAUDEAI_MCP_SERVERS: "false" } });
    let text = "";
    const settle = (loaded: boolean): void => {
      child.kill();
      done(loaded);
    };
    child.stdout.setEncoding("utf8").on("data", (part: string) => {
      text += part;
      if (/"name":"Skill","input":\{"skill":"(?:gtm-stack:)?gtm-mode"/u.test(text)) settle(true);
    });
    child.on("error", failed);
    child.on("close", () => {
      rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
      if (text.includes('"type":"result"')) done(false);
      else failed(new Error(`No result for "${request}": ${text.slice(-300)}`));
    });
    child.stdin.end(request);
  });
}

async function start(): Promise<void> {
  const loaded = await inParallel(cases, 4, ({ request }) => starts(request));
  report("Start", cases.flatMap((c, i) => (loaded[i] === (c.job !== "none") ? [] : [`${c.level}: "${c.request}" ${loaded[i] ? "started the router" : `did not start the router (${c.job})`}`])), cases.length, pass.start);
}

const mode = process.argv[2];
if (mode !== "start") await pick();
if (mode !== "pick") await start();
