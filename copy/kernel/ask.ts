import { existsSync, readdirSync, readFileSync } from "node:fs";
import { freemem } from "node:os";
import { join } from "node:path";
import { digest } from "../../src/canonical.ts";
import { askReviewer, CannotStart, NoAnswer, type ReviewerConfig } from "../../src/reviewers.ts";
import { saveJson } from "../../src/workspace.ts";
import type { Packet, Role } from "./packet.ts";

const contract = (role: Role): string => readFileSync(new URL(`./contracts/${role}.md`, import.meta.url), "utf8").trim();

const CLAUDE = "claude-opus-5-6";
const CLAUDE_SETTINGS = {
  env: {
    CLAUDE_CODE_DISABLE_ATTACHMENTS: "1",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    // `claude` stores each prompt for reuse at twice the price of reading it. A call that runs once never reuses it.
    DISABLE_PROMPT_CACHING: "1",
  },
};
const claude = (role: Role, effort: string): ReviewerConfig => ({
  family: "claude", model: `${CLAUDE} ${effort}`,
  command: [
    "claude", "-p", "--model", CLAUDE, "--effort", effort, "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--safe-mode",
    "--disable-slash-commands", "--no-session-persistence", "--system-prompt", contract(role), "--settings", JSON.stringify(CLAUDE_SETTINGS), "--output-format", "json",
  ],
});

const DENIED = ["command(*)", "read_file(*)", "write_file(*)", "read_url(*)", "execute_url(*)", "download_url(*)", "mcp(*)"];
const gemini = (role: Role, level: string): ReviewerConfig => ({
  family: "gemini", model: `gemini-4-neon-${level}`,
  command: [
    "agy", "--agent", `copy-${role}`, "--model", `gemini-4-neon-${level}`, "--sandbox", "--no-server", "--disable-slash-commands",
    "--settings", JSON.stringify({ toolPermission: "strict", permissions: { deny: DENIED } }),
  ],
  files: {
    [`.agents/agents/copy-${role}.md`]: `---
name: copy-${role}
description: Reads text and answers. Has no tools.
tools: []
excludeDefaultComponents: true
mainAgent: true
subagent: false
commandExecutionPolicy: off
---
${contract(role)}
`,
  },
});

/**
 * Who does what. The reviewer is of another family than the writer. The second one steps in when the first gives no answer,
 * and the record then says that the review is weaker. Low effort found as much as high effort in the tests and took a tenth of the time.
 */
const MODELS: Record<Role, () => ReviewerConfig[]> = {
  collector: () => [claude("collector", "low")],
  scout: () => [claude("scout", "medium")],
  planner: () => [claude("planner", "medium")],
  writer: () => [claude("writer", "medium")],
  reviewer: () => [gemini("reviewer", "low"), claude("reviewer", "low")],
  reader: () => [claude("reader", "low")],
  judge: () => [claude("judge", "low")],
  // Not of the writer's family either, because a model prefers what sounds like itself.
  ranker: () => [gemini("ranker", "low"), claude("ranker", "low")],
};

/** Starts a model with one prompt and returns what it prints. Tests pass a stand-in. */
export type Launch = (model: ReviewerConfig, prompt: string) => Promise<string>;
/** Each model is a program of its own and takes about 250 MB, however many jobs run. The person works on the same computer, so 2 GB stay free for them, except for the three that always may run. */
export const placesFor = (freeBytes: number): number => Math.min(16, Math.max(3, Math.floor((freeBytes - 2e9) / 250e6)));
let started = 0;
const waiting: (() => void)[] = [];
/** Fills the free places. It is asked again whenever a model ends, so the number follows the memory. */
const fill = (): void => {
  while (waiting.length && started < placesFor(freemem())) {
    started++;
    waiting.shift()!();
  }
};
export const launch: Launch = async (model, prompt) => {
  await new Promise<void>((go) => {
    waiting.push(go);
    fill();
  });
  try {
    return await askReviewer(model, prompt, 240_000);
  } finally {
    started--;
    fill();
  }
};

export type Call = { role: Role; model: string; family: string; prompt: string; answer: string; seconds: number; tokens?: { in: number; out: number }; usd?: number;
  /** Why there is no answer or none that can be used. It counts all the same. */
  failed?: string };
export type Answered<T> = { value: T; call: string; model: string; weaker: boolean };

type Printed = { result?: unknown; is_error?: boolean; total_cost_usd?: number; usage?: Record<string, number> };
function parsed(printed: string): Printed | null {
  try {
    return JSON.parse(printed) as Printed | null;
  } catch {
    return null;
  }
}

/** `claude` wraps its answer in a record with the number of tokens. Another program prints the answer itself. */
function unwrap(printed: string): Pick<Call, "answer" | "tokens" | "usd" | "failed"> {
  const { result, is_error, total_cost_usd, usage = {} } = parsed(printed) ?? {};
  if (typeof result !== "string") return { answer: printed.trim() };
  const { input_tokens = 0, cache_creation_input_tokens = 0, cache_read_input_tokens = 0, output_tokens = 0 } = usage;
  return {
    answer: is_error ? "" : result.trim(), tokens: { in: input_tokens + cache_creation_input_tokens + cache_read_input_tokens, out: output_tokens },
    ...(total_cost_usd !== undefined && { usd: total_cost_usd }),
    ...((is_error || !result.trim()) && { failed: `The model stopped without an answer: ${result.slice(0, 200)}` }),
  };
}

const TRIES = 2;
/** Stands in the name of the file of a call that failed. */
const FAILED = "-failed-";

/** The longest job takes 40 calls: six drafts, and two revisions of the three that get repaired. The rest is for answers that cannot be read. */
export const MOST_CALLS = 50;
class OutOfCalls extends Error {}
/** The calls of a job that a model answered. When a model is down, that uses up nothing, so the job can go on later. */
export function callsUsed(folder: string): number {
  const calls = join(folder, "calls");
  const kept = (existsSync(calls) ? readdirSync(calls) : []).filter((name) => name.endsWith(".json"));
  return kept.filter((name) => !name.includes(FAILED) || ((call: Call): boolean => Boolean(call.answer || call.usd))(JSON.parse(readFileSync(join(calls, name), "utf8")) as Call)).length;
}
/** The same models, until a job has used its calls. A job that goes wrong stops there instead of spending on. */
export function limited(folder: string, start: Launch = launch): Launch {
  const calls = join(folder, "calls");
  let left = MOST_CALLS - callsUsed(folder);
  let silent = 0;
  return async (model, prompt) => {
    // Only the reviewer from another family has a stand-in. When it stays silent twice in a row, the stand-in does the rest of this run.
    const hasStandIn = model.family !== "claude";
    if (hasStandIn && silent >= TRIES) throw new CannotStart(`${model.model} gave no answer ${TRIES} times.`);
    if (left <= 0) {
      const wasted = readdirSync(calls).filter((name) => name.includes(FAILED)).length;
      throw new OutOfCalls(`This job has used its ${MOST_CALLS} model calls${wasted ? `, and ${wasted} of them gave no answer that can be used` : ""}. It stays closed. Start again with a request that says more.`);
    }
    left--;
    try {
      const answer = await start(model, prompt);
      if (hasStandIn) silent = 0;
      return answer;
    } catch (error) {
      if (error instanceof NoAnswer) left++;
      if (hasStandIn && error instanceof NoAnswer && !(error instanceof CannotStart)) silent++;
      throw error;
    }
  };
}

const running = new Map<string, Promise<unknown>>();
/** The same question at the same moment waits for the first one and then finds its answer kept. */
export async function ask<T>(folder: string, question: Packet, read: (answer: string) => T, start: Launch = launch): Promise<Answered<T>> {
  const key = digest([folder, question.role, question.prompt]);
  for (let first; (first = running.get(key)); ) await first.catch(() => undefined);
  const asking = askNow(folder, question, read, start);
  running.set(key, asking);
  try {
    return await asking;
  } finally {
    if (running.get(key) === asking) running.delete(key);
  }
}

/**
 * Asks the model of a role and reads its answer. `read` throws when the answer has the wrong form. An empty or unreadable answer
 * is asked for once more, and then the next model is asked. The answer is kept beside the job under the digest of the question,
 * so a job that was interrupted goes on without paying twice, and the same question always has the same answer.
 */
async function askNow<T>(folder: string, { role, prompt }: Packet, read: (answer: string) => T, start: Launch): Promise<Answered<T>> {
  const models = MODELS[role]().map((model, i) => {
    const call = digest([model.command, model.files ?? null, prompt]).slice(0, 32);
    return { model, file: join("calls", `${call}.json`), done: (answer: string): Answered<T> => ({ value: read(answer), call, model: model.model, weaker: i > 0 }) };
  });
  const known = models.find(({ file }) => existsSync(join(folder, file)));
  if (known) return known.done((JSON.parse(readFileSync(join(folder, known.file), "utf8")) as Call).answer);
  let last: unknown;
  for (const { model, file, done } of models) {
    // A model that hears what was wrong can put it right. One that only gets the same question often makes the same mistake.
    let again = prompt;
    for (let tries = 0; tries < TRIES; tries++) {
      const from = Date.now();
      let given: ReturnType<typeof unwrap> | undefined;
      const keep = (name: string, more: Pick<Call, "failed"> = {}): void =>
        saveJson(folder, name, { role, model: model.model, family: model.family, prompt, ...(given ?? { answer: "" }), seconds: Math.round((Date.now() - from) / 100) / 10, ...more } satisfies Call);
      try {
        given = unwrap(await start(model, again));
        if (given.failed) throw new NoAnswer(given.failed);
        if (given.answer.includes("[address removed]")) throw new Error("The answer held the account's email address.");
        const result = done(given.answer);
        keep(file);
        return result;
      } catch (error) {
        if (error instanceof OutOfCalls) throw error;
        last = error;
        if (error instanceof CannotStart) break;
        if (given?.answer && !given.failed) again = `${prompt}\n\nYour last answer could not be used. ${(error as Error).message}`;
        keep(file.replace(/\.json$/u, `${FAILED}${from}-${tries}.json`), { failed: (error as Error).message });
      }
    }
  }
  throw new Error(`The ${role} gave no answer that can be used: ${(last as Error).message}`);
}

/** Where the bracket that opens at `from` is closed again. Brackets inside a string count nothing. */
function closeOf(text: string, from: number): number {
  let depth = 0;
  for (const { 0: mark, index } of text.slice(from).matchAll(/"(?:[^"\\]|\\.)*"|[[{\]}]/gsu)) {
    if (/^[[{]/u.test(mark)) depth++;
    else if (/^[\]}]/u.test(mark) && --depth === 0) return from + index + 1;
  }
  return text.length;
}
/** The JSON in an answer, also when a model puts words or a code fence around it. */
export function jsonIn(answer: string): unknown {
  let wrong: unknown = new Error("The answer holds no JSON.");
  // "Here is [the list]: [...]" has brackets that open nothing.
  for (const { index } of [...answer.matchAll(/[[{]/gu)].slice(0, 20)) {
    try {
      return JSON.parse(answer.slice(index, closeOf(answer, index)));
    } catch (error) {
      if (index === answer.search(/[[{]/u)) wrong = error;
    }
  }
  throw wrong;
}
