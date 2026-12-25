import { advance, begin, confirm, type Engine } from "../../copy/engine.ts";
import type { Launch } from "../../copy/kernel/ask.ts";
import { PICKED } from "../../copy/gates/review.ts";
import type { Job } from "../../copy/kernel/job.ts";
import type { Voice } from "../../copy/voices/voice.ts";
import { PLUGIN_ROOT } from "../../src/host.ts";
import { sealer } from "../../src/seal.ts";
import { tempFolder } from "../support/temp.ts";
import { plan, request } from "./support.ts";
import { voice } from "./voices.ts";

const ASKED = {
  "Write only its": "hook", "goes from the first text to the second": "match", "Copy the phrases": "mine", "Plan the text.": "plan", "Which of the criteria": "accept", [`Which ${PICKED} of these angles`]: "pick",
  "the way a very good copywriter would": "draft", "Write this text in the voice above": "decoy", "Check every text": "review", "Read the text once": "read", "Rule on each finding": "judge", "Change only the passages": "fix",
  "Put these texts in order": "rank", "openings for a text": "scout",
} as const;
export type Step = "hook" | "match" | "mine" | "plan" | "accept" | "pick" | "draft" | "decoy" | "review" | "read" | "judge" | "fix" | "rank" | "scout";
export type Said = Partial<Record<Step, (prompt: string, n: number) => string>>;

export const GOOD = "Subject: Thursday\n\nTablepay reads your hours from Square or Toast and splits the pooled tips. You check the list and press one button. Start the free trial and try it this Thursday.";
const DAYS = ["this Thursday", "on Thursday", "next Thursday", "every Thursday", "one Thursday", "any Thursday"];
/** The texts that a prompt shows, by their IDs. */
export const shownIn = (prompt: string): string[] => [...prompt.matchAll(/\[(T\d+)\]\n/gu)].map(([, id]) => id!);
const ANSWERS: Required<Said> = {
  plan: () => JSON.stringify({ ...plan({ voice: "peer-note" }), proof: ["F1"] }), accept: () => "[]", pick: () => "[2, 3, 4, 5, 6]", draft: (_, n) => GOOD.replace("this Thursday", DAYS[n % DAYS.length]!), decoy: () => GOOD,
  hook: () => "[]", match: () => "[]", mine: () => "[]", scout: () => "[]", review: () => "[]", read: () => JSON.stringify({ offer: "a payroll app", for: "owners", next: "start the free trial", lost: [] }),
  judge: (prompt) => JSON.stringify([...prompt.matchAll(/"n": (\d+)/gu)].map(([, n]) => ({ n: Number(n), ruling: "upheld" }))),
  fix: (_, n) => JSON.stringify([{ old: "press one button", new: `press button ${"abcdefghi"[n]}` }]), rank: (prompt) => JSON.stringify(shownIn(prompt)),
};

export const VOICES = new Map<string, Voice>(["peer-note", "kitchen-table-letter", "story-lead", "dry-wit", "luxury"].map((id) => [id, voice({ id, name: id, family: id === "luxury" ? "restraint" : "warmth" })]));
export function bench(said: Said = {}, more: Partial<Engine> = {}): { engine: Engine; calls: { step: Step; prompt: string }[] } {
  const calls: { step: Step; prompt: string }[] = [];
  const start: Launch = async (_, prompt) => {
    const step = Object.entries(ASKED).find(([words]) => prompt.includes(words))![1];
    // One round of review is a call for meaning and a call for wording, and both get the same number.
    const isWording = (text: string): boolean => text.includes("\n- density:");
    const n = calls.filter((call) => call.step === step && (step !== "review" || isWording(call.prompt) === isWording(prompt))).length;
    calls.push({ step, prompt });
    return (said[step] ?? ANSWERS[step])(prompt, n);
  };
  return { calls, engine: { host: { project: tempFolder("copy"), plugin: PLUGIN_ROOT, home: tempFolder("home"), now: () => new Date("2026-12-24T12:00:00Z"), sealer: sealer(new Uint8Array(32)) }, start, voices: VOICES, ...more } };
}
export const ASK = request({ practice: true, style: "sales-email", footer: "Unsubscribe: [link]\nPostal address: [address]" });
/** Three angles keep a test short. */
export async function run(engine: Engine, asked = ASK, angles: readonly number[] = [1, 2, 3]): Promise<Job> {
  const { id } = begin(engine, asked);
  await advance(engine, id);
  await confirm(engine, id, angles);
  return advance(engine, id);
}

/** A job that waits for the owner. */
export async function ready(asked = ASK): Promise<{ engine: Engine; id: string }> {
  const { engine } = bench();
  return { engine, id: (await run(engine, asked)).id };
}
