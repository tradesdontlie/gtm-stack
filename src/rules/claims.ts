import { sha256 } from "../canonical.ts";
import { dayEvidence, evidence, figures, statedFigures, unproven } from "../figures.ts";
import { LAYER_IDS } from "../layers.ts";
import { withBasis } from "../store.ts";
import { contains, readable } from "../text.ts";
import type { Claim, HypothesizedClaim, MeasuredClaim } from "../types.ts";
import { isRealDay } from "./days.ts";
import { claimsOfBet, planClaims, type Facts, type Found, type Rule } from "./facts.ts";
import { statedBy } from "./layers.ts";

const all = ({ pkg }: Facts): Claim[] => [...pkg.claims.values()];
const measured = (facts: Facts): MeasuredClaim[] => all(facts).filter((claim) => claim.class === "measured");
const guesses = (facts: Facts): HypothesizedClaim[] => all(facts).filter((claim) => claim.class === "hypothesized");
const basisOf = (claim: Claim): string[] => (claim.class === "measured" ? [] : (claim.basis ?? []));
const at = (claim: Claim, message: string): Found => ({ where: `claim:${claim.id}`, message });

function days(claim: Claim): [name: string, day: string][] {
  const test = claim.class === "hypothesized" ? claim.test : undefined;
  return [
    ["date", claim.date], ["expiry date", claim.expires],
    ...(test ? [["decision date", test.decideBy] as [string, string]] : []),
    ...(test?.result ? [["result date", test.result.on] as [string, string]] : []),
  ];
}

/** Whoever writes that a test went well must show it like any other fact. */
function unshown({ pkg }: Facts, claim: Claim): Found[] {
  const result = claim.class === "hypothesized" ? claim.test?.result : undefined;
  return result && pkg.claims.get(result.evidence)?.class !== "measured"
    ? [at(claim, `The result of this guess names "${result.evidence}", which is not a measured claim. Save what the test showed as a measured claim first, and name its ID here.`)] : [];
}

export const claimSource: Rule = (facts) => {
  const { pkg, today } = facts;
  const inClaims = all(facts).flatMap((claim) => {
    const basis = basisOf(claim);
    return [
      ...basis.filter((id) => !pkg.claims.has(id)).map((id) => at(claim, `This claim rests on "${id}", which does not exist. Add that claim or take it out of the basis.`)),
      ...(withBasis(pkg.claims, basis).some((under) => under.id === claim.id)
        ? [at(claim, "This claim rests on itself through its own basis. Give it a basis that does not lead back to it.")] : []),
      ...days(claim).filter(([, day]) => !isRealDay(day)).map(([name, day]) => at(claim, `The ${name} ${day} is not a real day. Correct it.`)),
      ...unshown(facts, claim),
      ...(claim.date > today ? [at(claim, `The claim is dated ${claim.date}, which is in the future. Use the day the source was true.`)] : []),
    ];
  });
  const inLayers = LAYER_IDS.flatMap((layer) =>
    Object.entries(pkg.layers[layer]?.fields ?? {}).flatMap(([key, field]) =>
      (field === "unknown" ? [] : field.claims).filter((id) => !pkg.claims.has(id)).map((id) => ({
        where: `layer:${layer}.${key}`, message: `This answer cites "${id}", which does not exist. Add that claim or cite another one.`,
      }))));
  return [...inClaims, ...inLayers];
};

export const sourceOrigin: Rule = (facts) => measured(facts).flatMap((claim) => {
  const { file } = claim.source;
  const record = facts.sources.get(file);
  const bytes = facts.pkg.read(file);
  if (!record) return [at(claim, `The file ${file} was not captured by our program or supplied by the owner. Capture the page, or class the claim as inferred.`)];
  if (!bytes) return [at(claim, `The file ${file} is missing. Capture or supply it again.`)];
  if (sha256(bytes) !== record.sha256) return [at(claim, `The file ${file} changed after it was saved. Capture or supply it again.`)];
  if (record.origin === "captured" && (record.status < 200 || record.status > 299)) {
    return [at(claim, `The page in ${file} answered with error ${record.status}, so it proves nothing. Capture a working page.`)];
  }
  return [];
});

export const recordSeal: Rule = ({ pkg, sealer }) => [
  ...(sealer.valid({ seal: "", ...pkg.meta }) ? [] : [{
    where: "package.json",
    message: "This file was changed by hand, or an older version wrote it. Call gtm_start again with the product, its title and its niche. That writes it again and keeps the rest.",
  }]),
  ...pkg.sources.filter((entry) => !sealer.valid(entry)).map((entry) => ({
    where: `source:${entry.file}`,
    message: `The ${entry.kind === "source" ? "source" : "recheck"} record of ${entry.file} was not written by our program, or was changed later. Capture, supply or recheck the file again.`,
  })),
  ...pkg.reviews.filter((review) => !sealer.valid(review)).map((review) => ({
    where: `review:${review.id}`,
    message: `The ${review.lens} review of ${review.target} was not written by our program, or was changed later. Run the review again.`,
  })),
  ...pkg.answers.filter((answer) => !sealer.valid(answer)).map((answer) => ({
    where: `review:${answer.review}`,
    message: `The answer to finding ${answer.finding} was not written by our program, or was changed later. Remove its line and answer again with gtm_answer.`,
  })),
];

export const quoteInSource: Rule = (facts) => measured(facts).flatMap((claim) => {
  const { file, quote } = claim.source;
  const bytes = facts.pkg.read(file);
  const missing = unproven(figures(claim.text), [...evidence(quote), ...dayEvidence(claim.date)]);
  return [
    ...(bytes && !contains(readable(bytes), quote) ? [at(claim, `The quote "${quote}" is not in ${file}. Copy the words exactly as they stand there.`)] : []),
    ...(missing.length ? [at(claim, `The claim says ${missing.join(" and ")}, but its quote does not. Quote the passage with the same number and the same unit, or change the claim.`)] : []),
  ];
});

/** A sum may hold a share as 0.242 and conclude 24%. */
const asShares = (sum: string): string =>
  (sum.match(/(?<![\d.,])0?\.\d+/gu) ?? []).flatMap((part) => [`${+(Number(part) * 100).toFixed(1)}%`, `${Math.round(Number(part) * 100)}%`]).join("\n");

export const claimStrength: Rule = ({ pkg }) => [...pkg.claims.values()].flatMap((claim) => {
  if (claim.class !== "inferred") return [];
  const known = [...withBasis(pkg.claims, claim.basis).flatMap((under) => evidence(...statedBy(under))), ...evidence(claim.reasoning), ...figures(asShares(claim.reasoning))];
  const missing = unproven(statedFigures(claim.text), known);
  return [
    ...claim.basis.filter((id) => pkg.claims.get(id)?.class === "hypothesized").map((id) =>
      at(claim, `This claim is classed as inferred but rests on the guess "${id}". Class it as hypothesized, or find evidence for "${id}".`)),
    ...(missing.length ? [at(claim, `The claim says ${missing.join(" and ")}, but neither the claims it rests on nor its reasoning do. Write the sum in the reasoning, add the claim that has the number, or take it out.`)] : []),
  ];
});

export const claimExpired: Rule = (facts) => all(facts).filter((claim) => claim.expires < facts.today).map((claim) =>
  at(claim, `This claim expired on ${claim.expires}. Check the source again and update the claim, or remove it.`));

export const untestedAssumption: Rule = (facts) => {
  const used = new Set(planClaims(facts));
  return guesses(facts).filter((claim) => used.has(claim) && !claim.test).map((claim) =>
    at(claim, "The plan depends on this guess, but it has no test. Add how to test it, what result would kill it, and the day to decide."));
};

export const assumptionOverdue: Rule = (facts) => guesses(facts).flatMap((claim) => (claim.test && !claim.test.result && claim.test.decideBy < facts.today
  ? [at(claim, `This guess was to be decided by ${claim.test.decideBy} and has no result. Record the result, or set a new day and say why in the decision log.`)] : []));

/** A failed guess is a good record. The fault lies with what still rests on it. */
export const assumptionFailed: Rule = ({ pkg, assets }) => {
  const users: [where: string, cited: readonly string[]][] = [
    ...LAYER_IDS.flatMap((layer) => Object.entries(pkg.layers[layer]?.fields ?? {}).map(([key, field]): [string, string[]] => [`layer:${layer}.${key}`, field === "unknown" ? [] : field.claims])),
    ...(pkg.bets?.bets ?? []).map((bet): [string, string[]] => [`bet:${bet.id}`, claimsOfBet(bet)]),
    ...assets.map(({ asset, claims }): [string, string[]] => [`asset:${asset.id}`, claims]),
  ];
  return users.flatMap(([where, cited]) => withBasis(pkg.claims, cited).flatMap((claim) => {
    const result = claim.class === "hypothesized" ? claim.test?.result : undefined;
    return result?.outcome === "killed" ? [{ where, message: `This rests on the guess "${claim.id}", which failed its test on ${result.on}. Change it so that it no longer does, and log the decision.` }] : [];
  }));
};
