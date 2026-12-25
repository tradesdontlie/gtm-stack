import type { Host } from "../src/workspace.ts";
import type { Choice } from "./gates/review.ts";
import { chosenIn, latest, SHOWN, versions, type Draft, type Job } from "./kernel/job.ts";
import { listJobs, openJob } from "./kernel/store.ts";

export const jobsOf = (host: Host): Job[] => listJobs(host).map((id) => openJob(host, id).job);
/** The version that the owner took. A pick of the reviewer says nothing about the owner's taste, so nobody learns from it. */
const takenBy = (job: Job): Draft | undefined => (job.picker ? undefined : chosenIn(job));

/** Enough to show a taste, and few enough that they do not crowd out the texts. */
const MOST = 6;
/** What the owner took and the first version that they passed over. The same kind of text comes first, and then the newest. */
export function choices(jobs: readonly Job[], style: string): Choice[] {
  const made = jobs.flatMap((job) => {
    const taken = takenBy(job);
    const left = versions(job).find((draft) => draft !== taken);
    // Of a text that the owner changed and then left, the words of the engine count.
    return taken && left ? [{ style: job.plan!.style, choice: { reader: job.request.reader, took: latest(taken), left: left.texts[left.rounds]! } }] : [];
  });
  return made.sort((a, b) => Number(b.style === style) - Number(a.style === style)).slice(0, MOST).map(({ choice }) => choice);
}

export type Pace = { decided: number; taken: number; first: number; byLuck: number; edited: number; minutes: number };
/** The desk says how many versions were open. Where it did not, whoever took one from below the first three had all of them in view. */
const inView = (job: Job): number => job.seen ?? (versions(job).indexOf(chosenIn(job)!) >= SHOWN ? versions(job).length : Math.min(SHOWN, versions(job).length));
/** How the owner's time and the ranking did. `byLuck` is how often the first version would be taken if the order said nothing. */
export function pace(jobs: readonly Job[]): Pace {
  const taken = jobs.filter(takenBy);
  const ranked = taken.filter((job) => versions(job).length > 1);
  return {
    decided: taken.length + jobs.filter(({ rejected }) => rejected !== undefined).length, taken: taken.length,
    first: ranked.filter((job) => versions(job)[0] === chosenIn(job)).length, byLuck: ranked.reduce((sum, job) => sum + 1 / inView(job), 0),
    edited: taken.filter((job) => chosenIn(job)!.byOwner).length, minutes: jobs.reduce((sum, { seconds }) => sum + seconds, 0) / 60,
  };
}
