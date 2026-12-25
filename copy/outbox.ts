import type { Engine } from "./engine.ts";
import { blanks } from "./gates/exact.ts";
import { chosenIn, latest, stage } from "./kernel/job.ts";
import { whyNot } from "./playbooks/approve.ts";
import { jobsOf } from "./taste.ts";

/** An approved text that waits to be posted. Nothing here posts it. A program that does would read this list and answer with `posted`. */
export type Ready = { job: string; channel: string; text: string; by: "owner" | "judge"; answers?: string; blanks?: string[] };
/** `held` names the texts that somebody took and that cannot go out yet, with the reason. */
export type Outbox = { ready: Ready[]; held: { job: string; why: string }[] };

export function outbox(engine: Engine): Outbox {
  const taken = jobsOf(engine.host).filter((job) => stage(job) === "yours" && chosenIn(job)).map((job) => ({ job, why: whyNot(engine, job) }));
  return {
    ready: taken.filter(({ why }) => why === null).map(({ job: { id, request, picker, ...job } }) => {
      const text = latest(chosenIn({ id, request, ...job })!);
      const empty = blanks(text, request);
      return { job: id, channel: request.channel, text: [text, ...(request.footer ? [request.footer] : [])].join("\n\n"), by: picker ?? "owner", ...(request.occasion?.answer && { answers: request.occasion.source }), ...(empty.length && { blanks: empty }) };
    }),
    held: taken.flatMap(({ job, why }) => (why === null ? [] : [{ job: job.id, why }])),
  };
}
