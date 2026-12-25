import type { Host } from "../src/workspace.ts";
import { stage } from "./kernel/job.ts";
import { signedTexts } from "./playbooks/approve.ts";
import { jobsOf } from "./taste.ts";

/** An approved text that waits to be posted. Nothing here posts it. A program that does would read this list and answer with `posted`. */
export type Ready = { job: string; channel: string; text: string; answers?: string };
/** `ready` is read from the files that the owner signed, and not from the record of the job. `unsigned` names jobs that count as approved and have no signature that holds. */
export type Outbox = { ready: Ready[]; unsigned: string[] };

export function outbox(host: Host): Outbox {
  const waiting = jobsOf(host).filter((job) => stage(job) === "approved" && job.posted === undefined);
  const signed = signedTexts(host, waiting);
  return {
    ready: waiting.flatMap(({ id }): Ready[] => {
      const found = signed.get(id);
      return found ? [{ job: id, channel: found.channel, text: [found.text, ...(found.footer ? [found.footer] : [])].join("\n\n"), ...(found.occasion?.answer && { answers: found.occasion.source }) }] : [];
    }),
    unsigned: waiting.filter(({ id }) => !signed.has(id)).map(({ id }) => id),
  };
}
