import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { bench, importHeldout } from "../src/bench.ts";
import { sha256 } from "../src/canonical.ts";
import { heldoutTasks } from "../src/protected.ts";
import { localSealer } from "../src/seal.ts";

// Is the work better with a skill than without it?
// Run: node evals/value.ts <folder with test tasks> [skill...]. It calls real models, about four calls for each task.
// It is the benchmark for new versions, with a plain request as the old version and the same request plus the skill as the
// new one. The skill is the only difference. The same blind judge from another vendor decides, by the same rule.

const ROOT = join(import.meta.dirname, "..");
/** What a careful person would type without the suite. A weak rival would prove nothing. */
const PLAIN = `You are an experienced go-to-market specialist. Do what the request asks, as well as you can.

Use only facts that the request gives you, and say what is not known. Be specific, honest and brief. The person must be able to use your answer as it is.
`;

const [tasks, ...skills] = process.argv.slice(2);
if (!tasks || !existsSync(tasks)) throw new Error("Name the folder with the test tasks, such as the one you gave to `gtm heldout`.");

for (const skill of skills.length ? skills : ["icp", "offer-architect", "unslop"]) {
  const root = mkdtempSync(join(tmpdir(), `gtm-value-${skill}-`));
  const [home, target, id] = [join(root, "home"), `skills/${skill}/SKILL.md`, `with-${skill}`];
  for (const folder of [dirname(target), "evals", `proposals/${id}`]) mkdirSync(join(root, folder), { recursive: true });
  writeFileSync(join(root, target), PLAIN);
  writeFileSync(join(root, `proposals/${id}/candidate.md`), `${PLAIN}\n${readFileSync(join(ROOT, target), "utf8").replace(/^---[\s\S]*?\n---\n/u, "")}`);
  copyFileSync(join(ROOT, "evals/promotion.json"), join(root, "evals/promotion.json"));
  writeFileSync(join(root, `proposals/${id}/proposal.json`), JSON.stringify({
    id, target, predecessor: sha256(readFileSync(join(root, target))), why: "The skill should beat a plain request.",
    evidence: { kind: "synthetic", what: "A comparison with no skill at all" },
  }));
  importHeldout(tasks, home);
  const started = Date.now();
  const line = await bench(root, home, id, { sealer: localSealer(home), now: () => new Date(), isProtected: () => false, project: root, signed: heldoutTasks(home), say: () => {} });
  console.log(`${skill}: ${line.wins} wins, ${line.losses} losses, ${line.ties} ties against a plain request, in ${Math.round((Date.now() - started) / 1000)} s. ${line.result === "promoted" ? "The skill is better." : "Not shown to be better."} ${line.reason}\n  Answers and reasons: ${home}`);
}
