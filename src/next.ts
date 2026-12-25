import { signedFor } from "./approval.ts";
import { publishable } from "./asset-text.ts";
import { onPath } from "./doctor.ts";
import { packagesIn } from "./go.ts";
import { appendDecision } from "./ledger.ts";
import { inUnit, judge, readOutcomes, worthOf, type MetricReading } from "./outcomes.ts";
import { WINDOWS } from "./paths.ts";
import { mustBeTypable } from "./signature.ts";
import { RESULTS_FOLDER } from "./store.ts";
import { needPerson, type Terminal } from "./terminal.ts";
import type { Approval, Metric } from "./types.ts";
import { openPackage, ownerCommand, save, signersFile, type Host } from "./workspace.ts";

// The loop after a launch. It compares what came back with the thresholds that were signed, and proposes one change for each metric.
// It needs nobody at the keys, so a schedule can run it. It changes no plan: an accepted proposal is the order for the next package, which needs its own signature.

type Change = { change: string; /** The playbook that does it. */ job?: string };
export type Proposal = Change & { id: string; product: string; metric: string; found: string; numbers: [name: string, value: string][] };

const ACTOR = "owner";
const rowFor = (id: string): string => `Proposal ${id}`;

function changeFor(metric: Metric, verdict: ReturnType<typeof judge>["verdict"]): Change | null {
  if (verdict === "met") return { change: "Go on, and prepare the next step of the plan as a new package.", job: "phased-rollout" };
  if (verdict === "killed") {
    return { job: "funnel-diagnosis", change: metric.role === "guardrail" ? "Stop what caused this harm now, and correct it before anything else goes out." : "Stop this launch. Find the step that lost the buyers before you spend more, then change one thing." };
  }
  if (verdict === "between") return { change: "Change nothing yet. Keep it running for the same time once more, and read the number again." };
  return null;
}

type Due = { open: Proposal[]; unread: string[]; unchecked: string[]; broken: string[] };

function dueIn(host: Host, product: string): Omit<Due, "broken"> {
  const today = host.now().toISOString().slice(0, 10);
  const [open, unread]: [Proposal[], string[]] = [[], []];
  const pkg = openPackage(host, product);
  const signed = signedFor(host, pkg);
  if (!signed) return { open, unread, unchecked: [] };
  const { assumptions = [] } = JSON.parse(new TextDecoder().decode(pkg.read(signed)!)) as Approval;
  const isChecked = (id: string): boolean => pkg.decisions.some(({ decision }) => decision.startsWith(`Assumption ${id}`) && !/^[\w-]/u.test(decision.slice(`Assumption ${id}`.length)));
  const unchecked = assumptions.filter(({ id, on }) => on <= today && !isChecked(id))
    .map(({ id, assume, on, how, otherwise }) => `${product}: ${id}, since ${on}: ${publishable(`${assume} ${how} If it is wrong: ${otherwise}`)}`);
  const settled = new Set(pkg.decisions.filter(({ actor }) => actor === ACTOR).map(({ decision }) => decision));
  const outcomes = readOutcomes(pkg, host.sealer);
  for (const metric of pkg.metrics?.metrics ?? []) {
    const reading = outcomes.findLast((outcome): outcome is MetricReading => outcome.kind === "metric" && outcome.metric === metric.id && outcome.evidence === "market");
    if (!reading) {
      if (today >= metric.decideOn) unread.push(`${product}: ${metric.name} was due on ${metric.decideOn}. Read it from: ${metric.readFrom}.`);
      continue;
    }
    const { verdict, message, value, range, realBuyers } = judge(metric, reading, today, worthOf(pkg.root, reading, { sealer: host.sealer, signersFile: signersFile(host) }));
    const change = changeFor(metric, verdict);
    const id = `${product}/${metric.id}/${reading.day}`;
    if (!change || settled.has(rowFor(id))) continue;
    const show = (x: number): string => inUnit(metric.unit, x);
    open.push({
      id, product, metric: metric.id, found: message, ...change,
      numbers: [
        ["Counted", `${reading.numerator}${reading.denominator === undefined ? "" : ` of ${reading.denominator}`}`], ["Result", show(value)],
        ...(range ? [["The real rate is probably", `${show(range.low)} to ${show(range.high)}`] as [string, string]] : []),
        ["Target", show(metric.target)], ["Stop at", show(metric.kill)], ["Read on", reading.day], ["Read from", `${RESULTS_FOLDER}/${reading.source.file}`], ["Confirmed by your signature", realBuyers ? "yes" : "no"],
      ],
    });
  }
  return { open, unread, unchecked };
}

/** Every open proposal, the numbers and assumptions that are due and that nobody has looked at, and the packages that cannot be read. */
export function proposals(host: Host): Due {
  const due: Due = { open: [], unread: [], unchecked: [], broken: [] };
  for (const product of packagesIn(host.project)) {
    try {
      const { open, unread, unchecked } = dueIn(host, product);
      due.open.push(...open);
      due.unread.push(...unread);
      due.unchecked.push(...unchecked);
    } catch (error) {
      due.broken.push(`${product}: ${(error as Error).message}`);
    }
  }
  return due;
}

const pageFile = ({ product, metric }: Proposal): string => `launch/${product}/${RESULTS_FOLDER}/proposals/${metric}.md`;
/** The page of a proposal, for reading. Nothing reads it back: accepting works everything out again from the sealed results. */
function writePage(host: Host, proposal: Proposal, state = "waits for your decision"): void {
  const { id, found, change, numbers } = proposal;
  save(host.project, pageFile(proposal), [
    `# Proposal ${id}: ${state}`, `**Proposed:** ${change}`, `**What came back:** ${found}`,
    `| | |\n| --- | --- |\n${numbers.map((cells) => `| ${cells.join(" | ")} |`).join("\n")}`,
    `Accept it in your own terminal:\n\n    ${ownerCommand(host, "next", "accept", id)}`, `Or refuse it:\n\n    ${ownerCommand(host, "next", "refuse", id)}`,
    "Accepting sends, publishes and buys nothing. The change becomes a new package, and you sign that one too.",
  ].join("\n\n").concat("\n"));
}

function settle(host: Host, act: "accept" | "refuse", id: string | undefined, open: readonly Proposal[]): string {
  const proposal = open.find((one) => one.id === id);
  if (!proposal) throw new Error(`There is no open proposal "${id ?? ""}". Open are: ${open.map((one) => one.id).join(", ") || "none"}.`);
  const { product, metric, found, change, job } = proposal;
  const at = host.now().toISOString();
  appendDecision(openPackage(host, product).root, { at, actor: ACTOR, decision: rowFor(proposal.id), why: found, evidence: `metric ${metric}`, result: act === "accept" ? `accepted: ${change}` : "refused" });
  writePage(host, proposal, `${act === "accept" ? "accepted" : "refused"} on ${at.slice(0, 10)}`);
  if (act === "refuse") return "Refused. It will not be proposed again for this reading.";
  return job ? `Accepted. Say this to the agent:\n\n   Use gtm-mode, job ${job}. I accepted this change for ${product}: ${change}` : `Accepted. ${change}`;
}

/** The command that runs `next` each week, for the program of this computer that starts things on time. */
function weekly(host: Host): string {
  const command = ownerCommand(host, "next").replace(/^node(?= )/u, `"${process.execPath.replaceAll("\\", "/")}"`);
  for (const path of [process.execPath, host.plugin, host.project]) mustBeTypable(path);
  const after = "It compares the results in this folder with the plans that you signed, and writes its proposals. It never publishes, sends or buys anything.";
  if (WINDOWS) {
    const name = `gtm next, ${host.project.split(/[\\/]/u).at(-1)}`;
    const quoted = (text: string): string => `'${text.replaceAll("'", "''")}'`;
    return [
      "To have the results read every Monday at 9:00, paste this into PowerShell:", "",
      // `cmd /k` takes one pair of quotation marks away and keeps the window open, so that the result can be read.
      `Register-ScheduledTask -TaskName ${quoted(name)} -Trigger (New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday -At 09:00) -Settings (New-ScheduledTaskSettingsSet -StartWhenAvailable) -Action (New-ScheduledTaskAction -Execute cmd.exe -Argument ${quoted(`/k "${command}"`)})`, "",
      `A window then shows the result. ${after}`, `To end it: Unregister-ScheduledTask -TaskName ${quoted(name)}`,
    ].join("\n");
  }
  if (!onPath("crontab")) return `This computer has no program that starts things on time. Run this once a week yourself:\n\n   ${command}\n\n${after}`;
  const result = `${host.project}/launch/next.txt`;
  return [
    "To have the results read every Monday at 9:00, paste this into your terminal:", "",
    `(crontab -l 2>/dev/null; echo '${`0 9 * * 1 ${command} > "${result}" 2>&1`.replaceAll("'", String.raw`'\''`)}') | crontab -`, "",
    `The result is then in ${result}. ${after}`, "To end it, run crontab -e and remove that line.",
  ].join("\n");
}

export function next(host: Host, [act, id]: string[], terminal: Terminal): { text: string; ok: boolean } {
  if (act === "weekly") return { ok: true, text: weekly(host) };
  if (act !== undefined && act !== "accept" && act !== "refuse") throw new Error("Use: next, next accept <proposal>, next refuse <proposal> or next weekly.");
  if (act) needPerson(terminal);
  const { open, unread, unchecked, broken } = proposals(host);
  if (act) return { ok: true, text: settle(host, act, id, open) };
  for (const proposal of open) writePage(host, proposal);
  if (![open, unread, unchecked, broken].some((list) => list.length)) return { ok: true, text: "Nothing is due." };
  return {
    ok: !broken.length,
    text: [
      ...open.flatMap((one) => [`${one.id}`, `  What came back: ${one.found}`, `  Proposed: ${one.change}`, `  All numbers: ${pageFile(one)}`, `  ${ownerCommand(host, "next", "accept", one.id)}`, ""]),
      ...(unread.length ? ["Due, and nobody has read it. Ask the agent to read back the results:", ...unread.map((line) => `- ${line}`), ""] : []),
      ...(unchecked.length ? ["Assumptions of the plan that are due for a check. Ask the agent to check each one and to log it as \"Assumption <its name>\":", ...unchecked.map((line) => `- ${line}`), ""] : []),
      ...(broken.length ? ["These cannot be read. Ask the agent to repair them:", ...broken.map((line) => `- ${line}`)] : []),
    ].join("\n").trimEnd(),
  };
}
