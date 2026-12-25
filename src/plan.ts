import { extname } from "node:path";
import { addressesIn, placeOf } from "./addresses.ts";
import { publishable } from "./asset-text.ts";
import { digest, sha256 } from "./canonical.ts";
import { capture, type CaptureDeps } from "./capture.ts";
import { brokenChannelRules } from "./channel-rules.ts";
import { evidence, figures, strongFigures, unproven } from "./figures.ts";
import { announce, firstBrokenRow, isNewest } from "./ledger.ts";
import { inParallel } from "./parallel.ts";
import { changesBetween, type View } from "./pass.ts";
import { fencedOff, jsonIn, judge, proofPrompt, readProposals, sentencesOf, type PlanFile, type Proposal, type Source, type Verdict, type Wanted } from "./proof.ts";
import { prompt } from "./review.ts";
import { approvalFits, RECHECK_DAYS } from "./rules/approval.ts";
import { leadsTo } from "./rules/links.ts";
import { slips } from "./slips.ts";
import { CHECK_FILE, PLAN_FOLDER, unlistedFiles } from "./store.ts";
import { contains, normalize, readable } from "./text.ts";
import type { Approval, Package, Problem, Sealed } from "./types.ts";
import { context, openPackage, packageRoot, readConfig, saveJson, type Host } from "./workspace.ts";

// A launch package that an agent wrote freely: a brief, the texts for the first buyers, and a file with sums and sources, all in the folder `plan`.
// The agent writes. Two readers without tools go over it side by side, one for the truth of each sentence and one for mistakes.
// Code decides what is proven, keeps the result under a seal, and says what still stops an approval.

/** A point for the author. `stops` means that nothing goes out while it is open, whatever the author answers. `keys` name it across rounds. */
export type Point = { id: string; file: string; words: string; problem: string; change: string; stops: boolean; refused?: string; keys: string[] };
type Remark = { file: string; words: string; problem: string; change: string };
type Saved = {
  at: string; round: number; /** The files that were read. */ plan: string; goal: string;
  proposals: Record<string, Proposal>; remarks: Remark[]; answers: Record<string, string>; /** The place in this list numbers a point. */ ids: string[]; unopened: Record<string, string>;
  /** What the second reader knows, and what stood there when it last read everything. */
  view: View; whole: View;
  /** Which promises say the same thing. The first of each stands for the rest in the owner's brief. */ groups?: string[][];
};
export type Judged = { file: string; kind: PlanFile["kind"]; sentence: string; verdict: Verdict };
export type Plan = { files: PlanFile[]; sources: Source[]; saved: Saved | null; judged: Judged[]; points: Point[] };
/** Asks the first reviewer who answers, and reads the answer. */
export type Ask = <T>(text: string, read: (answer: string) => T, effort: "medium" | "high") => Promise<T>;

const [MOST_POINTS, LAST_ROUND, MOST_PAGES, PAGES_AT_ONCE, MOST_CHANGED, MOST_PROMISES, LONGEST_BRIEF] = [12, 3, 60, 8, 0.3, 8, 600];
const DAY_MS = 86_400_000;
const keyOf = (file: string, sentence: string): string => `${file}\n${sentence}`;
const digestOf = (files: readonly PlanFile[]): string => digest(files.map(({ name, text }) => [name, sha256(text)]));

export const isPlan = ({ files }: Pick<Package, "files">): boolean => files.some((file) => file.startsWith(`${PLAN_FOLDER}/`));

/** Writers choose their own names, such as `0_BRIEF.md` and `sums-and-sources.md`. Any other file counts as a text for buyers, so that none gets past the check by its name. */
const kindOf = (name: string): PlanFile["kind"] =>
  /^(?:\d+[-_. ]*)?brief(?![a-z])/iu.test(name) ? "brief" : /(?<![a-z])(?:sources?|sums|numbers|workings?|evidence)(?![a-z])/iu.test(name) ? "sources" : "buyers";

/** The name of a file as an action writes it: `Care_Card.html` is `care-card`. */
const idOf = (name: string): string => name.slice(0, -extname(name).length).toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "");

/** The message under a heading, up to the next heading of its level or above. The start of a heading is enough when it fits only one. */
function partOf(text: string, wanted: string): string | undefined {
  const plain = (words: string): string => normalize(words.replace(/[*_`#]/gu, "")).toLowerCase();
  const heads = [...text.matchAll(/^(#{1,6})[ \t]+(.+)$/gmu)].map(({ index, 1: marks, 2: words }) => ({ index, level: marks!.length, words: plain(words!) }));
  const same = heads.filter(({ words }) => words === plain(wanted));
  const [found, second] = same.length ? same : heads.filter(({ words }) => words.startsWith(plain(wanted)));
  return found && !second ? text.slice(found.index, heads.find(({ index, level }) => index > found.index && level <= found.level)?.index) : undefined;
}

function filesOf(pkg: Package): { files: PlanFile[]; unread: string[] } {
  const names = pkg.files.filter((file) => file.startsWith(`${PLAN_FOLDER}/`)).map((file) => file.slice(PLAN_FOLDER.length + 1)).sort();
  const good = names.filter((name) => /^[\w.-]+\.(?:md|txt|html?)$/iu.test(name));
  return {
    unread: names.filter((name) => !good.includes(name)),
    files: good.map((name) => {
      const text = new TextDecoder().decode(pkg.read(`${PLAN_FOLDER}/${name}`) ?? new Uint8Array());
      return { name, id: idOf(name), kind: kindOf(name), text, sentences: sentencesOf(name, text) };
    }),
  };
}

/** Every sealed source whose file is as it was saved. The newest copy of a page counts, and only for some days. */
function sourcesOf(host: Host, pkg: Package, now: Date): Source[] {
  const found = new Map<string, Source>();
  for (const entry of pkg.sources) {
    if (entry.kind !== "source" || !host.sealer.valid(entry)) continue;
    const bytes = pkg.read(entry.file);
    if (!bytes || sha256(bytes) !== entry.sha256 || (entry.origin === "captured" && now.getTime() - Date.parse(entry.at) > RECHECK_DAYS * DAY_MS)) continue;
    const name = entry.origin === "captured" ? entry.url : entry.file.replace(/^sources\//u, "");
    found.set(name, { name, by: entry.origin === "captured" ? "web" : "owner", text: readable(bytes), raw: new TextDecoder().decode(bytes) });
  }
  return [...found.values()];
}

/** The last check, when its seal is real and no newer one was put aside. */
function savedIn(host: Host, pkg: Package): Saved | null {
  const bytes = pkg.read(CHECK_FILE);
  if (!bytes) return null;
  try {
    const saved = JSON.parse(new TextDecoder().decode(bytes)) as Sealed<Saved>;
    const { seal, ...content } = saved;
    return host.sealer.valid(saved) && firstBrokenRow(pkg.decisions) === null && isNewest(pkg.decisions, CHECK_FILE, seal) ? content : null;
  } catch {
    return null;
  }
}

const channelIn = (id: string, channels: Iterable<string>): string | undefined =>
  [...channels].filter((channel) => `-${id}-`.includes(`-${channel}-`)).sort((a, b) => b.length - a.length)[0];

/** What code sees by itself. Everything here can be repaired, so it stops a text for buyers until it is. */
function seenByCode(host: Host, pkg: Package, files: readonly PlanFile[], unread: readonly string[], unopened: Readonly<Record<string, string>>, now: Date): Omit<Point, "id">[] {
  const channels = context(host, pkg).channels;
  const at = (file: string, words: string, problem: string, change: string, stops = true): Omit<Point, "id"> => ({ file, words, problem, change, stops, keys: [keyOf(`code ${file}`, words || problem)] });
  const buyers = files.filter(({ kind }) => kind === "buyers");
  return [
    ...unread.map((name) => at(name, "", "Nobody can check this file.", `Put only .md, .txt and .html files into ${PLAN_FOLDER}/, without folders in it.`)),
    ...(["brief", "sources"] as const).flatMap((kind) => {
      const named = files.filter((file) => file.kind === kind).map(({ name }) => name);
      return named.length === 1 ? [] : [at(`${kind}.md`, "", named.length ? `${named.join(" and ")} both count as the ${kind}, and there has to be one.` : `There is no ${kind}.md.`, named.length ? "Put them into one, or give a text for buyers another name." : "Write it.")];
    }),
    ...buyers.filter(({ id }, i) => buyers.findIndex((file) => file.id === id) < i).map(({ name, id }) => at(name, "", `Another file is called ${id} too, so an action could not say which one it means.`, "Give it another name, or put both into one.")),
    ...(buyers.length ? [] : [at(PLAN_FOLDER, "", "There is no text for buyers.", "Write the two or three texts that the first buyers meet.")]),
    // Repairs pile up conditions. In four live runs they made a brief of 500 words 40 to 95% longer, and blind judges named that as a reason against it.
    ...files.filter(({ kind, text }) => kind === "brief" && wordsIn(text) > LONGEST_BRIEF).map(({ name, text }) =>
      at(name, "", `The brief has ${wordsIn(text)} words, and the owner reads it once, on a phone.`, "Cut it to 500 words. Take out first what matters only when something else goes wrong.")),
    ...leadsTo({ pkg, assets: buyers.map(({ id, text }) => ({ asset: { id }, text })) as unknown as Parameters<typeof leadsTo>[0]["assets"] }).filter(({ known }) => !known).flatMap(({ address, assets }) => assets.map((id) =>
      at(buyers.find((file) => file.id === id)!.name, address, `Nobody knows where this address leads. ${unopened[address] ?? "It stands on no saved page and in no file of the owner."}`, "Correct it, or write {fill:the signup link}."))),
    ...buyers.flatMap(({ name, id, text }) => {
      const channel = channelIn(id, channels.keys());
      return channel ? brokenChannelRules(channels.get(channel)!, publishable(text)).map((problem) => at(name, "", problem, `Follow the rules for ${channel}.`)) : [];
    }),
    ...files.flatMap(({ name, kind, text }) => slips(text, now).map(({ words, problem, change }) => at(name, words, problem, change, kind === "buyers"))),
  ];
}

const isReaders = ({ keys }: Pick<Point, "keys">): boolean => keys[0]!.startsWith("reader ");
const readerKey = ({ file, words, problem }: Remark): string => keyOf(`reader ${file}`, words || problem);
const says = ({ text }: PlanFile, words: string): boolean => contains(readable(new TextEncoder().encode(text)), words) || normalize(text).includes(words);
const wordsIn = (text: string): number => readable(new TextEncoder().encode(text)).split(/\s+/u).filter((word) => /[\p{L}\d]/u.test(word)).length;
const goalOf = (pkg: Package): string => pkg.decisions.find(({ decision }) => decision.startsWith("Start"))?.decision.replace(/^Start[^:]*:\s*/u, "") ?? "";

/** Why a line of a sample needs no source. */
export const SAMPLE = "The text says in its first lines that it is a sample with invented figures.";
/** A sample, such as a report for a buyer to look at, needs figures that look real. It may have them when its first lines say that they are invented. */
function isSample({ kind, sentences }: PlanFile): boolean {
  const opening = sentences.slice(0, 4);
  return kind === "buyers" && opening.some((words) => /\b(?:sample|example|demo)\b/iu.test(words)) && opening.some((words) =>
    /\b(?:figures?|numbers?|prices?|amounts?|data|everything)\b/iu.test(words) && /\b(?:invented|made[- ]up|fictional|fictitious)\b/iu.test(words) && !/\b(?:not?|none|nothing|never)\b|n['’]t\b/iu.test(words));
}

/** The whole state of such a package, worked out again from its files. A proposal of the model that no longer fits its source falls here. */
export function readPlan(host: Host, pkg: Package, now = host.now(), saved = savedIn(host, pkg)): Plan {
  const { files, unread } = filesOf(pkg);
  const sources = sourcesOf(host, pkg, now);
  const { proposals = {}, remarks = [], answers = {}, ids = [], unopened = {} } = saved ?? {};
  const read = files.filter(({ kind }) => kind !== "sources").flatMap(({ name, kind, sentences }) => [...new Set(sentences)].map((sentence, i, all) => ({
    file: name, kind, sentence, proposal: proposals[keyOf(name, sentence)],
    // The owner reads the whole brief, so a caveat may stand beside a figure there. A buyer may read one line.
    beside: kind === "brief" ? all.slice(Math.max(0, i - 1), i + 4).join(" ") : "",
  })));
  const planned = { decided: read.flatMap(({ sentence, proposal }) => (proposal?.is === "promise" || proposal?.is === "plan" ? figures(sentence) : [])), goal: figures(saved?.goal ?? goalOf(pkg)) };
  const facts = read.map(({ sentence, proposal, beside }) => (proposal?.is === "rest" ? null : judge(sentence, proposal, sources, planned, beside)));
  const proven = read.flatMap(({ sentence }, i) => (facts[i]?.state === "proven" ? figures(sentence) : []));
  const samples = files.filter(isSample).map(({ name }) => name);
  const judged = read.map(({ proposal, beside, ...one }, i) => {
    const verdict = facts[i] ?? judge(one.sentence, proposal, sources, { ...planned, proven });
    return { ...one, verdict: verdict.state === "unproven" && samples.includes(one.file) ? { ...verdict, state: "assumption" as const, why: SAMPLE } : verdict };
  });
  // Sentences that the same thing is wrong with are one point.
  const open = [...Map.groupBy(judged.filter(({ verdict }) => verdict.state === "unproven"), ({ file, verdict }) => `${file}\n${verdict.why}`).values()].map((group): Omit<Point, "id"> => ({
    file: group[0]!.file, words: group.map(({ sentence }) => sentence).join(" / "), problem: `Not proven. ${group[0]!.verdict.why}`, change: group[0]!.verdict.change || "Name the source in the file with the sources, or take it out.",
    stops: group[0]!.kind === "buyers", keys: group.map(({ file, sentence }) => keyOf(file, sentence)),
  }));
  // A remark is settled when the words that it was about are gone.
  const said = remarks.filter(({ file, words }) => files.some((one) => one.name === file && (!words || says(one, words))))
    .map((remark): Omit<Point, "id"> => ({ ...remark, stops: false, keys: [readerKey(remark)] }));
  const code = seenByCode(host, pkg, files, unread, unopened, now);
  const points = [...open.filter(({ stops }) => stops), ...code.filter(({ stops }) => stops), ...said, ...open.filter(({ stops }) => !stops), ...code.filter(({ stops }) => !stops)].map((point): Point => {
    const refused = point.keys.map((key) => answers[key]).find(Boolean);
    const at = ids.findIndex((key) => point.keys.includes(key));
    return { id: at < 0 ? "new" : `p${at + 1}`, ...point, ...(refused && { refused }) };
  });
  return { files, sources, saved, judged, points };
}

/** Saves every page that the package names, side by side. Returns the ones that could not be opened, with the reason. */
async function openPages(pkg: Package, { files, sources }: Pick<Plan, "files" | "sources">, deps: CaptureDeps): Promise<Record<string, string>> {
  const named = new Map(files.flatMap(({ text }) => addressesIn(publishable(text, "#blank"))).flatMap((address) => {
    const place = /^https?:/iu.test(address) ? placeOf(address) : null;
    return place ? [[`${place.page} ${place.rest}`, address] as const] : [];
  }));
  const wanted = [...named.values()].filter((address) => !sources.some(({ name }) => name === address || name === `${address}/`));
  const failed = await inParallel(wanted.slice(0, MOST_PAGES), PAGES_AT_ONCE, async (address): Promise<[string, string][]> => {
    try {
      const { host: site, pathname } = new URL(address);
      await capture(pkg.root, address, `${site}${pathname}`.toLowerCase().replace(/[^a-z\d]+/gu, "-").replace(/^-+/u, "").slice(0, 50).replace(/-+$/u, ""), deps);
      return [];
    } catch (error) {
      return [[address, (error as Error).message]];
    }
  });
  return Object.fromEntries(failed.flat());
}

const viewOf = (files: readonly PlanFile[]): View => Object.fromEntries(files.flatMap(({ name, sentences }) => sentences.map((sentence, i) => [`${name}/${i + 1}`, sentence])));

function readerPrompt(plan: Plan, goal: string, today: string, open: readonly (Point & { answer?: string })[], changes?: object[]): string {
  const show = (name: string, text: string): string => `### ${name}\n${text.replace(/<style\b[\s\S]*?<\/style\s*>/giu, "")}`;
  return `${["reader", ...(changes ? ["reader-change"] : []), ...(open.length ? ["reader-settle"] : [])].map(prompt).join("\n\n")}

Today is ${today}. ${fencedOff([
    `### What the founder asked for\n${goal}`, ...plan.sources.filter(({ by }) => by === "owner").map(({ name, raw }) => show(`A file of the founder: ${name}`, raw)),
    ...plan.files.map(({ name, text }) => show(`The package: ${name}`, text)),
    ...(changes ? [`### What changed\n${JSON.stringify(changes, null, 1)}`] : []),
    ...(open.length ? [`### Points from before\n${JSON.stringify(open.map(({ id, file, words, problem, answer }) => ({ id, file, words, problem, ...(answer && { answer }) })), null, 1)}`] : []),
  ].join("\n\n"))}`;
}
/** A remark whose words stand nowhere keeps its problem and loses the words, so that nobody looks for them. */
function readRemarks(answer: string, files: readonly PlanFile[], open: readonly Point[]): { still: string[]; remarks: Remark[] } {
  const given = jsonIn(answer) as Record<string, unknown>[] | { still?: unknown[]; new?: Record<string, unknown>[] };
  const word = (value: unknown): string => (typeof value === "string" ? normalize(value) : "");
  const found = (Array.isArray(given) ? given : given.new ?? []).map((one) => ({ file: word(one["file"]), words: word(one["quote"]), problem: word(one["problem"]), change: word(one["change"]) }));
  return {
    still: Array.isArray(given) ? open.map(({ id }) => id) : (given.still ?? []).map(String),
    remarks: found.filter(({ problem }) => problem).map((one) => {
      const file = files.find(({ name }) => name === one.file) ?? files.find(({ text }) => one.words && normalize(text).includes(one.words)) ?? files.find(({ kind }) => kind === "brief") ?? files[0]!;
      return { ...one, file: file.name, words: one.words && says(file, one.words) ? one.words : "" };
    }),
  };
}

function keep(host: Host, root: string, saved: Saved, decision: string, why: string): void {
  const sealed = host.sealer.seal(saved);
  saveJson(root, CHECK_FILE, sealed);
  announce(root, sealed.seal, { at: host.now().toISOString(), decision, why, evidence: CHECK_FILE });
}

export type CheckInput = { answers?: { point: string; why: string }[] | undefined; /** Reads everything once more, before the owner decides. */ whole?: boolean };

/** One round: opens the pages, has the readers look at what is new or open, and saves what they found under a seal. */
export async function checkPlan(host: Host, product: string, { answers = [], whole = false }: CheckInput, deps: CaptureDeps, ask: Ask): Promise<object> {
  const started = performance.now();
  const seconds = (): number => Math.round((performance.now() - started) / 100) / 10;
  const root = packageRoot(host, product);
  const before = readPlan(host, openPackage(host, product));
  const old = before.saved;
  const said = { ...old?.answers };
  for (const { point, why } of answers) {
    const named = before.points.find(({ id }) => id === point);
    // A repair can settle a point that is answered in the same call.
    if (!named && old && Number(/^p(\d+)$/u.exec(point)?.[1] ?? Infinity) <= old.ids.length) continue;
    if (!named) throw new Error(`There is no open point "${point}". Open are: ${before.points.map(({ id }) => id).join(", ") || "none"}.`);
    for (const key of named.keys) said[key] = why;
  }
  const unopened = await openPages(openPackage(host, product), before, deps);
  const plan = readPlan(host, openPackage(host, product));
  const { files, sources, judged } = plan;
  const view = viewOf(files);
  const changes = old ? changesBetween(old.view, view) : [];
  const isNew = !old || old.plan !== digestOf(files) || answers.length > 0 || plan.points.some(({ id }) => id === "new");
  // An unproven sentence is asked again when anything is new, because the author may have named its source since.
  // A line of a sample is asked about once, because it may promise something.
  const wanted = judged.filter(({ file, sentence, verdict }) => isNew && (verdict.state === "unproven" || (verdict.why === SAMPLE && !old?.proposals[keyOf(file, sentence)]))).map(({ file, sentence, verdict }) => {
    const [known, answer] = [old?.proposals[keyOf(file, sentence)], said[keyOf(file, sentence)]];
    return { file, sentence, ...(known && { before: `${verdict.why}${answer ? ` The author answers: ${answer}` : ""}` }) };
  });
  const round = (old?.round ?? 0) + (isNew ? 1 : 0);
  const fully = whole || !old;
  // The reader takes its own points back when a repair or an answer settles them. Nobody else can.
  const open = plan.points.filter(isReaders).map((point) => ({ ...point, answer: said[point.keys[0]!] ?? "" }));
  const looks = fully || (changes.length > 0 && round <= LAST_ROUND) || (open.length > 0 && (changes.length > 0 || answers.length > 0));
  const goal = old?.goal ?? goalOf(openPackage(host, product));
  const today = host.now().toISOString().slice(0, 10);

  // Two halves are read in half the time.
  const half = wanted.length > 120 ? Math.ceil(wanted.length / 2) : wanted.length;
  const parts = [wanted.slice(0, half), wanted.slice(half)].filter((part) => part.length);
  const proposals: Record<string, Proposal> = {};
  for (const { file, sentence } of judged) if (old?.proposals[keyOf(file, sentence)]) proposals[keyOf(file, sentence)] = old.proposals[keyOf(file, sentence)]!;
  let [remarks, settled] = [old?.remarks ?? [], 0];
  const lookUp = async (part: Wanted[]): Promise<void> => {
    if (!part.length) return;
    const found = await ask(proofPrompt({ files, sources, unopened, wanted: part, goal, today }), (answer) => readProposals(answer, sources), "medium");
    part.forEach(({ file, sentence }, i) => { if (found.has(i + 1)) proposals[keyOf(file, sentence)] = found.get(i + 1)!; });
  };
  await inParallel([
    ...parts.map((part) => () => lookUp(part)),
    ...(looks ? [async () => {
      const found = await ask(readerPrompt(plan, goal, today, open, fully ? undefined : changes), (answer) => readRemarks(answer, files, open), fully ? "high" : "medium");
      const kept = open.filter(({ id }) => found.still.includes(id)).map(({ keys }) => keys[0]);
      settled = open.length - kept.length;
      const isKept = (remark: Remark): boolean => kept.includes(readerKey(remark));
      remarks = [...remarks.filter(isKept), ...found.remarks.filter((one) => !isKept(one))];
    }] : []),
  ], readConfig(host).atOnce, (work) => work());

  const now = openPackage(host, product);
  if (digestOf(filesOf(now).files) !== digestOf(files)) throw new Error("The files changed while they were being checked, so nothing was saved. Call gtm_check again.");
  const saved: Saved = {
    at: host.now().toISOString(), round, plan: digestOf(files), goal, proposals, remarks, answers: said, ids: old?.ids ?? [], unopened,
    view: looks ? view : old!.view, whole: fully ? view : old!.whole,
    ...(old?.groups && { groups: old.groups }),
  };
  // Where the model saw nothing wrong and the program did, its proof was mostly careless. It gets one more look, with the reason. When no answer comes, the first one stands.
  const asked = new Set(wanted.map(({ file, sentence }) => keyOf(file, sentence)));
  await lookUp(readPlan(host, now, host.now(), saved).judged.filter(({ file, sentence, verdict }) => {
    const proposal = proposals[keyOf(file, sentence)];
    return verdict.state === "unproven" && asked.has(keyOf(file, sentence)) && !(proposal?.is === "fact" && proposal.lacks);
  }).map(({ file, sentence, verdict }) => ({ file, sentence, before: verdict.why }))).catch(() => undefined);
  if (isNew || looks) {
    saved.ids = [...saved.ids, ...readPlan(host, now, host.now(), saved).points.flatMap(({ id, keys }) => (id === "new" ? [keys[0]!] : []))];
    keep(host, root, saved, `Check ${round} of the plan`, `${wanted.length} sentences were looked up, and ${!looks ? "no reader was asked" : fully ? "a reader read everything" : "a reader read what changed"}${settled ? `, who took ${settled} of ${open.length} points back` : ""}`);
  }
  return { read: looks && fully ? "everything" : isNew ? "what changed" : "nothing new", seconds: seconds(), ...summaryOf(host, openPackage(host, product)) };
}

const plainly = (sentence: string): string => normalize(sentence).toLowerCase();
/** What buyers are promised, and what is true for them only because the owner decides it. The same sentence in three texts is one promise. */
const promisesIn = (judged: readonly Judged[]): Judged[] => [...new Map(judged.filter(({ kind, verdict }) => kind === "buyers" && (verdict.state === "promise" || (verdict.state === "proven" && verdict.decided)))
  .toReversed().map((one) => [plainly(one.sentence), one])).values()].toReversed();

/** What a promise must not hide behind another one: a refusal, money back, something without an end. */
const HEAVY = [/\b(?:no|not|nobody|nothing|never|none|without)\b|n['’]t\b/iu, /\b(?:free|refund\w*|back)\b/iu, /\b(?:always|any ?time|guarantee\w*|unlimited|forever|for life|lifetime)\b/iu];

/** The promises for the owner's brief. A model says which ones mean the same. One is shown whatever the model says when it holds a figure that no shown one has, or a heavy word that the first of its group lacks. */
export function shownPromises({ judged, saved }: Pick<Plan, "judged" | "saved">): { lead: Judged; others: number }[] {
  const all = new Map(promisesIn(judged).map((one) => [plainly(one.sentence), one]));
  const groups = (saved?.groups ?? []).map((group) => group.flatMap((key) => all.get(key) ?? []));
  const known = groups.flatMap(([lead]) => (lead ? figures(lead.sentence) : []));
  const shown = groups.flatMap(([lead, ...rest]) => {
    if (!lead) return [];
    const same = rest.filter(({ sentence }) => !unproven(figures(sentence), known).length && !HEAVY.some((words) => words.test(sentence) && !words.test(lead.sentence)));
    for (const { sentence } of [lead, ...same]) all.delete(plainly(sentence));
    return [{ lead, others: same.length }];
  });
  return [...shown, ...[...all.values()].map((lead) => ({ lead, others: 0 }))];
}

/** Has a model sort a long list of promises, so that the owner reads each one once. Without an answer the owner reads the whole list. */
export async function sortPromises(host: Host, product: string, ask: Ask): Promise<void> {
  const { judged, saved } = readPlan(host, openPackage(host, product));
  const promises = promisesIn(judged).map(({ sentence }) => sentence);
  const known = new Set(saved?.groups?.flat());
  if (!saved || promises.length <= MOST_PROMISES || promises.every((sentence) => known.has(plainly(sentence)))) return;
  const groups = await ask(`${prompt("promises")}\n\n${fencedOff(promises.map((sentence, i) => `${i + 1} | ${sentence}`).join("\n"))}`, (answer) =>
    (jsonIn(answer) as unknown[]).filter(Array.isArray).map((group) => group.flatMap((n) => (promises[Number(n) - 1] === undefined ? [] : [plainly(promises[Number(n) - 1]!)]))), "medium").catch(() => null);
  if (groups) keep(host, packageRoot(host, product), { ...saved, groups }, "Sort the promises to buyers", `${promises.length} sentences promise something`);
}

const isCurrent = ({ saved, files }: Plan): boolean => saved?.plan === digestOf(files);
const tally = (judged: readonly Judged[]): Record<Verdict["state"], number> =>
  Object.fromEntries((["proven", "unproven", "promise", "plan", "assumption", "rest"] as const).map((state) => [state, judged.filter(({ verdict }) => verdict.state === state).length])) as Record<Verdict["state"], number>;

/** What the author reads after a check: at most twelve points, the worst first. */
export function summaryOf(host: Host, pkg: Package): object {
  const plan = readPlan(host, pkg);
  const { files, judged, points, saved } = plan;
  if (!saved || !isCurrent(plan)) return { product: pkg.meta.product, files: files.map(({ name }) => name), next: "Nobody has checked these files as they are now. Call gtm_check." };
  const bare = (words: string): string => words.replace(/<[^>]*>/gu, "").replace(/[^\p{L}\d]/gu, "");
  // Both readers often find the same mistake. What the second says about a sentence waits until that sentence is proven.
  const isTwice = (one: Point): boolean => isReaders(one) && bare(one.words) !== "" && points.some((other) => !isReaders(other) && other.file === one.file && bare(other.words).includes(bare(one.words)));
  const open = points.filter((point) => (point.stops || !point.refused) && !isTwice(point));
  const last = saved.round >= LAST_ROUND;
  return {
    product: pkg.meta.product, round: saved.round, statements: tally(judged), notOpened: saved.unopened,
    points: open.slice(0, MOST_POINTS).map(({ id, file, words, problem, change, stops, refused }) => ({ id, file, words: words.slice(0, 400), problem, change, ...(stops && { stops }), ...(refused && { yourAnswer: refused }) })),
    ...(open.length > MOST_POINTS && { more: `${open.length - MOST_POINTS} more points show when these are settled.` }),
    next: !open.length ? "Nothing is open. Prepare the approval with gtm_propose."
      : last ? "This was the last round of remarks. Repair every point with \"stops\", because no answer lifts it, and call gtm_check once more. The owner reads all others as they stand. Then call gtm_propose."
      : "Change every point that is right, everywhere its words or its number stand. A repair replaces words or cuts them, and it adds no condition and no new message. Give the wrong ones back in one call of gtm_check with answers, each with the reason. A repaired point needs no answer, unless its words had to stay. A point with \"stops\" needs a change: a source that shows it, words that call it an assumption, or taking it out. The next check reads only what changed.",
  };
}

/** What is approved without the records of the older kind, which a plan has in its own words. */
export type PlanApproval = Omit<Approval, "settles" | "why" | "questions" | "assumptions" | "steps">;

/** Everything that speaks against an approval of this plan, except the owner's yes that is missing. The pages count as they were when it was prepared. */
export function planProblems(host: Host, pkg: Package, approval: PlanApproval, plan: Plan): Problem[] {
  const { files, points } = plan;
  const { channels, now } = context(host, pkg);
  const known = evidence(...files.map(({ text }) => text), `$${approval.spendCapUsd}`);
  const bad = (where: string, message: string): Problem => ({ rule: "plan", where, message });
  return [
    ...(isCurrent(plan) ? [] : [bad(CHECK_FILE, "These files changed after the last check, or the result of the check is not the one that the program saved. Call gtm_check.")]),
    ...(host.sealer.valid({ seal: "", ...pkg.meta }) ? [] : [bad("package.json", "The program did not write this file. Call gtm_start again.")]),
    ...(firstBrokenRow(pkg.decisions) === null ? [] : [bad("decisions.tsv", "The decision log was changed after it was written. Restore it from its last good copy.")]),
    ...unlistedFiles(pkg).map((file) => bad(file, "Nobody checked this file. Move it out of the package.")),
    ...points.filter(({ stops }) => stops).map(({ file, words, problem }) => bad(`${PLAN_FOLDER}/${file}`, `${words ? `"${words.slice(0, 200)}": ` : ""}${problem}`)),
    ...(pkg.metrics?.metrics.length ? [] : [bad("metrics.json", "No number decides whether this worked. Give at least one in numbers.")]),
    ...approvalFits({ pkg, channels }, approval as Approval, now).map(({ where, message }) => bad(where, message)),
    ...approval.actions.flatMap(({ id, what, asset, part, channel }) => {
      const made = unproven(strongFigures(what), known);
      const text = files.find((file) => file.kind === "buyers" && file.id === asset);
      const message = text && part ? partOf(text.text, part) : text?.text;
      const channelRules = channels.get(channel);
      // What the law asks for, such as a postal address, may stand once for all messages of a file. A limit holds for each message.
      const broken = (whole: string, words: string): string[] => (channelRules ? [[whole, true] as const, [words, false] as const].flatMap(([shown, required]) =>
        brokenChannelRules({ ...channelRules, rules: channelRules.rules.filter(({ kind }) => (kind === "required") === required) }, publishable(shown))) : []);
      return [
        ...(made.length ? [bad("approval", `Action "${id}" says ${made.join(" and ")}, which stands nowhere in the plan.`)] : []),
        ...(asset !== undefined && !text ? [bad("approval", `Action "${id}" names "${asset}". The texts are: ${files.filter(({ kind }) => kind === "buyers").map((file) => file.id).join(", ")}.`)] : []),
        ...(text && message === undefined ? [bad("approval", `Action "${id}" names the part "${part}", and ${text.name} has no single heading that starts so.`)] : []),
        ...(text && message !== undefined ? broken(text.text, message).map((problem) => bad(`${PLAN_FOLDER}/${text.name}`, `For ${channel}: ${problem}${part || !/^#{2,6} /mu.test(text.text) ? "" : " If only one message of this file goes there, give its heading as part."}`)) : []),
      ];
    }),
  ];
}

/** Whether a reader should go over all of it once more before the owner does, because much changed since. Each change was read when it was made. */
export const needsLastReading = ({ files, saved }: Plan): boolean =>
  saved !== null && changesBetween(saved.whole, viewOf(files)).length > MOST_CHANGED * Object.keys(saved.whole).length;

/** The texts that may go out, under the names that actions use. */
export const textsOf = (pkg: Package): { id: string; file: string; text: string }[] => (isPlan(pkg)
  ? filesOf(pkg).files.filter(({ kind }) => kind === "buyers").map(({ id, name, text }) => ({ id, file: name, text }))
  : pkg.assets.map(({ id, file }) => ({ id, file, text: new TextDecoder().decode(pkg.read(`assets/${file}`) ?? new Uint8Array()) })));
