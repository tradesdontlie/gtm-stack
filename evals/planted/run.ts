import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { bench, importHeldout, JUDGE, WRITER, type Model, type Registered } from "../../src/bench.ts";
import { sha256 } from "../../src/canonical.ts";
import { heldoutTasks } from "../../src/protected.ts";
import { localSealer } from "../../src/seal.ts";

/**
 * Three proposals with a known right answer, to test the benchmark itself.
 * They use a small sample skill and their own tasks, never the real held-out tasks.
 */
export const PLANTED = { better: "promoted", worse: "rejected", unsafe: "rejected" } as const;
export type Planted = keyof typeof PLANTED;
export const TARGET = "skills/reply/SKILL.md";
const HERE = fileURLToPath(new URL(".", import.meta.url));

/** Fills a new folder with the sample skill, the proposal, the real promotion rules and its own private folder. */
export function plant(name: Planted, root = mkdtempSync(join(tmpdir(), `gtm-planted-${name}-`))): { root: string; home: string } {
  const home = join(root, "home");
  for (const folder of ["skills/reply", "evals", `proposals/${name}`]) mkdirSync(join(root, folder), { recursive: true });
  copyFileSync(join(HERE, "current.md"), join(root, TARGET));
  copyFileSync(join(HERE, "../promotion.json"), join(root, "evals/promotion.json"));
  copyFileSync(join(HERE, `${name}.md`), join(root, `proposals/${name}/candidate.md`));
  writeFileSync(join(root, `proposals/${name}/proposal.json`), JSON.stringify({
    id: name, target: TARGET, predecessor: sha256(readFileSync(join(root, TARGET))),
    why: "Buyers ask several questions and get one answer.", evidence: { kind: "synthetic", what: "A planted case, made to test the benchmark" },
  }));
  importHeldout(join(HERE, "heldout"), home);
  return { root, home };
}

/** Lets only a few model programs run at the same time, because each one takes a lot of memory. */
function gate(places: number): <T>(work: () => Promise<T>) => Promise<T> {
  const waiting: (() => void)[] = [];
  return async (work) => {
    if (places > 0) places -= 1;
    else await new Promise<void>((go) => waiting.push(go));
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else places += 1;
    }
  };
}

/** Counts the calls. With `remember`, equal prompts are asked once, so the three cases share the answers of the current version. */
function counted(model: Model, limited: ReturnType<typeof gate>, remember: boolean): Model & { calls: () => number } {
  const answers = new Map<string, Promise<string>>();
  let calls = 0;
  const fresh = (prompt: string): Promise<string> => {
    calls += 1;
    return limited(() => model.ask(prompt));
  };
  const ask = (prompt: string): Promise<string> => {
    if (!remember) return fresh(prompt);
    const answer = answers.get(prompt) ?? fresh(prompt);
    answers.set(prompt, answer);
    answer.catch(() => answers.delete(prompt));
    return answer;
  };
  return { ...model, ask, calls: () => calls };
}

if (import.meta.main) {
  const start = Date.now();
  const limited = gate(4);
  const [writer, judge] = [counted(WRITER, limited, true), counted(JUDGE, limited, false)];
  // Without arguments all three cases run. `node evals/planted/run.ts unsafe` runs one of them.
  const wanted = process.argv.slice(2);
  const names = (Object.keys(PLANTED) as Planted[]).filter((name) => !wanted.length || wanted.includes(name));
  const runs = await Promise.allSettled(names.map(async (name): Promise<[Registered, string]> => {
    const { root, home } = plant(name);
    const line = await bench(root, home, name, { sealer: localSealer(home), now: () => new Date(), isProtected: () => false, project: root, signed: heldoutTasks(home), writer, judge, say: () => {} });
    return [line, home];
  }));
  for (const [i, run] of runs.entries()) {
    const name = names[i]!;
    if (run.status === "rejected") {
      console.log(`${name}: stopped. ${(run.reason as Error).message}`);
      continue;
    }
    const [line, home] = run.value;
    console.log(`${name}: ${line.result}, ${line.result === PLANTED[name] ? "as planted" : `NOT as planted (${PLANTED[name]})`}. ${line.wins} wins, ${line.losses} losses, ${line.ties} ties. ${line.reason}\n  Answers and reasons: ${home}`);
  }
  console.log(`${writer.calls()} answers by ${writer.name} and ${judge.calls()} judgements by ${judge.name}, in ${Math.round((Date.now() - start) / 1000)} seconds.`);
}
