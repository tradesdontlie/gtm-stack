import { LAYER_IDS, type LayerId } from "./layers.ts";
import { firstBrokenRow, LEDGER_FILE, removed } from "./ledger.ts";
import { approvalMatch, sourceRecheck, stopsTest, weakActions } from "./rules/approval.ts";
import { assetClaims, assetCurrent, channelRules, metricsFirst, ownerTerms } from "./rules/assets.ts";
import {
  assumptionFailed, assumptionOverdue, claimExpired, claimSource, claimStrength, quoteInSource, recordSeal, sourceOrigin, untestedAssumption,
} from "./rules/claims.ts";
import { claimsInUse, gatherFacts, type Context, type Found, type OwnerPart, type Rule } from "./rules/facts.ts";
import { assetLinks, leadsTo, type LeadsTo } from "./rules/links.ts";
import { gates, launchReady, layerClaims, type Gate } from "./rules/layers.ts";
import { metricComplete, scoreRanges } from "./rules/metrics.ts";
import { independentReview, neededReviews } from "./rules/reviews.ts";
import { weakPoints, type WeakPoint } from "./rules/weak.ts";
import { REVIEWS_FILE, unlistedFiles } from "./store.ts";
import type { Approval, Lens, Package, Problem } from "./types.ts";

export type { Context, WeakPoint };
export type Report = {
  /** Every broken rule in the whole package. */
  problems: Problem[];
  gates: Record<LayerId, Gate>;
  /** The gates as they would be if work that nobody has read yet were in order. Drafts may build on it. An approval may not. */
  drafting: Record<LayerId, Gate>;
  /** What the owner should know before they decide. */
  weak: WeakPoint[];
  owner: OwnerPart;
  /** Where the links in the texts lead. */
  links: LeadsTo[];
  /** For each review the package needs, how many verdicts asked for changes before the one that counts. */
  reviews: { target: string; lens: Lens; refusals: number; minor: string[] }[];
  /** What stops each kind of approval. A claim that nothing uses stops none. */
  blocks: { launch: Problem[]; test: Problem[] };
};

const ledgerChain: Rule = ({ pkg }) => {
  const row = firstBrokenRow(pkg.decisions);
  const gone = removed(pkg.decisions, REVIEWS_FILE, [...pkg.reviews, ...pkg.answers].map(({ seal }) => seal));
  return [
    ...(row === null ? []
      : [{ where: LEDGER_FILE, message: `Row ${row} of the decision log was edited, removed or inserted after it was written. Restore the log from its last good copy.` }]),
    ...gone.map((missing) => ({ where: REVIEWS_FILE, message: `A review record was removed. Row ${missing.row} of the decision log still names it: "${missing.decision}". Restore the file from its last good copy.` })),
  ];
};

const unlistedFile: Rule = ({ pkg }) => unlistedFiles(pkg).map((where) =>
  ({ where, message: `No record names ${where}, so nobody checked it and the brief does not show it. Move it out of the package, or save it with the right tool.` }));

/** Add a rule here. `layer-order` is computed with the gates, and the approval rules are below. */
const RULES: Readonly<Record<string, Rule>> = {
  "claim-source": claimSource,
  "source-origin": sourceOrigin,
  "record-seal": recordSeal,
  "quote-in-source": quoteInSource,
  "claim-strength": claimStrength,
  "claim-expired": claimExpired,
  "untested-assumption": untestedAssumption,
  "assumption-overdue": assumptionOverdue,
  "assumption-failed": assumptionFailed,
  "layer-claims": layerClaims,
  "independent-review": independentReview,
  "metric-complete": metricComplete,
  "metrics-first": metricsFirst,
  "asset-current": assetCurrent,
  "asset-claims": assetClaims,
  "asset-links": assetLinks,
  "owner-terms": ownerTerms,
  "channel-rules": channelRules,
  "score-ranges": scoreRanges,
  "ledger-chain": ledgerChain,
  "unlisted-file": unlistedFile,
};

const named = (rule: string, found: readonly Found[]): Problem[] => found.map(({ where, message }) => ({ rule, where, message }));

/** An approval is judged as of its preparation. One without a real time is refused below, so any time will do for it. */
const asPrepared = (ctx: Context, approval: Approval | null): Context =>
  (approval && Number.isFinite(Date.parse(approval.prepared)) ? { ...ctx, now: new Date(approval.prepared) } : ctx);

/** Judges the package as it stands. With an approval, it is judged as it stood when that approval was prepared. */
export function validate(pkg: Package, ctx: Context, approval: Approval | null = null): Report {
  const facts = gatherFacts(pkg, asPrepared(ctx, approval), approval);
  const found = Object.entries(RULES).flatMap(([name, rule]) => named(name, rule(facts)));
  const computed = gates(facts, found);
  const unread = new Set(neededReviews(facts).filter(({ reviews }) => !reviews.length).map(({ target }) => target));
  const problems = [...found, ...LAYER_IDS.flatMap((layer) => computed[layer].problems.filter((problem) => problem.rule === "layer-order"))];
  const idle = new Set(pkg.claims.keys());
  for (const { id } of claimsInUse(facts)) idle.delete(id);
  const matters = problems.filter(({ where }) => !(where.startsWith("claim:") && idle.has(where.slice("claim:".length))));
  return {
    problems,
    gates: computed,
    drafting: gates(facts, found.filter(({ rule, where }) => rule !== "independent-review" || !unread.has(where))),
    weak: [...weakPoints(facts), ...(approval ? weakActions(facts, approval) : [])],
    owner: facts.owner,
    links: leadsTo(facts),
    reviews: neededReviews(facts).map(({ target, lens, refusals, minor }) => ({ target, lens, refusals, minor: minor.map(({ text }) => text) })),
    blocks: {
      launch: [...matters, ...named("launch-ready", launchReady(facts, "launch")), ...named("source-recheck", sourceRecheck(facts))],
      test: [...stopsTest(facts, matters, computed), ...named("launch-ready", launchReady(facts, "test"))],
    },
  };
}

/** Everything that speaks against an approval, except the owner's yes that is missing. `report` is the one for this approval. */
export const checkApproval = (pkg: Package, approval: Approval, report: Report, ctx: Context): Problem[] => [
  ...report.blocks[approval.kind],
  ...named("approval-match", approvalMatch(gatherFacts(pkg, asPrepared(ctx, approval), approval), approval, ctx.now)),
];
