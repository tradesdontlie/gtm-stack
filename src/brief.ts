import { parseAsset, publishable } from "./asset-text.ts";
import { sha256 } from "./canonical.ts";
import { LAYER_IDS, LAYERS, type LayerId } from "./layers.ts";
import { toTheOwner } from "./rules/facts.ts";
import { REVIEW } from "./rules/reviews.ts";
import type { Ranking } from "./score.ts";
import { RECORD_FILE, withBasis } from "./store.ts";
import { NO_DENOMINATOR, UNKNOWN, type Approval, type Claim, type HypothesizedClaim, type Metric, type Package, type Step } from "./types.ts";
import type { Report } from "./validate.ts";

export type BriefInput = {
  pkg: Package;
  /** What the signature will cover, without the digest of this brief. */
  approval: Omit<Approval, "brief">;
  report: Report;
  ranking: Ranking | null;
};

/** Characters that a terminal obeys or that nobody can see are written out, so that they cannot hide or change a line. */
export const visible = (text: string): string =>
  text.replaceAll("\r\n", "\n").replace(/[[\p{Cc}\p{Cf}]--[\n\t\u{200d}]]/gv, (sign) => `[U+${sign.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}]`);
/** One line. Text from a source cannot start a heading, a list or a new line in the brief. */
export const line = (text: string): string => visible(text).replace(/\s+/gu, " ").trim();
export const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", trailingZeroDisplay: "stripIfInteger" }).format;
/** A level of a metric in its own unit. */
const level = ({ unit }: Metric, value: number | typeof UNKNOWN): string =>
  (value === UNKNOWN ? value : unit === "share" ? `${Number((value * 100).toFixed(2))}%` : unit === "money" ? usd(value) : String(value));
const score = (value: number): string => value.toFixed(2);

const CLASS_WORD: Readonly<Record<Claim["class"], string>> = { measured: "measured", inferred: "inferred", hypothesized: "guess" };

/** Where the words behind a claim stand: the address of the page, or whose file it is. */
function origin({ sources }: Package, file: string): string {
  const record = sources.findLast((entry) => entry.kind === "source" && entry.file === file);
  if (record?.kind !== "source") return `\`${file}\``;
  return record.origin === "captured" ? line(record.finalUrl) : `a file you supplied, \`${file}\``;
}

function describe(pkg: Package, claim: Claim): string {
  const basis = claim.class === "measured" ? `, from ${origin(pkg, claim.source.file)}`
    : claim.class === "inferred" ? `, from ${claim.basis.map((id) => `\`${id}\``).join(", ")}` : "";
  return `- \`${claim.id}\` (${CLASS_WORD[claim.class]}, ${claim.date}${basis}): ${line(claim.text)}`;
}

/** A fence that the text inside cannot close. */
function fenced(text: string): string[] {
  const longest = Math.max(2, ...[...text.matchAll(/`+/gu)].map((run) => run[0].length));
  const fence = "`".repeat(longest + 1);
  return [`${fence}text`, visible(text).trimEnd(), fence];
}

const table = (head: string[], rows: string[][]): string[] =>
  [head, head.map(() => "---"), ...rows].map((cells) => `| ${cells.map((cell) => line(cell).replaceAll("|", "\\|")).join(" | ")} |`);

const list = (items: string[], none: string): string[] => (items.length ? items : [none]);

function decision({ pkg, approval }: BriefInput): string[] {
  const count = approval.actions.length;
  const until = approval.expires.slice(0, 16).replace("T", " ");
  const about = approval.kind === "launch" ? "Launch" : "Run one test for";
  const lastDay = approval.steps.reduce((last, { on }) => (on > last ? on : last), "");
  return [
    `**${about} ${line(pkg.meta.title)}:** ${count} ${count === 1 ? "action" : "actions"}, at most ${usd(approval.spendCapUsd)}, all of it before ${until} UTC. ${lastDay > approval.expires.slice(0, 10) ? `The plan has steps until ${lastDay}. Whatever is to go out later, or besides these actions,` : "Anything else that is to go out"} needs a new approval.`,
    ...(approval.settles ? ["", `The test may settle one guess only: ${line(pkg.claims.get(approval.settles)?.text ?? approval.settles)}`] : []),
    "", "Nothing goes out before you sign, and signing sends nothing by itself. A person carries out the actions.",
  ];
}

const BUYERS: readonly (readonly [label: string, layer: LayerId, key: string])[] = [
  ["Who buys", "icp", "buyer"], ["Where people are who do not know this yet", "channels", "newBuyers"], ["Channels, in order", "channels", "order"],
];
const buyerAnswers = (pkg: Package) => BUYERS.map(([label, layer, key]) => ({ label, answer: pkg.layers[layer]?.fields[key] ?? UNKNOWN }));
const newBuyers = ({ pkg }: BriefInput): string[] =>
  buyerAnswers(pkg).flatMap(({ label, answer }) => [`**${label}:** ${answer === UNKNOWN ? "Nobody has looked." : line(publishable(answer.value))}`, ""]);

/** The places of these actions in the section "What goes out". */
const placesOf = ({ actions }: BriefInput["approval"], ids: readonly string[]): string => actions.flatMap(({ id }, i) => (ids.includes(id) ? [i + 1] : [])).join(" and ");

const questions = ({ approval }: BriefInput): string[] => (approval.questions.length ? [
  "Only you can find these out, and each answer changes something that goes out.", "",
  ...approval.questions.flatMap(({ ask, by, tried, why: because, otherwise, changes = [] }, i) => [
    `${i + 1}. **${line(publishable(ask))}** Find out by ${by}. It changes number ${placesOf(approval, changes)} under What goes out.`, `   What we tried: ${line(publishable(tried))}`, `   Why it matters: ${line(publishable(because))}`, `   If the answer is no or does not come: ${line(publishable(otherwise))}`,
  ]),
] : ["Nothing. No answer of yours is missing."]);

const assumptions = ({ approval: { assumptions: made = [] } }: BriefInput): string[] => (made.length ? [
  "Nobody has confirmed this. The plan goes on without an answer from you, and each point is checked on its day.", "",
  ...made.map(({ assume, because, on, how, otherwise }) =>
    `- **${line(publishable(assume))}** Because: ${line(publishable(because))} Checked on ${on}: ${line(publishable(how))} If it is wrong: ${line(publishable(otherwise))}`),
] : ["Nothing besides the weak points below."]);

function upToYou({ report: { owner: { terms, blanks } } }: BriefInput): string[] {
  if (!terms.length && !blanks.length) return ["Nothing. The texts say only what the evidence shows."];
  return [
    ...(terms.length ? ["By signing you decide this. Make it true before anything goes out:", "", ...terms.map(({ id, text }) => `- \`${id}\`: ${line(text)}`), ""] : []),
    ...(blanks.length ? ["Fill this in before anything goes out. It stands in the texts in square brackets:", "",
      ...blanks.map(({ needs, assets }) => `- ${line(needs)} (${assets.map((id) => `\`${id}\``).join(", ")})`)] : []),
  ];
}

const reasons = ({ report: { owner: { terms } } }: BriefInput): string[] =>
  list(terms.map(({ id, why: because }) => `- \`${id}\`: ${line(publishable(because))}`), "You decide nothing by signing except that the texts go out.");

const sentBack = ({ reviews }: Report, target: string): string => {
  const times = reviews.filter((review) => review.target === target).reduce((sum, { refusals }) => sum + refusals, 0);
  return times === 0 ? "never" : times === 1 ? "once" : `${times} times`;
};

function why({ approval: { why: { reason, objection, rejected } } }: BriefInput): string[] {
  return [`**For:** ${line(publishable(reason))}`, "", `**Against:** ${line(publishable(objection))}`, "", `**Rejected:** ${line(publishable(rejected))}`];
}

const WEEK_MS = 7 * 86_400_000;
const inHours = (hours: number): string => `${Number(hours.toFixed(1))} ${hours === 1 ? "hour" : "hours"}`;

function steps({ approval }: BriefInput): string[] {
  const inOrder = approval.steps.toSorted((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0));
  const sum = (some: readonly Step[]): number => some.reduce((total, { hours }) => total + hours, 0);
  const weeks = inOrder.map(({ on }) => ({ on, hours: sum(inOrder.filter((step) => step.on >= on && Date.parse(step.on) < Date.parse(on) + WEEK_MS)) }));
  const busiest = weeks.reduce((most, week) => (week.hours > most.hours ? week : most));
  return [
    ...inOrder.map(({ on, what, hours, stopIf }) =>
      `- **${on}, ${inHours(hours)}:** ${line(publishable(what))}${stopIf === undefined ? "" : ` **Stop if:** ${line(publishable(stopIf))}`}`), "",
    `That is about ${inHours(sum(inOrder))} of work in all, and at most ${inHours(busiest.hours)} in seven days, starting on ${busiest.on}. The hours are the agent's estimate.`,
  ];
}

const textOf = ({ pkg }: BriefInput, id: string | undefined): string | null => {
  const asset = pkg.assets.find((one) => one.id === id);
  const bytes = asset && pkg.read(`assets/${asset.file}`);
  return bytes ? new TextDecoder().decode(bytes) : null;
};
const remarks = (report: Report, id: string): string[] =>
  report.reviews.filter((review) => review.target === `asset:${id}`).flatMap(({ lens, minor }) => minor.map((note) => `- ${REVIEW[lens]}: ${line(note)}`));

/** What the reviewers did with a text before it passed. The words of it stand in the record. */
function standsWith(report: Report, asset: string, count: number): string {
  const times = sentBack(report, `asset:${asset}`);
  const blockers = report.weak.filter(({ id }) => id.startsWith(`earlier:asset:${asset}/`)).length;
  return [
    times === "never" ? "No reviewer sent it back." : `Reviewers sent it back ${times} before it passed.`,
    ...(blockers ? [`They found ${blockers === 1 ? "a blocker" : `${blockers} blockers`} in an earlier version, and not in this one.`] : []),
    ...(count ? [`They left ${count === 1 ? "one remark" : `${count} remarks`} that did not stop it.`] : []), ...(count || times !== "never" ? ["The record has the details."] : []),
  ].join(" ");
}

function whatGoesOut(input: BriefInput): string[] {
  return input.approval.actions.flatMap((action, i) => {
    const text = textOf(input, action.asset);
    const count = action.asset === undefined ? 0 : remarks(input.report, action.asset).length;
    return [
      `${i + 1}. **${action.type}** on \`${action.channel}\`${action.on === undefined ? "" : `, ${action.on}`}: ${line(action.what)}`, `   To undo it: ${line(action.undo)}`, "",
      ...(text === null ? [] : [`Exact text of \`${action.asset}\`:`, "", ...fenced(publishable(text)), ""]),
      ...(action.asset === undefined ? [] : [standsWith(input.report, action.asset, count), ""]),
    ];
  }).concat(whereLinksLead(input));
}

function whereLinksLead({ report: { links } }: BriefInput): string[] {
  return links.length ? ["Where the links in these texts lead:", "", ...links.map(({ address, assets, known }) => `- ${line(address)} (${assets.map((id) => `\`${id}\``).join(", ")}): ${
    known?.by === "opened" ? "opened and saved." : known?.by === "supplied" ? `stands in your file \`${known.file}\`.` : known ? `**nobody opened it.** It was only seen on ${line(known.on)}.` : "**unknown.**"}`)] : [];
}

/** What each text rests on, and what its reviewers said. */
function behindTheTexts(input: BriefInput): string[] {
  const { pkg, approval, report } = input;
  const ids = [...new Set(approval.actions.flatMap(({ asset }) => asset ?? []))];
  return list(ids.flatMap((id) => {
    const { claims, terms } = parseAsset(textOf(input, id) ?? "");
    const target = `asset:${id}`;
    const notes = remarks(report, id);
    const others = pkg.assets.find((asset) => asset.id === id)?.others ?? [];
    return [
      `**\`${id}\`** ${claims.length ? `rests on ${claims.map((claim) => `\`${claim}\``).join(", ")}.` : "states nothing that needs evidence."}`,
      ...(terms.length ? [`It states your decisions ${terms.map((term) => `\`${term}\``).join(", ")}.`] : []),
      `Sent back by a reviewer: ${sentBack(report, target)}.${report.weak.some((point) => point.id.startsWith(`earlier:${target}/`)) ? ' What stopped an earlier version stands under "Smaller weak points you accept".' : ""}`, "",
      ...(notes.length ? ["What the reviewers would still say about it. None of it stops the text:", "", ...notes, ""] : []),
      ...(others.length ? ["Texts that were not taken:", "", ...others.map(({ opens, why }) => `- "${line(opens)}" ${line(why)}`), ""] : []),
    ];
  }), "No action names a text.");
}

function options({ pkg, ranking }: BriefInput): string[] {
  if (!ranking || !pkg.bets) return ["No options were scored."];
  const rows = ranking.ranked.map((bet) => [
    bet.name, `${score(bet.score.low)} / **${score(bet.score.middle)}** / ${score(bet.score.high)}`,
    `${usd(Math.round(bet.costUsd.low))} to ${usd(Math.round(bet.costUsd.high))}`, usd(Math.round(bet.expectedGrossProfitUsd)), bet.why,
  ]);
  return [
    `The options share a budget of ${usd(pkg.bets.budgetUsd)}. It counts people's hours at a stated rate as well as cash, and so do the costs. Both can be higher than the spend cap.`,
    "\"Funded\" means that an option fits this budget. It approves nothing.", "",
    ...(rows.length ? table(["Option", "Score, low / middle / high", "Cost, with waiting and risk", "Expected gross profit", "Budget"], rows) : ["No option has all its numbers yet."]), "",
    "A score is gross profit times probability times reuse, divided by compute, media, delay and risk. The model treats the inputs as independent, so real ranges can be wider.",
    ...(ranking.closeCall ? ["", line(ranking.closeCall.message)] : []),
    ...ranking.notes.flatMap((note) => ["", line(note)]),
    ...ranking.vetoed.map((bet) => `- Ruled out: ${line(bet.name)}, because of ${bet.vetoes.map(line).join(" and ")}.`),
  ];
}

/** What stands only in the record. A page without these numbers would look the same for a careful package and a careless one. */
function leftOut({ pkg, report }: BriefInput): string {
  const answers = LAYER_IDS.flatMap((id) => Object.values(pkg.layers[id]?.fields ?? {})).filter((field) => field === UNKNOWN).length;
  const smaller = report.weak.filter(({ id }) => ASIDE.has(id.split(":")[0]!)).length;
  const guesses = [...pkg.claims.values()].filter((claim) => claim.class === "hypothesized").length;
  return ([[answers, "unknown answer", "unknown answers"], [guesses, "guess", "guesses"], [smaller, "smaller weak point", "smaller weak points"]] as const)
    .map(([count, one, more]) => `${count} ${count === 1 ? one : more}`).join(", ");
}

function unknowns({ pkg, ranking }: BriefInput): string[] {
  const fields = LAYER_IDS.flatMap((id) => Object.entries(LAYERS[id].fields)
    .filter(([key]) => pkg.layers[id]?.fields[key] === UNKNOWN)
    .map(([, spec]) => `- ${LAYERS[id].title}: ${spec.asks}`));
  const bets = (ranking?.findOutFirst ?? []).map((bet) => `- ${line(bet.name)} is not scored. Missing: ${bet.missing.join(", ")}.`);
  const guesses = [...pkg.claims.values()].flatMap((claim) => (claim.class === "hypothesized" ? [`${describe(pkg, claim)} ${plan(claim)}`] : []));
  return [
    "Unknown:", "", ...list([...fields, ...bets], "Nothing is marked unknown."), "",
    "Guesses:", "", ...list(guesses, "No guesses."),
  ];
}

/** Kinds of weak points that the brief shows elsewhere, or that seldom change a decision. Any other kind stands in front. */
const ASIDE: ReadonlySet<string> = new Set(["zero-cost", "reuse", "refused", "earlier", "inferred", "supplied"]);
const objections = ({ report }: BriefInput): string[] =>
  list(report.weak.flatMap(({ id, message, proof }) => (proof === undefined ? [] : [`- \`${id}\`: ${line(message)} The proof the reviewer gave: "${line(proof)}"`])), "None is left open.");
/** Anybody can write a file and say that it is the owner's, and then it proves claims. Only the owner can tell. */
function yourFiles({ weak }: Report): string[] {
  const files = weak.flatMap(({ id }) => /^supplied:(.*)@[^@]*$/u.exec(id)?.[1] ?? []);
  return files.length ? [`- Claims rest on ${files.length === 1 ? "this file" : "these files"} that you are said to have handed over: ${files.map((file) => `\`${line(file)}\``).join(", ")}. If you did not, do not sign.`] : [];
}
const weakPoints = (aside: boolean) => ({ report }: BriefInput): string[] => list([
  ...(aside ? [] : yourFiles(report)),
  ...report.weak.filter(({ id }) => !id.startsWith("guess:") && ASIDE.has(id.split(":")[0]!) === aside)
    .map(({ id, message }) => (aside ? `- \`${id}\`: ${line(message)}` : `- ${line(message)}`)),
], "None.");

/** Each claim once, whether a text, a reason, a step or the answer to a reviewer rests on it. */
function evidence({ pkg, approval, report }: BriefInput): string[] {
  const texts = approval.actions.flatMap(({ asset: id }) => {
    const bytes = pkg.read(`assets/${pkg.assets.find((asset) => asset.id === id)?.file}`);
    return bytes ? [new TextDecoder().decode(bytes)] : [];
  });
  const said = [...toTheOwner(approval, pkg.metrics).map(({ text }) => text), ...report.owner.terms.map((term) => term.why), ...texts];
  const buyers = buyerAnswers(pkg).flatMap(({ answer }) => (answer === UNKNOWN ? [] : answer.claims));
  return list(withBasis(pkg.claims, [...said.flatMap((text) => parseAsset(text).claims), ...buyers, ...pkg.answers.map((answer) => answer.evidence)]).map((claim) => describe(pkg, claim)), "None was cited.");
}

const origins = ({ pkg, approval }: BriefInput): string[] => [
  pkg.meta.niche.id === "none" ? "No niche module was used, so no rules of a special trade were applied."
    : `The rules of the niche module \`${pkg.meta.niche.id}\` were applied, version ${line(pkg.meta.niche.version)}.`,
  `Prepared on ${approval.prepared.slice(0, 16).replace("T", " ")} UTC.${approval.kind === "launch" ? " The pages behind the text were checked again shortly before." : ""}`,
];

const gates = ({ report }: BriefInput): string[] =>
  table(["Layer", "Gate", "Sent back by a reviewer"], LAYER_IDS.map((id) => [LAYERS[id].title, report.gates[id].result, sentBack(report, `layer:${id}`)]));

const withoutStop = (text: string): string => line(text).replace(/\.$/u, "");
const plan = ({ test }: HypothesizedClaim): string => (!test ? "No test."
  : `Test: ${withoutStop(test.method)}. Wrong if: ${withoutStop(test.kill)}. ${test.result
    ? `It ${test.result.outcome === "killed" ? "failed" : "held up"} on ${test.result.on}, as \`${test.result.evidence}\` shows.` : `Decide by ${test.decideBy}.`}`);

function judging({ pkg, approval }: BriefInput): string[] {
  const guess = pkg.claims.get(approval.settles ?? "");
  const metrics = (pkg.metrics?.metrics ?? []).map((m) => [m.name, level(m, m.baseline), level(m, m.target), level(m, m.kill), m.decideOn, publishable(m.why)]);
  return [
    ...(guess?.class === "hypothesized" ? [plan(guess), ""] : []),
    ...(metrics.length ? table(["Metric", "Now", "Target", "Stop at", "Decide on", "Why these levels"], metrics) : ["No metric was set."]),
  ];
}

const counting = ({ pkg }: BriefInput): string[] => list((pkg.metrics?.metrics ?? []).map((m) =>
  `- **${line(m.name)}:** ${withoutStop(m.numerator)}${m.denominator === NO_DENOMINATOR ? "" : `, divided by: ${withoutStop(m.denominator)}`}. Counted over ${m.windowDays} days. Read from: ${withoutStop(m.readFrom)}.`), "No metric was set.");

/** Printed after the brief and not part of it: the paths differ from one copy of the suite to another. */
export const howToApprove = (name: string, commands: { record: string; sign: string; verify: string }): string => [
  "## How to approve", "",
  "To look something up, print the record:", "", ...fenced(commands.record), "",
  `This approval is ${name}. The command signs exactly what you read above. If the file is exchanged meanwhile, the command finds no file, or its signature is refused. Then read the new brief.`, "",
  "1. If you agree, sign it. You type your passphrase. No agent may do this for you:", "", ...fenced(commands.sign), "",
  "2. Check the signature, and compare the key fingerprint with the one you wrote down:", "", ...fenced(commands.verify), "",
  "If you do not agree, sign nothing and say what should change.", "",
].join("\n");

type Section = readonly [heading: string, body: (input: BriefInput) => string[]];
/** What a person has to read to decide. */
const TO_DECIDE: readonly Section[] = [
  ["Decision", decision], ["New buyers", newBuyers], ["Find out first", questions], ["Why", why], ["What only you can settle", upToYou], ["The plan by day", steps], ["How we will judge it", judging],
  ["What we assume", assumptions], ["Weak points you accept", weakPoints(false)], ["What goes out", whatGoesOut],
];
/** What they look up. */
const RECORD: readonly Section[] = [
  ["What we do not know", unknowns], ["Why these decisions", reasons], ["How the numbers are counted", counting], ["How the options compare", options],
  ["Behind the texts", behindTheTexts], ["Evidence", evidence], ["Objections that you settle, with their proof", objections], ["Smaller weak points you accept", weakPoints(true)], ["Strategy layers", gates], ["How this was made", origins],
];

/** The page a person reads before signing, and the record behind it. Both are made only from the package, so nobody can polish them by hand. */
export function renderBrief(input: BriefInput): { brief: string; record: string } {
  const page = (title: string, sections: readonly Section[], end: string[] = []): string =>
    [`# ${title}`, ...sections.map(([heading, body]) => `## ${heading}\n\n${body(input).join("\n").trimEnd()}`), ...end].join("\n\n").concat("\n");
  const title = `${line(input.pkg.meta.title)}: ${input.approval.kind} brief`;
  const record = page(`${title}, the record behind it`, RECORD);
  return {
    record,
    brief: page(title, TO_DECIDE, [`---\n\nThe decision ends here. \`${RECORD_FILE}\` has what this page leaves out: ${leftOut(input)}, all evidence and all reviews. Your signature covers that file too. Its SHA-256 is \`${sha256(record)}\`.`]),
  };
}
