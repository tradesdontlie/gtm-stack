import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { answerFor, remember } from "./answers.ts";
import { approvalState, textsIn } from "./approval.ts";
import { parseAsset, publishable } from "./asset-text.ts";
import { resultSources } from "./outcomes.ts";
import { RUN_FILE, runIn } from "./paths.ts";
import { changesSince, heldoutTasks, lockContents, readLock, type ProtectedLock } from "./protected.ts";
import { APPROVALS_FOLDER, RESULTS_FOLDER } from "./store.ts";
import type { Package } from "./types.ts";
import { sayYes } from "./yes.ts";
import { describeProblems, lockFile, openPackage, saveJson, type Host } from "./workspace.ts";

// What happens when the owner says yes in the chat.

// --- The checks that judge the agents' work ----------------------------------------------

const seal = (host: Host, lock: ProtectedLock): void => saveJson(dirname(lockFile(host)), basename(lockFile(host)), host.sealer.seal(lock));
/** The checks as they were when the owner last said yes. Before the first time, as they are now. */
export const knownChecks = (host: Host): ProtectedLock => readLock(lockFile(host), host.sealer) ?? lockContents(host.plugin, host.home);
/** What changed in the checks since the owner last said yes. After an update of the suite that is normal. The owner hears it and decides. */
export function changedChecks(host: Host): string[] {
  const known = readLock(lockFile(host), host.sealer);
  return known ? changesSince(host.plugin, known, host.sealer) : [];
}
const acceptChecks = (host: Host): void => seal(host, { ...lockContents(host.plugin, host.home), heldout: knownChecks(host).heldout });
/** The owner's own test tasks, as they are after the owner added some. */
export const acceptTasks = (host: Host): void => seal(host, { ...knownChecks(host), heldout: heldoutTasks(host.home) });

// --- The texts, ready to use ---------------------------------------------------------------

/** The blanks of these texts that nobody has given the words for yet. One from another product comes with it as a suggestion. */
export function openBlanks(host: Host, pkg: Package, texts: ReturnType<typeof textsIn>): { blank: string; suggestion?: string }[] {
  return [...new Set(texts.flatMap(({ text }) => parseAsset(text).blanks))].flatMap((blank) => {
    const known = answerFor(host.home, blank, pkg.meta.product);
    return known?.sure ? [] : [{ blank, ...(known && { suggestion: known.value }) }];
  });
}

/** Writes the texts to `texts/<product>/`, with every blank filled that the owner has given the words for. */
function writeTexts(host: Host, pkg: Package, texts: ReturnType<typeof textsIn>): string[] {
  const folder = join(host.project, "texts", basename(pkg.root));
  mkdirSync(folder, { recursive: true });
  return texts.map(({ file, text }) => {
    const path = join(folder, file);
    // The owner may have changed words there, so a second run only fills in what is still blank.
    const before = existsSync(path) ? readFileSync(path, "utf8") : publishable(text);
    const filled = parseAsset(text).blanks.reduce((words, blank) => {
      const known = answerFor(host.home, blank, pkg.meta.product);
      return known?.sure ? words.replaceAll(`[${blank}]`, () => known.value) : words;
    }, before);
    writeFileSync(path, filled);
    return path;
  });
}

// --- The yes ---------------------------------------------------------------------------------

/** Marks the run of a product as approved, so that the hook asks instead of refusing. The open run of another product in the same folder goes on. */
function markApproved({ project }: Host, product: string, approvedUntil: string): void {
  const run = runIn(project) === "open" ? JSON.parse(readFileSync(join(project, RUN_FILE), "utf8")) as { product?: string } : { product };
  if (run.product === product) saveJson(project, RUN_FILE, { ...run, approvedUntil });
}

/** `of` names what the owner saw: the approval that `gtm_propose` returned, or a file with results. */
export type YesInput = { of: string; words: string; blanks?: { blank: string; words: string }[] };

/** Records the owner's yes. For a launch it also writes the final texts, and a second call fills in blanks that the owner gave later. */
export function approve(host: Host, product: string, { of, words, blanks = [] }: YesInput): object {
  const pkg = openPackage(host, product);
  if (resultSources(pkg.root).some((entry) => entry.kind === "source" && entry.file === of)) {
    sayYes(join(pkg.root, RESULTS_FOLDER, of), words, host);
    return { confirmed: of, next: "Its numbers now count as what real buyers did." };
  }
  const { state, problems, name } = approvalState(host, pkg);
  if (!name) throw new Error("There is no approval to say yes to. Call gtm_propose first, and show the owner the brief.");
  if (of !== name) throw new Error(`The owner agreed to "${of}", and what waits now is "${name}". Show them the new brief and ask again.`);
  if (problems.length) throw new Error(`This cannot be approved as it is:\n${describeProblems(problems)}`);
  if (state !== "approved") {
    sayYes(join(pkg.root, APPROVALS_FOLDER, `${name}.json`), words, host);
    acceptChecks(host);
  }
  const agreed = openPackage(host, product);
  const { approval, yes, problems: left } = approvalState(host, agreed);
  if (!approval || !yes) throw new Error(`The yes does not count:\n${describeProblems(left)}`);
  markApproved(host, product, approval.expires);
  for (const { blank, words: given } of blanks) remember(host.home, blank, product, given);
  const texts = textsIn(agreed, approval);
  const files = texts.length ? writeTexts(host, agreed, texts) : [];
  const open = openBlanks(host, agreed, texts);
  return {
    approved: agreed.meta.title, until: approval.expires, theySaid: yes.words, texts: files, stillBlank: open,
    next: `${open.length ? "Ask the owner for what is still blank, all in one message, and call this tool again with blanks. " : ""}Nothing went out. Carry out the plan with the playbook release: Claude Code asks the owner before each tool that publishes, sends or buys.`,
  };
}
