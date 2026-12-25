import { evidence, smallCounts, strongFigures, unproven } from "../figures.ts";
import { LAYER_IDS, LAYERS, type LayerId } from "../layers.ts";
import { START } from "../ledger.ts";
import { packageDigest, withBasis } from "../store.ts";
import type { Action, Approval, Package, Problem, RecheckRecord } from "../types.ts";
import { parseAsset, publishable } from "../asset-text.ts";
import { forbiddenIn, sentenceMistakes } from "./assets.ts";
import { newest, reasonsOf, toTheOwner, type Facts, type Found, type Rule } from "./facts.ts";
import { isRealDay } from "./days.ts";
import { planFigures, statedBy, type Gate } from "./layers.ts";
import type { WeakPoint } from "./weak.ts";

const DAY_MS = 86_400_000;
export const RECHECK_DAYS = 7;
const LONGEST_APPROVAL_DAYS = 90;

/** Pages change. Each one behind the copy must have been fetched again shortly before a launch. An old page counts once, however many claims quote it. */
export const sourceRecheck: Rule = ({ pkg, assets, sources, sealer, now }) => {
  const rechecks = pkg.sources.filter((entry): entry is Extract<typeof entry, RecheckRecord> => entry.kind === "recheck" && sealer.valid(entry));
  const quoted = withBasis(pkg.claims, assets.flatMap((asset) => asset.claims))
    .flatMap((claim) => (claim.class === "measured" && sources.get(claim.source.file)?.origin === "captured" ? [{ id: claim.id, ...claim.source }] : []));
  return [...new Set(quoted.map(({ file }) => file))].flatMap((file): Found[] => {
    const last = newest(rechecks.filter((recheck) => recheck.file === file));
    if (!last || now.getTime() - Date.parse(last.at) > RECHECK_DAYS * DAY_MS) {
      return [{ where: `source:${file}`, message: `This page has to be fetched again within ${RECHECK_DAYS} days before a launch. The program does it when the launch approval is prepared.` }];
    }
    return quoted.filter((claim) => claim.file === file && !last.quotesFound.includes(claim.quote)).map(({ id, quote }) =>
      ({ where: `claim:${id}`, message: `The last recheck of ${file} did not find the quote "${quote}". Capture the page again and correct the claim and the copy.` }));
  });
};

const STOPS_ALL: ReadonlySet<string> = new Set(["record-seal", "ledger-chain", "unlisted-file"]);

/**
 * Which problems stop a test. A test is small, but it reaches real people. So it is stopped by anything that could
 * mislead them or break a channel's rules, and by nothing else:
 * - a problem of an asset, of its reviews, of a decision it states, or of a claim behind it or behind the reasons given to the owner;
 * - a problem of a layer that holds a `launch-and-test` answer: does the channel allow this, and may we show this proof;
 * - a forged record, an edited decision log or a file that no record names, because then the package cannot be trusted.
 * Bets and unfinished later layers do not stop it, because a test exists to inform them. The guess the test settles
 * is exempt from being supported (`Facts.settles`). It still needs its own test plan, which `approval-match` checks.
 */
export function stopsTest(facts: Facts, problems: readonly Problem[], gates: Readonly<Record<LayerId, Gate>>): Problem[] {
  const claims = withBasis(facts.pkg.claims, [...facts.assets.flatMap((asset) => asset.claims), ...reasonsOf(facts)]);
  const subjects = new Set([...facts.assets.map(({ asset }) => `asset:${asset.id}`), ...facts.owner.terms.map(({ id }) => `term:${id}`), ...claims.map((claim) => `claim:${claim.id}`)]);
  const layers = LAYER_IDS.filter((layer) => Object.values(LAYERS[layer].fields).some((field) => field.supportedFor === "launch-and-test"));
  const inLayers = new Set(layers.flatMap((layer) => gates[layer].problems));
  return problems.filter((problem) =>
    subjects.has(problem.where) || inLayers.has(problem) || STOPS_ALL.has(problem.rule));
}

const WHERE = "approval";

/** The shares, multiples and money in an action that nothing shows. A spend action may name any part of its cap, such as a daily budget. */
function madeUp(facts: Facts, approval: Approval, action: Action): string[] {
  const { pkg, assets } = facts;
  const cap = approval.spendCapUsd;
  const said = strongFigures(action.what).filter(({ readings }) =>
    !(action.type === "spend" && readings.some(({ unit, value }) => unit === "$" && value <= cap)));
  const text = publishable(assets.find(({ asset }) => asset.id === action.asset)?.text ?? "");
  const cited = reasonsOf(facts).flatMap((id) => pkg.claims.get(id) ?? []);
  return unproven(said, [...evidence(text), ...evidence(`$${cap}`), ...cited.flatMap((claim) => evidence(...statedBy(claim)))]);
}

/** What every approval has to fit, whichever way the package was made: this product, exactly this content, its time, its channels, days and money. */
export function approvalFits({ pkg, channels }: Pick<Facts, "pkg" | "channels">, approval: Pick<Approval, "product" | "packageDigest" | "expires" | "prepared" | "log" | "actions" | "spendCapUsd">, now: Date): Found[] {
  const found: Found[] = [];
  const bad = (message: string): void => void found.push({ where: WHERE, message });

  if (approval.product !== pkg.meta.product) bad(`The approval is for "${approval.product}", but this package is for "${pkg.meta.product}". Sign an approval for this product.`);
  if (approval.packageDigest !== packageDigest(pkg.root)) bad("The package changed after this approval was written. Read the new brief and sign again.");

  const left = Date.parse(approval.expires) - now.getTime();
  if (Number.isNaN(left)) bad(`The expiry ${approval.expires} is not a real time. Correct it and sign again.`);
  else if (left <= 0) bad(`The approval expired at ${approval.expires}. Prepare a new one with gtm_propose.`);
  else if (left > LONGEST_APPROVAL_DAYS * DAY_MS) bad(`The approval lasts longer than ${LONGEST_APPROVAL_DAYS} days. Choose an earlier expiry and sign again.`);

  if (!(Date.parse(approval.prepared) <= now.getTime())) bad(`The approval says that it was prepared at ${approval.prepared}, which is not a time in the past. Prepare it again.`);
  if (approval.log !== START && !pkg.decisions.some(({ chain }) => chain === approval.log)) bad("The decision log lost rows that it had when this approval was prepared. Restore the log from its last good copy.");

  const lastDay = approval.expires.slice(0, 10);
  for (const channel of new Set(approval.actions.map((action) => action.channel))) {
    const rules = channels.get(channel);
    if (rules && rules.expires < lastDay) bad(`The rules for the channel "${channel}" are only good until ${rules.expires}. End the approval by then, or look the rules up again at ${rules.source}.`);
  }

  const firstDay = approval.prepared.slice(0, 10);
  for (const { id, on } of approval.actions) if (on !== undefined && (on < firstDay || on > lastDay)) bad(`The action "${id}" is on ${on}. Give a day between the day of preparing and the end of the approval.`);
  const spends = approval.actions.some((action) => action.type === "spend");
  if (spends && approval.spendCapUsd <= 0) bad("The plan has a spend action, but the spend cap is zero. Set a cap or remove the action.");
  if (!spends && approval.spendCapUsd > 0) bad(`The spend cap is $${approval.spendCapUsd}, but no action spends money. Add the spend action or set the cap to zero.`);

  for (const action of approval.actions) {
    const rules = channels.get(action.channel);
    for (const mistake of rules ? forbiddenIn(rules, `${action.what}\n${action.undo}`) : []) bad(`The words of action "${action.id}" break a rule. ${mistake}`);
    if (action.asset === undefined && action.type !== "spend") bad(`Action "${action.id}" does not name an asset, so nobody checked what it would ${action.type === "publish" ? "publish" : "send"}. Name the asset.`);
  }
  return found;
}

/** Whether the approval fits the package. `facts` are as they were when it was prepared, and `now` is the present. */
export function approvalMatch(facts: Facts, approval: Approval, now: Date): Found[] {
  const { pkg } = facts;
  const found = approvalFits(facts, approval, now);
  const bad = (message: string): void => void found.push({ where: WHERE, message });
  const { actions, questions, assumptions = [] } = approval;
  for (const channel of new Set(actions.map((action) => action.channel))) {
    if (!facts.channels.has(channel)) bad(`There are no rules on file for the channel "${channel}". Use a channel that has rules, or look them up and add them first.`);
  }
  const [firstDay, lastDay] = [approval.prepared.slice(0, 10), approval.expires.slice(0, 10)];
  for (const claim of withBasis(pkg.claims, [...facts.assets.flatMap((asset) => asset.claims), ...reasonsOf(facts)])) {
    if (claim.expires < lastDay) bad(`The copy or the reasons rest on "${claim.id}", which is only good until ${claim.expires}. End the approval by then, or check the claim again and give it a later date.`);
  }

  for (const day of [...approval.steps, ...actions, ...assumptions].flatMap(({ on }) => on ?? []).concat(questions.map(({ by }) => by))) if (!isRealDay(day)) bad(`The plan names ${day}, which is not a real day. Correct it.`);
  for (const { on } of approval.steps) if (on < firstDay) bad(`The plan has a step on ${on}, which was over when the approval was prepared. Give it a day to come, or take it out.`);

  for (const { id, on } of assumptions) if (on < firstDay) bad(`The assumption "${id}" is to be checked on ${on}, which was over when the approval was prepared. Give a day to come.`);

  for (const { by, ask, changes = [] } of questions) {
    if (by < firstDay || by > lastDay) bad(`The question "${ask}" is to be answered by ${by}. Give a day between the day of preparing and the end of the approval.`);
    // The owner answers only what decides about something that goes out. Everything else would be homework.
    if (!changes.length) bad(`The question "${ask}" changes no action. Take it out, and write what you assume in its place as an assumption, with the day on which it is checked.`);
    for (const id of changes) {
      const action = actions.find((one) => one.id === id);
      if (!action) bad(`The question "${ask}" changes "${id}", which is no action of this approval. Name an action, or make it an assumption.`);
      else if (action.on === undefined) bad(`The action "${id}" has no day, so nobody knows whether the question "${ask}" is answered in time. Give the day in "on".`);
      else if (by > action.on) bad(`The question "${ask}" is to be answered by ${by}, but "${id}" is on ${action.on}. Ask for the answer before that, or make it an assumption.`);
    }
  }

  for (const action of approval.actions) {
    const asset = pkg.assets.find(({ id }) => id === action.asset);
    const unshown = madeUp(facts, approval, action);
    if (unshown.length) bad(`Action "${action.id}" says ${unshown.join(" and ")}, but its text, the claims in your reasons and the spend cap do not. Take it out, or cite the claim that has it in the reasons.`);
    if (action.asset === undefined) continue;
    if (!asset) bad(`Action "${action.id}" uses the asset "${action.asset}", which does not exist. Name an asset of this package.`);
    else if (asset.channel !== action.channel) bad(`Action "${action.id}" is for the channel "${action.channel}", but its asset was made and checked for "${asset.channel}". Use the same channel.`);
  }

  const plan = [...planFigures(pkg), ...evidence(`$${approval.spendCapUsd}`)];
  for (const { part, text, chooses } of toTheOwner(approval, pkg.metrics)) {
    if (!/[\p{L}\p{N}]/u.test(publishable(text))) bad(`The ${part} in the brief says nothing. Write what the owner should read.`);
    if (parseAsset(text).blanks.length) bad(`The ${part} in the brief has a blank. Only a text for buyers may have one. Say what is missing, or ask for it in a question.`);
    const known = [...plan, ...(chooses === "any" ? evidence(publishable(text)) : chooses === "counts" ? smallCounts(publishable(text)) : [])];
    for (const mistake of parseAsset(text).sentences.flatMap((sentence) => sentenceMistakes(facts, sentence, { is: "owner", plan: known }))) bad(`The ${part} in the brief ${mistake}`);
  }

  if (approval.kind === "test") found.push(...settlesOneGuess(pkg, facts.now, approval.settles));
  return found;
}

function settlesOneGuess({ claims }: Package, now: Date, settles: string | undefined): Found[] {
  const at = (message: string): Found[] => [{ where: WHERE, message }];
  if (settles === undefined) return at("A test approval must name the one guess it settles.");
  const claim = claims.get(settles);
  if (claim?.class !== "hypothesized") return at(`The test is meant to settle "${settles}", which is not a guess in this package. Name a guess.`);
  if (!claim.test) return at(`The guess "${settles}" has no test plan. Add how to test it, what result would kill it, and the day to decide.`);
  if (claim.test.result?.outcome === "killed") return at(`The guess "${settles}" already failed its test. Do not pay to test it again.`);
  if (claim.test.decideBy < now.toISOString().slice(0, 10)) return at(`The guess "${settles}" was to be decided by ${claim.test.decideBy}. Set a new decision day before you test it.`);
  return [];
}

/** What the signer should know about the actions themselves. The other weak points come from the package. */
export function weakActions({ pkg }: Facts, approval: Approval): WeakPoint[] {
  const budget = pkg.bets?.budgetUsd ?? 0;
  return [
    ...approval.actions.filter((action) => action.asset === undefined).map((action) =>
      ({ id: `no-text:${action.id}`, message: `The action "${action.what}" on ${action.channel} names no text, so nobody checked one. If anyone outside will read or hear something, ask for the exact words first.` })),
    ...(approval.spendCapUsd > budget
      ? [{ id: "cap-over-budget", message: `The spend cap of $${approval.spendCapUsd} is more than the budget of $${budget} that the options were compared with.` }] : []),
  ];
}
