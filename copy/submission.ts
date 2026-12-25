import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { restsOn } from "./gates/rests.ts";
import { MADE_UP, OWN_WAY } from "./gates/review.ts";
import { sentencesOf } from "./gates/words.ts";
import type { Call } from "./kernel/ask.ts";
import { chosenIn, isOpen, latest, versions, type Draft, type Finding } from "./kernel/job.ts";
import type { Opened } from "./kernel/store.ts";

const cell = (text: string): string => text.replace(/\s*\n\s*/gu, " ").replaceAll("|", "\\|");
const line = ({ gate, severity, quote, defect, ruling }: Finding): string => `- ${gate}, ${severity}${ruling === "unclear" ? ", not settled" : ""}: ${quote ? `"${cell(quote)}" ` : ""}${cell(defect)}`;
const open = (draft: Draft): Finding[] => draft.verdicts.at(-1)?.findings.filter(isOpen) ?? [];

export type Cost = { calls: number; seconds: number; tokens: number; usd: number; unpriced: number };
export function costOf(folder: string): Cost {
  const calls = (existsSync(join(folder, "calls")) ? readdirSync(join(folder, "calls")) : []).filter((name) => name.endsWith(".json")).map((name) => JSON.parse(readFileSync(join(folder, "calls", name), "utf8")) as Call);
  return {
    calls: calls.length, seconds: Math.round(calls.reduce((sum, { seconds }) => sum + seconds, 0)), tokens: calls.reduce((sum, { tokens }) => sum + (tokens ? tokens.in + tokens.out : 0), 0),
    usd: calls.reduce((sum, { usd = 0 }) => sum + usd, 0), unpriced: calls.filter(({ usd }) => usd === undefined).length,
  };
}

/** What the owner may read before they decide, written from the records and not by a model. */
export function submission({ job, folder }: Opened): string {
  const { request, plan, picks, ranking, drafts } = job;
  if (!plan || !picks) throw new Error("There is nothing to submit yet.");
  const chosen = chosenIn(job);
  const text = chosen && latest(chosen);
  const angle = (draft: Draft): string => plan.angles[draft.angle]!.idea;
  const others = plan.angles.filter((_, i) => !picks.angles.includes(i));
  const { calls, usd, unpriced } = costOf(folder);
  const last = chosen?.verdicts.at(-1);
  const worked = last?.findings.filter(({ sum }) => sum && sum !== MADE_UP) ?? [];
  const madeUp = last?.findings.filter(({ sum }) => sum === MADE_UP) ?? [];
  return [
    `# Copy for ${request.product}, ${request.channel}`,
    ...(request.practice ? ["**Practice job with made-up facts. It is never posted.**"] : []),
    ...(chosen ? [`## The text\n\n${text}`, ...(request.footer ? [`Added by the sender:\n\n${request.footer}`] : [])] : ["No draft is chosen yet."]),
    ...(request.occasion ? [`## Why now\n\n${request.occasion.why}\n\n${request.occasion.text.split("\n").map((each) => `> ${each}`).join("\n")}\n\n${request.occasion.source}, ${request.occasion.date}`] : []),
    `## Why this text\n\n- Reader: ${plan.reader}\n- Promise: ${plan.promise}\n- Action: ${request.action.words.length ? request.action.do : "none"}\n- Voice: ${plan.voice}${plan.second ? `, with the attitude of ${plan.second}` : ""}. ${plan.why}${chosen ? `\n- Angle: ${angle(chosen)}` : ""}`,
    `Criteria, set before drafting:\n${plan.criteria.map((criterion) => `- ${criterion}`).join("\n")}`,
    ...(text ? [`## What each sentence rests on\n\n| Sentence | Facts |\n| --- | --- |\n${sentencesOf(text).map((sentence) => `| ${cell(sentence)} | ${restsOn(sentence, request).map(({ id }) => id).join(", ") || "none"} |`).join("\n")}`] : []),
    ...(last?.took ? [`A reader who saw nothing but this text took it to offer: ${last.took}`] : []),
    ...(worked.length ? [`Figures that follow from the facts:\n${worked.map(({ quote, sum }) => `- ${quote} = ${sum}`).join("\n")}`] : []),
    ...(madeUp.length ? [`Figures of a made-up example, which no fact states: ${madeUp.map(({ quote }) => quote).join(", ")}`] : []),
    `Facts and their sources:\n${request.facts.map(({ id, text, source }) => `- ${id}: ${text} (${source})`).join("\n")}`,
    `## Open findings\n\n${chosen ? open(chosen).map(line).join("\n") || "None." : drafts.map((draft) => `Draft ${draft.id}:\n${open(draft).map(line).join("\n") || "None."}`).join("\n\n")}`,
    `## Not chosen\n\n${[...drafts.filter((draft) => draft !== chosen).map((draft) => `- Draft ${draft.id}: ${angle(draft)}`), ...others.map(({ idea }) => `- Angle only: ${idea}`)].join("\n")}`,
    `## Record\n\n- Angles picked by: ${picks.by === "owner" ? "the person, in the conversation" : "the judge"}${chosen ? `\n- Version taken by: ${job.picker ? "the reviewer" : "the person"}` : ""}${ranking ? `\n- Order of the versions: ${ranking.order.join(", ") || "none passed"}, after ${ranking.learned} earlier choices of the person` : ""}`
      + `${last ? `\n- Reviewer: ${last.reviewer.model}${last.reviewer.weaker ? ", of the writer's own family, so this review is weaker" : ""}` : ""}\n- Revisions: ${drafts.map(({ id, rounds }) => `${id} ${rounds}`).join(", ")}\n- Model calls: ${calls}, $${usd.toFixed(2)} at list price${unpriced ? `, and ${unpriced} calls without a price` : ""}`,
  ].join("\n\n").concat("\n");
}

/** The few lines that a chat needs to go on. */
export function summary({ job, folder }: Opened): string {
  const { plan, picks } = job;
  const { calls, usd } = plan ? costOf(folder) : { calls: 0, usd: 0 };
  if (!plan) return `${job.id}: started, no plan yet.`;
  if (!picks) {
    return [
      `Job ${job.id}. Show the person this and wait for an answer.`, `Reader: ${plan.reader}`, `Promise: ${plan.promise} (${plan.proof.join(", ")})`, `Voice: ${plan.voice}. ${plan.why}`, `Kind of text: ${plan.style}`,
      `Criteria:\n${plan.criteria.map((criterion) => `- ${criterion}`).join("\n")}`, `Angles. Pick up to six:\n${plan.angles.map(({ idea, chance }, i) => `${i + 1}. ${idea}${idea === OWN_WAY ? "" : ` (${Math.round(chance * 100)}%)`}`).join("\n")}`,
    ].join("\n");
  }
  const passed = job.ranking?.order.length ?? 0;
  const [first] = versions(job);
  return [
    `Job ${job.id}: ${job.rejected !== undefined ? `turned down, ${job.rejected}` : passed ? `${passed} of ${job.drafts.length} drafts passed every gate` : first ? `no draft passed. The best one has ${open(first).filter(({ severity }) => severity !== "minor").length} serious findings` : "not finished"}.`,
    `${calls} model calls, $${usd.toFixed(2)}.`,
  ].join("\n");
}
