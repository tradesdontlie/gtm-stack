import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Starts one real session with the plugin and writes its log, for evals/friction.ts. It costs money.
// Run: node evals/first-action.ts <plugin> <owner folder, a project with a launch folder, or -> <log> <most seconds> <until: a pattern for the tool that ends it, or -> "<request>"
const [plugin = "", owner = "", log = "", most = "60", until = "-", request = ""] = process.argv.slice(2);
const project = mkdtempSync(join(tmpdir(), "gtm-first-"));
if (owner !== "-") cpSync(owner, existsSync(join(owner, "launch")) ? project : join(project, "owner"), { recursive: true });
else mkdirSync(join(project, "work"));
const started = Date.now();
const child = spawn("claude", ["-p", "--model", "claude-opus-5-6", "--effort", "medium", "--setting-sources", "", "--plugin-dir", plugin, "--no-session-persistence",
  "--permission-mode", "bypassPermissions", "--output-format", "stream-json", "--verbose", "--max-budget-usd", "2"], { cwd: project, windowsHide: true, env: { ...process.env, ENABLE_CLAUDEAI_MCP_SERVERS: "false" } });
let text = "";
const timer = setTimeout(() => child.kill(), Number(most) * 1000);
child.stdout.setEncoding("utf8").on("data", (part: string) => {
  text += part;
  if (until !== "-" && new RegExp(`"type":"tool_use"[^{]*"name":"[^"]*(?:${until})"`, "u").test(text)) child.kill();
});
child.on("close", () => {
  clearTimeout(timer);
  writeFileSync(log, text);
  console.log(`${log}: ${Math.round((Date.now() - started) / 1000)} s with the start of the program, in ${project}`);
});
child.stdin.end(request);
