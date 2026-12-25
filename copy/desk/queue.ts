import { room, type Engine } from "../engine.ts";
import { blanks } from "../gates/exact.ts";
import { restsOn } from "../gates/rests.ts";
import { sentencesOf } from "../gates/words.ts";
import { chosenIn, isOpen, latest, SHOWN, stage, versions, type Draft, type Finding, type Job, type Occasion } from "../kernel/job.ts";
import { outbox, type Outbox } from "../outbox.ts";
import { hurdles, isStale, whyNot } from "../playbooks/approve.ts";
import { isConfirmed, openTests } from "../playbooks/hear.ts";
import { jobsOf } from "../taste.ts";

type Shown = Pick<Finding, "gate" | "severity" | "quote" | "defect">;
type Version = {
  draft: string; text: string; angle: string; edited: boolean; took?: string;
  /** Each sentence with the facts under it. */
  sentences: { text: string; facts: string[] }[];
  /** Places such as "[trial link]" that may still have to be filled in. */
  blanks: string[];
  open: Shown[]; repair: Shown[]; answer: Shown[];
};
export type Item = {
  job: string; channel: string; kind: string; reader: string; promise: string; action: string; voice: string; voiceConfirmed: boolean; footer?: string; occasion?: Occasion; practice: boolean;
  /** The best three come first, and `more` are the others that passed. */
  versions: Version[]; more: Version[];
  /** None of the drafts passed every gate, so the owner sees the one with the least wrong. */
  failed: boolean;
  /** The version that the owner took, also while a change to it is being checked. */
  chosen?: string; checking: boolean;
  /** Something changed since the review, so the text is checked again before anybody signs it. */
  stale: boolean;
  blocked?: string; facts: { id: string; text: string; source: string }[];
};
export type Desk = { items: Item[]; voices: ReturnType<typeof openTests>; problem?: string;
  /** Jobs that cannot be shown, such as one whose voice is gone. They keep nobody from the others. */
  broken: { job: string; why: string }[];
} & Outbox;

const shown = ({ gate, severity, quote, defect }: Finding): Shown => ({ gate, severity, quote, defect });

export function itemOf(engine: Engine, job: Job): Item {
  const { request, plan } = job;
  const { style, voice } = room(engine, job).desk;
  const version = (draft: Draft): Version => {
    const verdict = draft.verdicts.at(-1)!;
    const { repair, answer } = hurdles(verdict, job.accepted);
    const text = latest(draft);
    return {
      draft: draft.id, text, angle: plan!.angles[draft.angle]!.idea, edited: draft.byOwner, ...(verdict.took !== undefined && { took: verdict.took }),
      sentences: sentencesOf(text).map((sentence) => ({ text: sentence, facts: restsOn(sentence, request).map(({ id }) => id) })),
      blanks: blanks(text, request), open: verdict.findings.filter((finding) => isOpen(finding) && !repair.includes(finding) && !answer.includes(finding)).map(shown), repair: repair.map(shown), answer: answer.map(shown),
    };
  };
  const all = versions(job).map(version);
  const isChecking = stage(job) === "working";
  const chosen = chosenIn(job) ?? (isChecking ? job.drafts.find(({ state }) => state === "in review") : undefined);
  const blocked = chosen && !isChecking && !request.practice ? whyNot(engine, job) : null;
  return {
    job: job.id, channel: request.channel, kind: style.name, reader: plan!.reader, promise: plan!.promise, action: request.action.words.length ? request.action.do : "", voice: voice.name, voiceConfirmed: isConfirmed(engine, voice),
    ...(request.footer !== undefined && { footer: request.footer }), ...(request.occasion && { occasion: request.occasion }), practice: request.practice ?? false,
    versions: all.slice(0, SHOWN), more: all.slice(SHOWN), failed: !job.ranking!.order.length, ...(chosen && { chosen: chosen.id }), checking: isChecking, stale: isStale(engine, job), ...(blocked && { blocked }), facts: request.facts,
  };
}

/** A text of the owner's that is being checked stays on the desk. A job of the engine that is still running is not there yet. */
export const isOnDesk = (job: Job): boolean => stage(job) === "yours" || (stage(job) === "working" && job.ranking !== undefined);
/** A text that passed comes before one that failed, an answer that somebody waits for before a text of its own, and an older message before a newer one. Nothing that the owner does changes this order. */
const place = ({ failed, occasion, job }: Item): string => [Number(failed), Number(!occasion?.answer), occasion?.date ?? "", job].join(" ");
export function deskOf(engine: Engine, problem?: string): Desk {
  const broken: Desk["broken"] = [];
  const items = jobsOf(engine.host).filter(isOnDesk).flatMap((job) => {
    try {
      return [itemOf(engine, job)];
    } catch (error) {
      broken.push({ job: job.id, why: (error as Error).message });
      return [];
    }
  });
  return { broken, items: items.sort((a, b) => (place(a) < place(b) ? -1 : 1)), voices: openTests(engine), ...outbox(engine.host), ...(problem !== undefined && { problem }) };
}
