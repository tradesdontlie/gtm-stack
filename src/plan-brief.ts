import { asRead, parseAsset } from "./asset-text.ts";
import { line, usd, visible } from "./brief.ts";
import { sha256 } from "./canonical.ts";
import { inUnit } from "./outcomes.ts";
import { SAMPLE, shownPromises, type Judged, type Plan, type PlanApproval } from "./plan.ts";
import { EXTRAS_FOLDER, PLAN_FOLDER, RECORD_FILE } from "./store.ts";
import { normalize } from "./text.ts";
import type { Package } from "./types.ts";

// What the owner reads before they say yes to a plan that an agent wrote freely: the agent's own brief, and below it what only the program can say.

const WIDTH = 100;
/** Each line of the agent gets a bar, also one that a terminal would break, so that nothing the agent writes can look like the program's part. */
const barred = (text: string): string[] => visible(text).trim().split("\n").flatMap((row) => (row.trimEnd().match(new RegExp(String.raw`.{1,${WIDTH}}(?=\s|$)|.{1,${WIDTH}}`, "gu")) ?? [""]).map((part) => `│ ${part.trimEnd()}`));
const said = ({ file, sentence }: Judged): string => `- ${file}: "${line(sentence)}"`;
const section = (title: string, rows: string[]): string[] => (rows.length ? [`## ${title}`, "", ...rows, ""] : []);

/** `channels` are those whose rules are on file. */
export function renderPlan(pkg: Package, approval: PlanApproval, plan: Plan, channels: ReadonlyMap<string, unknown>): { brief: string; record: string } {
  const { files, judged, points, sources, saved } = plan;
  const own = files.find(({ kind }) => kind === "brief");
  const inTexts = judged.filter(({ kind }) => kind === "buyers");
  const inBrief = judged.filter(({ kind }) => kind === "brief");
  const are = (list: readonly Judged[], state: Judged["verdict"]["state"]): Judged[] => list.filter(({ verdict }) => verdict.state === state);
  const once = (list: readonly Judged[]): Judged[] => [...new Map(list.toReversed().map((one) => [normalize(one.sentence).toLowerCase(), one])).values()].toReversed();
  const assumed = are(inTexts, "assumption");
  const promises = shownPromises(plan);
  const blanks = [...new Set(files.filter(({ kind }) => kind === "buyers").flatMap(({ text }) => parseAsset(text).blanks))];
  const count = (list: readonly Judged[]): string => `${are(list, "proven").length} stand in a source that the program saved or come out of a sum, ${are(list, "unproven").length} are not proven`;
  const record = [
    `# What stands behind the plan for ${line(pkg.meta.title)}`, "", "Every sentence, with the source in which the program found what it states.", "",
    ...files.flatMap(({ name }) => section(name, judged.filter(({ file }) => file === name).map(({ sentence, verdict }) =>
      `- ${verdict.state === "proven" ? `proven by ${verdict.by.map(line).join(" and ") || "a sum"}` : verdict.state === "unproven" ? `NOT PROVEN. ${line(verdict.why)}` : verdict.state === "rest" ? "states nothing" : verdict.state}: "${line(sentence)}"`))),
  ].join("\n");
  const brief = [
    `# ${line(pkg.meta.title)}: what you say yes to`, "",
    "Every line with a bar on its left was written by the agent. Everything below them was written by the program, from what it checked itself.", "",
    ...barred(own ? (/\.html?$/iu.test(own.name) ? asRead(own.text) : own.text) : ""), "",
    "# What the program says", "",
    ...section("You allow only this", [
      ...approval.actions.map(({ type, channel, what, undo, asset, part, on }) => `- ${type} on ${channel}${on ? `, ${on}` : ""}: ${line(what)}${asset ? ` Text: ${PLAN_FOLDER}/${files.find(({ id }) => id === asset)?.name}${part ? `, the message under "${line(part)}"` : ""}.` : ""} To undo it: ${line(undo)}`),
      `- At most ${usd(approval.spendCapUsd)} in all, until ${approval.expires.slice(0, 16).replace("T", " ")} UTC.`,
    ]),
    // Buying something, such as a test in a lab, says nothing to anybody, so no channel has rules for it.
    ...section("Nobody looked up the rules here", [...new Set(approval.actions.filter(({ type, channel }) => type !== "spend" && !channels.has(channel)).map(({ channel }) => channel))].map((channel) =>
      `- ${channel}. What the law or the place itself asks for is not on file, so check it before you say yes.`)),
    ...section("These numbers decide", (pkg.metrics?.metrics ?? []).map(({ name, unit, target, kill, decideOn, readFrom }) =>
      `- ${line(name)}: ${inUnit(unit, target)} is the goal, ${inUnit(unit, kill)} stops it. Read on ${decideOn} from ${line(readFrom)}.`)),
    ...section("What was checked", [
      `- Statements in the texts for buyers: ${count(inTexts)}.`, `- Statements in the agent's brief: ${count(inBrief)}.`,
      `- Checked ${saved?.round ?? 0} times, the last time on ${saved?.at.slice(0, 10) ?? "no day"}. Each one with its source: ${RECORD_FILE}`,
    ]),
    ...section("Not proven", are([...inTexts, ...inBrief], "unproven").map((one) => `${said(one)} ${line(one.verdict.why)}`)),
    ...section("Buyers are told these as assumptions", once(assumed.filter(({ verdict }) => verdict.why !== SAMPLE)).map(said)),
    ...section("Samples with invented figures", [...Map.groupBy(assumed.filter(({ verdict }) => verdict.why === SAMPLE), ({ file }) => file)].map(([file, lines]) =>
      `- ${file}. Its first lines tell buyers that the figures are invented, so nothing had to prove them: ${lines.length} ${lines.length === 1 ? "line" : "lines"}.`)),
    ...section("You promise these to buyers. Each has to be true on the day the text goes out", [
      ...promises.map(({ lead, others }) => `${said(lead)}${others ? ` The texts say this ${others === 1 ? "once" : `${others} times`} more in other words.` : ""}`),
      ...(promises.some(({ others }) => others) ? [`- Every one of them, word for word: ${RECORD_FILE}`] : []),
    ]),
    ...section("A reader raised this, and the agent answered", points.flatMap(({ file, words, problem, refused }) => (refused ? [`- ${file}${words ? `, "${line(words)}"` : ""}: ${line(problem)} The agent answers: ${line(refused)}`] : []))),
    ...section("Still open", points.filter(({ refused, problem }) => !refused && !problem.startsWith("Not proven.")).map(({ file, words, problem, change }) => `- ${file}${words ? `, "${line(words)}"` : ""}: ${line(problem)}${change ? ` Proposed: ${line(change)}` : ""}`)),
    ...section("Nobody checked these files. They are for you, and no action may send them", pkg.files.filter((file) => file.startsWith(`${EXTRAS_FOLDER}/`)).map((file) => `- ${line(file)}`)),
    ...section("Give these with your yes", blanks.map((blank) => `- ${line(blank)}`)),
    ...section("Files", [
      ...sources.filter(({ by }) => by === "owner").map(({ name, raw }) => `- ${name}, which the agent says you handed over. SHA-256 ${sha256(raw).slice(0, 16)}`),
      ...files.map(({ name, text }) => `- ${PLAN_FOLDER}/${name}. SHA-256 ${sha256(text).slice(0, 16)}`),
      `- ${RECORD_FILE}. SHA-256 ${sha256(record)}`, `- Everything together: ${approval.packageDigest}`,
    ]),
  ].join("\n");
  return { brief: `${brief.trimEnd()}\n`, record: `${record.trimEnd()}\n` };
}
