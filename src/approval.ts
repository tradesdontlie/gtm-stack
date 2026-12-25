import { rmSync } from "node:fs";
import { basename, join } from "node:path";
import { renderBrief } from "./brief.ts";
import { sha256, shortDigest } from "./canonical.ts";
import { recheck, type CaptureDeps } from "./capture.ts";
import { START } from "./ledger.ts";
import { RECHECK_DAYS } from "./rules/approval.ts";
import { check } from "./schema.ts";
import { rank } from "./score.ts";
import { isPlan, planProblems, readPlan, textsOf, type PlanApproval } from "./plan.ts";
import { renderPlan } from "./plan-brief.ts";
import { APPROVALS_FOLDER, BRIEF_FILE, packageDigest, RECORD_FILE } from "./store.ts";
import type { Approval, Package, Problem } from "./types.ts";
import { checkApproval, validate, type Report } from "./validate.ts";
import { context, describeProblems, openPackage, packageRoot, save, type Host } from "./workspace.ts";
import { YES_END, yesTo } from "./yes.ts";

export type Proposal = Pick<Approval, "kind" | "actions" | "spendCapUsd" | "expires" | "settles" | "why" | "questions" | "assumptions" | "steps">;

export type PlanProposal = Pick<PlanApproval, "kind" | "actions" | "spendCapUsd" | "expires">;

const DAY_MS = 86_400_000;
const refusal = (message: string): Problem => ({ rule: "approval-match", where: "approval", message });
/** What the owner reads for this approval, and what speaks against it. A plan that an agent wrote freely has no records, so it is judged by its check. */
function judged(host: Host, pkg: Package, approval: Approval): { problems: Problem[]; weak: Report["weak"]; page: () => { brief: string; record: string } } {
  if (isPlan(pkg)) {
    const prepared = new Date(approval.prepared);
    const plan = readPlan(host, pkg, Number.isNaN(prepared.getTime()) ? host.now() : prepared);
    return { problems: planProblems(host, pkg, approval, plan), weak: [], page: () => renderPlan(pkg, approval, plan, context(host, pkg).channels) };
  }
  const ctx = context(host, pkg);
  const report = validate(pkg, ctx, approval);
  return { problems: checkApproval(pkg, approval, report, ctx), weak: report.weak, page: () => renderBrief({ pkg, approval, report, ranking: pkg.bets && rank(pkg.bets) }) };
}

const fileName = (text: string | Uint8Array): string => `${APPROVALS_FOLDER}/${shortDigest(text)}.json`;
const approvalFiles = ({ files }: Package): string[] => files.filter((path) => path.startsWith(`${APPROVALS_FOLDER}/`) && path.endsWith(".json"));

function drafted(host: Host, product: string, proposal: Proposal | PlanProposal): ReturnType<typeof judged> & { pkg: Package; draft: Approval } {
  const pkg = openPackage(host, product);
  // `read` tells the two kinds of approval apart by the package, as here.
  const draft = {
    ...proposal, product, prepared: host.now().toISOString(), log: pkg.decisions.at(-1)?.chain ?? START,
    packageDigest: packageDigest(pkg.root), brief: START,
  } as Approval;
  return { pkg, draft, ...judged(host, pkg, draft) };
}

/** Writes the brief and the approval that the owner is asked for, or says what stands in the way. */
export async function propose(host: Host, product: string, proposal: Proposal | PlanProposal, deps: CaptureDeps, lastReading?: () => Promise<object | null>): Promise<object> {
  let now = drafted(host, product, proposal);
  // Fetching the pages takes time and adds to the package, so everything else must be right first.
  const others = now.problems.filter(({ rule }) => rule !== "source-recheck");
  if (proposal.kind === "launch" && !others.length && !isPlan(now.pkg)) {
    await recheck(packageRoot(host, product), deps);
    now = drafted(host, product, proposal);
  }
  if (!others.length && isPlan(now.pkg)) {
    const held = await lastReading?.();
    if (held) return held;
    now = drafted(host, product, proposal);
  }
  const { pkg, draft, weak, page } = now;
  const problems = others.length ? others : now.problems;
  if (problems.length) throw new Error(`The ${proposal.kind} approval was not prepared, because of this:\n${describeProblems(problems)}`);

  const { brief, record } = page();
  const text = `${JSON.stringify({ ...draft, brief: sha256(brief) }, null, 2)}\n`;
  // The one that waited is gone, so a yes to the page that the owner has on screen never counts for a newer one.
  for (const file of approvalFiles(pkg)) if (!pkg.files.includes(`${file}${YES_END}`)) rmSync(join(pkg.root, file));
  save(pkg.root, BRIEF_FILE, brief);
  save(pkg.root, RECORD_FILE, record);
  save(pkg.root, fileName(text), text);
  const approval = basename(fileName(text), ".json");
  return {
    approval, brief: join(pkg.root, BRIEF_FILE), record: join(pkg.root, RECORD_FILE), weakPoints: weak,
    next: `Stop here. Tell the owner in plain words what they decide, link the brief and ask for their yes. When they agree, in whatever words, call gtm_approve with of "${approval}" and their words.`,
  };
}

export type ApprovalState = {
  state: "none" | "waiting for the owner's yes" | "approved" | "refused";
  approval: Approval | null;
  problems: Problem[];
  /** The digest that names the approval on disk. */
  name?: string;
  /** The brief, when it is exactly what the program writes for these records. */
  brief?: string;
  /** What stands behind it, under the same condition. */
  record?: string;
  /** What the owner said, and when. */
  yes?: { words: string; at: string };
};

const AGAIN = "Prepare the approval again with gtm_propose.";

function read(pkg: Package, file: string): Approval | string {
  const bytes = pkg.read(file);
  if (!bytes || fileName(bytes) !== file) return `${file} changed after the program wrote it. ${AGAIN}`;
  try {
    const given: unknown = JSON.parse(new TextDecoder().decode(bytes));
    const mistakes = check(isPlan(pkg) ? "planApproval" : "approval", given, file);
    return mistakes.length ? mistakes.join("; ") : (given as Approval);
  } catch {
    return `${file} is not valid JSON. ${AGAIN}`;
  }
}

/** The approval that the owner gave for exactly this content, also when its time is over. */
export function approvedFor(host: Host, pkg: Package): string | undefined {
  const files = approvalFiles(pkg).filter((file) => pkg.files.includes(`${file}${YES_END}`));
  if (!files.length) return undefined;
  const content = packageDigest(pkg.root);
  return files.find((file) => {
    const approval = read(pkg, file);
    return typeof approval !== "string" && approval.packageDigest === content && yesTo(join(pkg.root, file), host.sealer).ok;
  });
}

/** The texts that this approval sends out, with their blanks. */
export const textsIn = (pkg: Package, { actions }: Approval): ReturnType<typeof textsOf> => textsOf(pkg).filter(({ id }) => actions.some(({ asset }) => asset === id));

/** Everything that decides whether this package may go out: the approval, the brief and the owner's yes. */
export function approvalState(host: Host, pkg: Package): ApprovalState {
  const found = approvalFiles(pkg).map((file) => ({ file, given: read(pkg, file) }));
  const broken = found.flatMap(({ given }) => (typeof given === "string" ? [refusal(given)] : []));
  const problems = [...broken];
  const last = found.flatMap(({ file, given }) => (typeof given === "string" ? [] : [{ file, approval: given }]))
    .sort((a, b) => Date.parse(a.approval.prepared) - Date.parse(b.approval.prepared)).at(-1);
  if (!last) return { state: broken.length ? "refused" : "none", approval: null, problems };

  const { file, approval } = last;
  const { problems: against, page } = judged(host, pkg, approval);
  problems.push(...against);

  const { brief, record } = page();
  const onDisk = (file: string, text: string): boolean => sha256(pkg.read(file) ?? "") === sha256(text);
  // The brief names the digest of the record, so a brief that is genuine proves both.
  const genuine = sha256(brief) === approval.brief && onDisk(BRIEF_FILE, brief) && onDisk(RECORD_FILE, record);
  if (!genuine) problems.push(refusal("The brief or the record behind it is not what the program writes for this package. Prepare the approval again."));

  const yes = pkg.files.includes(`${file}${YES_END}`) ? yesTo(join(pkg.root, file), host.sealer) : null;
  if (yes && !yes.ok) problems.push(refusal(yes.reason));
  if (!yes && host.now().getTime() - Date.parse(approval.prepared) > RECHECK_DAYS * DAY_MS) {
    problems.push(refusal(`Nobody agreed to this approval in the ${RECHECK_DAYS} days after it was prepared. Prepare it again, so that the pages behind it are checked again.`));
  }
  return {
    state: problems.length ? "refused" : yes ? "approved" : "waiting for the owner's yes",
    approval, problems, name: basename(file, ".json"),
    ...(genuine && { brief, record }),
    ...(yes?.ok && { yes: { words: yes.words, at: yes.at } }),
  };
}
