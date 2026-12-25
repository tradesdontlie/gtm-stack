import { room, type Engine } from "../engine.ts";
import { bars, chosenIn, isTruth, latest, stage, type Finding, type Job, type Verdict } from "../kernel/job.ts";
import { openJob, record } from "../kernel/store.ts";

/** Whether the review of the chosen text is about something that has changed since: the brief, a voice or a check. */
export function isStale(engine: Engine, job: Job): boolean {
  const draft = chosenIn(job);
  return draft !== undefined && !job.request.practice && room(engine, job).basis(latest(draft)) !== draft.verdicts.at(-1)!.basis;
}

/** A reason for each finding, to see which ones no reason can settle. */
const everyReason = ({ findings }: Verdict): Record<string, string> => Object.fromEntries(findings.map(({ quote }) => [quote, "asked"]));

export type Hurdles = {
  /** What code has proved. It cannot be answered, only repaired. */
  repair: Finding[];
  /** Doubts about truth that the owner may answer in writing. */
  answer: Finding[];
};
export function hurdles(verdict: Verdict, accepted: Record<string, string> = {}): Hurdles {
  const repair = bars(verdict, everyReason(verdict));
  return { repair, answer: verdict.findings.filter((finding) => isTruth(finding) && !repair.includes(finding) && !accepted[finding.quote]?.trim()) };
}

/** Why the chosen text is not ready to post, or null. Whoever took it has approved it, so only the facts can stand in the way. */
export function whyNot(engine: Engine, job: Job): string | null {
  if (job.request.practice) return "This is a practice job with made-up facts, so it is never posted.";
  if (stage(job) !== "yours") return "It is not on your desk.";
  const draft = chosenIn(job);
  if (!draft) return "Choose a version first.";
  try {
    if (isStale(engine, job)) return "The brief, a voice or a check changed after the review, so the text has to be checked again.";
  } catch (error) {
    return (error as Error).message;
  }
  const { repair, answer } = hurdles(draft.verdicts.at(-1)!, job.accepted);
  const said = ({ quote, defect }: Finding): string => `${quote ? `"${quote}" ` : ""}${defect}`;
  return repair.length ? `This has to be repaired first: ${repair.map(said).join("; ")}` : answer.length ? `This needs a reason or a source: ${answer.map(said).join("; ")}` : null;
}

/** Takes the version that the reviewer put first. It leaves alone what somebody has decided, and a job without a version that passed. */
export function pickBest({ host }: Engine, id: string): boolean {
  const { job } = openJob(host, id);
  const best = job.ranking?.order[0];
  if (best === undefined || stage(job) !== "yours" || chosenIn(job)) return false;
  record(host, id, { kind: "chosen", draft: best, by: "judge" });
  return true;
}

/** Closes a job whose text is out. */
export function markPosted(engine: Engine, id: string, where: string): void {
  const { job } = openJob(engine.host, id);
  const problem = whyNot(engine, job);
  if (problem) throw new Error(problem);
  record(engine.host, id, { kind: "posted", where, basis: chosenIn(job)!.verdicts.at(-1)!.basis });
}
