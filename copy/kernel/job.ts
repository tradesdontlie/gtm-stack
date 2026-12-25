import type { Digest, Instant } from "../../src/types.ts";

/** In the order in which they settle a draft. */
export const GATES = ["relevance", "veracity", "density", "distinctiveness", "voice", "clarity", "slop"] as const;
export type Gate = (typeof GATES)[number];
export const SEVERITIES = ["minor", "major", "blocker"] as const;
export type Severity = (typeof SEVERITIES)[number];
export type Ruling = "upheld" | "dismissed" | "unclear";

export type Finding = {
  gate: Gate;
  severity: Severity;
  /** Word for word from the text. Empty when something is missing from it. */
  quote: string;
  defect: string;
  /** New wording, or empty to delete the quote. */
  replacement: string;
  from: "program" | "reviewer" | "reader";
  ruling: Ruling;
  /** No writer can settle it, such as a missing proof. It never starts a revision. */
  owner?: true;
  /** The entry of the lexicon that it cites. */
  entry?: string;
  /** For a figure that no fact states: how it follows from the facts. Empty while nobody has shown that. */
  sum?: string;
  /** For such a figure: it has the form of a made-up example. A judge says whether a reader sees that. */
  example?: true;
  /** For such a figure: it may rest on what the author of the answered message said of themselves. A judge says whether it does. */
  theirs?: true;
};

export type Fact = { id: string; text: string; source: string };
export type Quote = { text: string; source: string };
/** Whether we may repeat a customer's words in public. */
export const PERMISSIONS = ["public", "agreed", "internal only"] as const;
export type Permission = (typeof PERMISSIONS)[number];
export type Phrase = Quote & { permission: Permission };
/** What somebody wrote that made this text worth writing. With `answer`, the text goes under that message. `idea` is what a scout made of it, so it proves nothing. */
export type Occasion = Quote & { date: string; why: string; idea?: string; answer?: true };

/** What a person asks for. The names of the channel, the style and the voices mean nothing to the kernel. */
export type Request = {
  product: string;
  what: string;
  reader: string;
  awareness: string;
  channel: string;
  /** With `link`, the writers put it where the reader acts. */
  action: { do: string; words: string[]; link?: string };
  /** Who signs an email or an answer. */
  sender?: string;
  facts: Fact[];
  language: Phrase[];
  rivals: Quote[];
  style?: string;
  voice?: string;
  second?: string;
  /** What the sender must add by law, such as a postal address. It is checked with the text and never written by a model. */
  footer?: string;
  note?: string;
  occasion?: Occasion;
  /** The text in use now, when the new one replaces it. Its promise, facts and action stay. */
  current?: string;
  /** The new text may say less than the current one, and the owner hears what it left out. */
  shorten?: true;
  /** Made-up facts. Such a text is never posted. */
  practice?: true;
};

export type Angle = { idea: string; chance: number };
export type Plan = { reader: string; promise: string; proof: string[]; criteria: string[]; angles: Angle[]; style: string; voice: string; second?: string; why: string };

export type Verdict = {
  /** Digest of everything it was based on, the text included. */
  basis: Digest;
  findings: Finding[];
  /** The model that reviewed. `weaker` says that it is of the writer's family. */
  reviewer: { model: string; weaker: boolean };
  /** What a reader who saw only the text took it to offer. */
  took?: string;
};

/** A `spare` draft failed a gate, and enough others did not, so nobody repairs it. */
export type DraftState = "in review" | "revising" | "ready" | "escalated" | "spare" | "chosen";
export type Draft = {
  id: string;
  /** Place of its angle in the plan. */
  angle: number;
  texts: string[];
  verdicts: Verdict[];
  rounds: number;
  byOwner: boolean;
  state: DraftState;
};

/** The drafts that passed, best first, and how many earlier choices of the owner the ranker had read. The owner takes one, or lets the first one stand. */
export type Ranking = { order: string[]; learned: number };
export type Job = {
  id: string;
  request: Request;
  /** The job whose criteria were reopened. */
  from?: string;
  plan?: Plan;
  picks?: { angles: number[]; by: "owner" | "judge" };
  drafts: Draft[];
  ranking?: Ranking;
  /** Why the owner accepts a reviewer's doubt about a fact, by its quote. */
  accepted?: Record<string, string>;
  rejected?: string;
  /** Seconds that the owner spent on this job. */
  seconds: number;
  /** So many versions the owner had in view when they took one. */
  seen?: number;
  /** The reviewer's first version was taken, and the owner has not looked at it. */
  picker?: "judge";
  /** Where the text went, once the owner has said so. */
  posted?: string;
};

export type Event =
  | { kind: "requested"; id: string; request: Request; from?: string }
  | { kind: "planned"; plan: Plan }
  | { kind: "confirmed"; angles: number[]; by: "owner" | "judge" }
  | { kind: "drafted"; draft: string; angle: number; text: string }
  | { kind: "judged"; draft: string; verdict: Verdict }
  | { kind: "revised"; draft: string; text: string }
  | { kind: "set aside"; drafts: string[] }
  | { kind: "ranked"; order: string[]; learned: number }
  | { kind: "chosen"; draft: string; seconds?: number; seen?: number; by?: "judge" }
  | { kind: "edited"; draft: string; text: string; seconds?: number }
  | { kind: "check again"; draft: string }
  | { kind: "looked"; seconds: number }
  | { kind: "vouched"; reasons: Record<string, string> }
  | { kind: "posted"; where: string; basis: Digest }
  | { kind: "rejected"; why: string; seconds?: number };

export const MOST_ROUNDS = 2;
/** In the worked examples 13 of 24 drafts passed every gate at once. Of six, three or more do so in about three of four jobs, and then nothing is repaired. */
export const DRAFTS = 6;
/** So many versions the owner sees first. */
export const SHOWN = 3;

export type Stage = "requested" | "planned" | "working" | "yours" | "posted" | "rejected";
const NEXT: Record<Stage, string> = {
  requested: "It has no plan yet, so start it again.", planned: "It waits for go.", working: "Its drafts are not finished, so run go again.",
  yours: "It waits on the owner's desk.", posted: "It is closed.", rejected: "It is closed.",
};

/** Where the job stands. It follows from the drafts, so the two can never disagree. */
export function stage(job: Job): Stage {
  if (job.rejected !== undefined) return "rejected";
  if (job.posted !== undefined) return "posted";
  if (!job.plan) return "requested";
  if (!job.picks) return "planned";
  return isSettled(job) && job.ranking ? "yours" : "working";
}
/** Every draft is written, and none waits for a reviewer or a writer. */
export const isSettled = ({ picks, drafts }: Job): boolean => picks !== undefined && drafts.length === picks.angles.length && !drafts.some(({ state }) => state === "in review" || state === "revising");

export const isOpen = ({ ruling }: Finding): boolean => ruling !== "dismissed";
export const isSerious = (finding: Finding): boolean => isOpen(finding) && finding.severity !== "minor";
/** What a writer is asked to change. An unclear finding goes to the owner instead. */
export const isFixable = (finding: Finding): boolean => finding.ruling === "upheld" && !finding.owner;
/** Truth, law and price: nobody but the owner can set these aside. */
export const isTruth = (finding: Finding): boolean => finding.gate === "veracity" && isSerious(finding);

/** A line that stands in a sample of a voice. We learn traits and never copy lines. */
const isCopied = ({ gate, severity, from }: Finding): boolean => gate === "distinctiveness" && severity === "blocker" && from === "program";
/** A reviewer's doubt, or a figure that code finds in no fact. The owner may know why it is true. What else code proves stays wrong. */
const isArguable = ({ from, sum }: Finding): boolean => from !== "program" || sum !== undefined;
/** Why the text cannot be posted as it is. A doubt gives way to a written reason, and a proof does not. */
export const bars = (verdict: Verdict, accepted: Record<string, string>): Finding[] =>
  verdict.findings.filter((finding) => isCopied(finding) || (isTruth(finding) && !(isArguable(finding) && accepted[finding.quote]?.trim())));

export const inOrder = (findings: readonly Finding[]): Finding[] =>
  [...findings].sort((a, b) => GATES.indexOf(a.gate) - GATES.indexOf(b.gate) || SEVERITIES.indexOf(b.severity) - SEVERITIES.indexOf(a.severity));

function outcome(draft: Draft, { findings }: Verdict, isOwners: boolean): DraftState {
  const serious = findings.filter(isSerious);
  if (isOwners) return "chosen";
  if (serious.some(isFixable) && draft.rounds < MOST_ROUNDS) return "revising";
  return serious.length ? "escalated" : "ready";
}

export class Refused extends Error {}
const refuse = (why: string): never => {
  throw new Refused(why);
};
const must = (holds: boolean, why: string): void => void (holds || refuse(why));

export const latest = (draft: Draft): string => draft.texts.at(-1)!;
export const draftOf = (job: Job, id: string): Draft => job.drafts.find((draft) => draft.id === id) ?? refuse(`This job has no draft "${id}".`);

const seriousIn = ({ verdicts }: Draft): number => verdicts.at(-1)?.findings.filter(isSerious).length ?? 0;
/** The drafts that need no repair, because enough others passed or have less wrong with them. */
export function surplus({ drafts }: Job): string[] {
  const wanted = Math.max(0, SHOWN - drafts.filter(({ state }) => state === "ready").length);
  return drafts.filter(({ state }) => state === "revising").sort((a, b) => seriousIn(a) - seriousIn(b)).slice(wanted).map(({ id }) => id);
}

/** What the owner gets to see, best first: every draft that passed, or the one with the least wrong when none did. */
export function versions(job: Job): Draft[] {
  const passed = (job.ranking?.order ?? []).map((id) => draftOf(job, id));
  const failed = job.drafts.filter(({ state, id }) => (state === "escalated" || state === "chosen" || (state === "in review" && job.ranking !== undefined)) && !passed.some((draft) => draft.id === id));
  return passed.length ? passed : failed.sort((a, b) => Number(b.state !== "escalated") - Number(a.state !== "escalated") || seriousIn(a) - seriousIn(b)).slice(0, 1);
}
/** Nobody holds on to a draft that the owner took before and does not take now. */
const givenBack = (draft: Draft): Draft => (draft.state === "chosen" ? { ...draft, state: seriousIn(draft) ? "escalated" : "ready" } : draft);
export const chosenIn = (job: Job): Draft | undefined => job.drafts.find(({ state }) => state === "chosen");

/** The one place where a job changes. A step that is not allowed throws, so no record can hold it. */
export function apply(job: Job | null, event: Event): Job {
  if (event.kind === "requested") {
    must(job === null, "The job has started already.");
    return { id: event.id, request: event.request, ...(event.from !== undefined && { from: event.from }), drafts: [], seconds: 0 };
  }
  if (!job) return refuse("The first record of a job is its request.");
  const now = stage(job);
  const at = (...allowed: Stage[]): void => must(allowed.includes(now), `"${event.kind}" is not possible now. ${NEXT[now]}`);
  const change = (id: string, from: readonly DraftState[], to: (draft: Draft) => Partial<Draft>): Job => {
    const draft = draftOf(job, id);
    must(from.includes(draft.state), `"${event.kind}" is not possible for draft ${id}, which is ${draft.state}.`);
    return { ...job, drafts: job.drafts.map((other) => (other === draft ? { ...draft, ...to(draft) } : other)) };
  };

  const spent = ({ seconds = 0 }: { seconds?: number }): Pick<Job, "seconds"> => ({ seconds: job.seconds + seconds });

  switch (event.kind) {
    case "planned":
      at("requested");
      return { ...job, plan: event.plan };
    case "confirmed":
      at("planned");
      must(event.angles.length > 0 && new Set(event.angles).size === event.angles.length && event.angles.every((i) => job.plan!.angles[i]), "Pick different angles from the plan.");
      return { ...job, picks: { angles: event.angles, by: event.by } };
    case "drafted": {
      at("working");
      const { draft: id, angle, text } = event;
      must(!job.drafts.some((draft) => draft.id === id || draft.angle === angle), `Draft ${id} exists already.`);
      must(job.picks!.angles.includes(angle), "Nobody picked this angle.");
      return { ...job, drafts: [...job.drafts, { id, angle, texts: [text], verdicts: [], rounds: 0, byOwner: false, state: "in review" }] };
    }
    case "judged":
      at("working");
      return change(event.draft, ["in review"], (draft) => ({ verdicts: [...draft.verdicts, event.verdict], state: outcome(draft, event.verdict, job.ranking !== undefined) }));
    case "revised":
      at("working");
      return change(event.draft, ["revising"], (draft) => {
        must(draft.rounds < MOST_ROUNDS, `A draft gets ${MOST_ROUNDS} revisions.`);
        // The writer stands by the text and the reviewer does not. Another round would repeat that, so the owner decides.
        if (event.text === latest(draft)) return { state: "escalated" };
        return { texts: [...draft.texts, event.text], rounds: draft.rounds + 1, state: "in review" };
      });
    case "set aside": {
      at("working");
      const extra = surplus(job);
      must(event.drafts.length > 0 && event.drafts.every((id) => extra.includes(id)), "Only a draft that nobody needs is set aside.");
      return { ...job, drafts: job.drafts.map((draft) => (event.drafts.includes(draft.id) ? { ...draft, state: "spare" } : draft)) };
    }
    case "ranked": {
      at("working");
      must(isSettled(job) && !job.ranking, "The drafts are ranked once, when all of them are finished.");
      const passed = job.drafts.filter(({ state }) => state === "ready").map(({ id }) => id);
      must(event.order.length === passed.length && passed.every((id) => event.order.includes(id)), "The ranking names every draft that passed, and no other.");
      return { ...job, ranking: { order: event.order, learned: event.learned } };
    }
    case "chosen": {
      at("yours");
      if (event.by) must(!chosenIn(job) && job.ranking!.order[0] === event.draft, "The reviewer takes only its own first version, and only when nobody has taken one.");
      // Whoever takes another version gives the first one back.
      const { picker: _, ...rest } = job;
      const given = { ...rest, ...(event.by && { picker: event.by }), drafts: job.drafts.map(givenBack) };
      must(["ready", "escalated"].includes(draftOf(given, event.draft).state), `"chosen" is not possible for draft ${event.draft}, which is ${draftOf(given, event.draft).state}.`);
      return { ...given, ...spent(event), ...(event.seen !== undefined && { seen: event.seen }), drafts: given.drafts.map((draft) => (draft.id === event.draft ? { ...draft, state: "chosen" } : draft)) };
    }
    case "edited": {
      at("yours");
      const { picker: _, ...changed } = change(event.draft, ["chosen"], (draft) => ({ texts: [...draft.texts, event.text], byOwner: true, state: "in review" }));
      return { ...changed, ...spent(event) };
    }
    case "check again":
      at("yours");
      return change(event.draft, ["chosen"], () => ({ state: "in review" }));
    case "looked":
      must(job.ranking !== undefined && (now === "yours" || now === "working"), "The text is not on the owner's desk.");
      return { ...job, ...spent(event) };
    case "vouched":
      at("yours");
      return { ...job, accepted: { ...job.accepted, ...event.reasons } };
    case "posted": {
      at("yours");
      must(!job.request.practice, "This is a practice job with made-up facts, so it is never posted.");
      const verdict = (chosenIn(job) ?? refuse("Nobody has taken a version yet.")).verdicts.at(-1)!;
      must(verdict.basis === event.basis, "The text, the brief, the facts, the voice or a check changed after the review. Review it again.");
      const left = bars(verdict, job.accepted ?? {});
      must(!left.length, `These statements have no proof: ${left.map(({ quote, defect }) => quote || defect).join("; ")}`);
      return { ...job, posted: event.where };
    }
    case "rejected": {
      must(now !== "posted" && now !== "rejected", `The job is ${now} already.`);
      const { picker: _, ...rest } = job;
      return { ...rest, ...spent(event), drafts: job.drafts.map(givenBack), rejected: event.why };
    }
  }
}

/** A record in the file of a job. Each one names the seal of the one before it, so none can be taken out unseen. */
export type Entry = { number: number; before: Digest; at: Instant; event: Event };
