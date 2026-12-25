import { readFileSync } from "node:fs";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { inParallel } from "../src/parallel.ts";

// Which job does a real session with the plugin give to `gtm_go`? One session for each request, three at a time. It costs money.
// Run: node evals/live-route.ts <plugin> <folder for logs> <first> <last>, counting the cases of router.phone.json from 0.
const [plugin = "", logs = "", first = "0", last = "99"] = process.argv.slice(2);
const { cases } = JSON.parse(readFileSync(join(import.meta.dirname, "router.phone.json"), "utf8")) as { cases: { request: string; job: string }[] };
const chosen = cases.map((one, i) => ({ ...one, i })).filter(({ i }) => i >= Number(first) && i <= Number(last));
const results = await inParallel(chosen, 3, ({ request, i }) => new Promise<string>((done) => {
  const log = join(logs, `route-${i}.jsonl`);
  spawn(process.execPath, [join(import.meta.dirname, "first-action.ts"), plugin, "-", log, "60", 'gtm_go","input":\\{"job":"[^"]+', request], { windowsHide: true })
    .on("close", () => done(/gtm_go","input":\{"job":"([^"]+)"/u.exec(readFileSync(log, "utf8"))?.[1] ?? "none"));
}));
const right = chosen.filter(({ job }, k) => job === results[k]).length;
console.log(`${right} of ${chosen.length} right`);
for (const [k, { job, request }] of chosen.entries()) if (job !== results[k]) console.log(`  ${job} went to ${results[k]}: ${request}`);
