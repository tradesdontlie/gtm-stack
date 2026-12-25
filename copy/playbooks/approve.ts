import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { shortDigest } from "../../src/canonical.ts";
import { checkProtected } from "../../src/protected.ts";
import { verifySignature } from "../../src/signature.ts";
import { describeProblems, lockFile, ownerCommand, saveJson, signersFile, type Host } from "../../src/workspace.ts";
import { room, type Engine } from "../engine.ts";
import { bars, chosenIn, isOpen, isTruth, latest, stage, versions, type Draft, type Fact, type Finding, type Job, type Occasion, type Verdict } from "../kernel/job.ts";
import { JOBS_FOLDER, openJob, record } from "../kernel/store.ts";
import { isConfirmed } from "./hear.ts";

/** One text as the owner signs it: the words, what they rest on, and what was still open. */
export type CopyApproval = {
  job: string; draft: string; channel: string; text: string; footer?: string; occasion?: Occasion; basis: string; facts: Fact[]; findings: Finding[];
  /** Why the owner accepts a doubt about the truth of a passage. */
  accepted: Record<string, string>;
  reviewer: Verdict["reviewer"]; voice: string;
  /** Whether the owner has recognized this voice in a blind test. */
  voiceConfirmed: boolean;
  notChosen: string[];
};
/** Everything that the owner took in one go. One signature covers all of it. */
export type Sitting = { at: string; texts: CopyApproval[] };
const SITTINGS = join(JOBS_FOLDER, ".sittings");

/** An approval says that the checks passed, so they have to be the checks that the owner signed. */
export function checksAreSigned(host: Host): void {
  const { problems } = checkProtected(host.plugin, lockFile(host), signersFile(host), host.sealer);
  if (problems.length) throw new Error(`The checks are not the ones that you signed:\n${describeProblems(problems)}\nReview the changes, and then seal and sign them: ${ownerCommand(host, "lock")}`);
}

/** Whether the review of the chosen text is about something that has changed since: the brief, a voice or a check. */
export function isStale(engine: Engine, job: Job): boolean {
  const draft = job.drafts.find(({ state }) => state === "chosen");
  return draft !== undefined && !job.request.practice && room(engine, job).basis(latest(draft)) !== draft.verdicts.at(-1)!.basis;
}
/** The chosen draft, when the review that it has is still about everything as it is now. */
function reviewed(engine: Engine, job: Job): { draft: Draft; verdict: Verdict } {
  const draft = job.drafts.find(({ state }) => state === "chosen");
  if (!draft) throw new Error("Choose a version first.");
  const verdict = draft.verdicts.at(-1)!;
  if (room(engine, job).basis(latest(draft)) !== verdict.basis) throw new Error("The brief, a voice or a check changed after the review, so the text has to be checked again.");
  return { draft, verdict };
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

/** Why the chosen text cannot be signed as it is, or null. */
export function whyNot(engine: Engine, job: Job): string | null {
  if (job.request.practice) return "This is a practice job with made-up facts, so nobody can approve it.";
  if (stage(job) !== "yours") return "It is not on your desk.";
  try {
    const { repair, answer } = hurdles(reviewed(engine, job).verdict, job.accepted);
    const said = ({ quote, defect }: Finding): string => `${quote ? `"${quote}" ` : ""}${defect}`;
    return repair.length ? `This has to be repaired first: ${repair.map(said).join("; ")}` : answer.length ? `This needs a reason or a source: ${answer.map(said).join("; ")}` : null;
  } catch (error) {
    return (error as Error).message;
  }
}

function approvalOf(engine: Engine, id: string): CopyApproval {
  const { job } = openJob(engine.host, id);
  const problem = whyNot(engine, job);
  if (problem) throw new Error(`${id}: ${problem}`);
  const { draft, verdict } = reviewed(engine, job);
  const { request, plan, accepted = {} } = job;
  const { voice } = room(engine, job).desk;
  return {
    job: id, draft: draft.id, channel: request.channel, text: latest(draft), ...(request.footer !== undefined && { footer: request.footer }), ...(request.occasion && { occasion: request.occasion }), basis: verdict.basis, facts: request.facts,
    findings: verdict.findings.filter(isOpen), accepted, reviewer: verdict.reviewer, voice: plan!.voice, voiceConfirmed: isConfirmed(engine, voice), notChosen: versions(job).filter((other) => other.id !== draft.id).map(latest),
  };
}

/** Writes down everything that the owner signs in one go. `content` names exactly these words. */
export function prepare(engine: Engine, ids: readonly string[]): { file: string; content: string } {
  if (!ids.length) throw new Error("Nothing is chosen.");
  const at = engine.host.now().toISOString();
  const sitting: Sitting = { at, texts: ids.map((id) => approvalOf(engine, id)) };
  const folder = join(engine.host.project, SITTINGS);
  const name = `${at.replace(/\W/gu, "-")}-${shortDigest(Buffer.from(JSON.stringify(sitting))).slice(0, 8)}.json`;
  saveJson(folder, name, sitting);
  const file = join(folder, name);
  return { file, content: shortDigest(readFileSync(file)) };
}

/** Closes each job whose text the owner signed, when the job still holds exactly that text. */
export function finish(engine: Engine, file: string): { fingerprint: string; approved: string[]; left: string[] } {
  const signed = verifySignature({ file, signature: `${file}.sig`, signersFile: signersFile(engine.host), purpose: "gtm-copy" });
  if (!signed.ok) throw new Error(signed.reason);
  const { texts } = JSON.parse(readFileSync(file, "utf8")) as Sitting;
  const { fingerprint } = signed;
  const [approved, left]: [string[], string[]] = [[], []];
  for (const text of texts) {
    const { job } = openJob(engine.host, text.job);
    const draft = job.drafts.find(({ state }) => state === "chosen");
    const fits = draft?.id === text.draft && latest(draft) === text.text && draft.verdicts.at(-1)!.basis === text.basis && whyNot(engine, job) === null;
    if (fits) record(engine.host, text.job, { kind: "approved", draft: text.draft, basis: text.basis, sitting: shortDigest(readFileSync(file)), fingerprint });
    (fits ? approved : left).push(text.job);
  }
  return { fingerprint, approved, left };
}

/** The texts under a signature that holds today, by their jobs. A record alone proves nothing, because any program of this account can write one. */
export function signedTexts(host: Host, jobs: readonly Job[]): Map<string, CopyApproval> {
  const folder = join(host.project, SITTINGS);
  const wanted = new Set(jobs.map(({ sitting }) => sitting));
  const files = jobs.length && existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith(".json")).map((name) => join(folder, name)) : [];
  const sittings = files.filter((file) => wanted.has(shortDigest(readFileSync(file)))).filter((file) => verifySignature({ file, signature: `${file}.sig`, signersFile: signersFile(host), purpose: "gtm-copy" }).ok);
  const texts = new Map(sittings.flatMap((file) => (JSON.parse(readFileSync(file, "utf8")) as Sitting).texts.map((text) => [`${shortDigest(readFileSync(file))} ${text.job}`, text])));
  return new Map(jobs.flatMap((job) => {
    const text = texts.get(`${job.sitting} ${job.id}`);
    const draft = chosenIn(job);
    return text && draft?.id === text.draft && latest(draft) === text.text ? [[job.id, text]] : [];
  }));
}
