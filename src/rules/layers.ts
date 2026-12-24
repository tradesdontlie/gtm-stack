import { evidence, figures, isMoney, statedFigures, unproven, type Figure } from "../figures.ts";
import { LAYER_IDS, LAYERS, type LayerId } from "../layers.ts";
import { withBasis } from "../store.ts";
import { UNKNOWN, type Claim, type GateResult, type Metrics, type Package, type Problem } from "../types.ts";
import { claimsUnder, isGuess, sourceFiles, type Facts, type Found, type Rule } from "./facts.ts";

/** Everything a claim says, with its arithmetic and its test plan. */
export const statedBy = (claim: Claim): string[] => [
  claim.text, ...(claim.class === "measured" ? [claim.source.quote] : claim.class === "inferred" ? [claim.reasoning] : [claim.test?.method ?? "", claim.test?.kill ?? ""]),
];

/** These answers are about the buyers of today. A target proves nothing about them. */
const TODAY: readonly LayerId[] = ["market", "icp", "positioning"];

/** The thresholds of the plan, in their own unit. A share stands there as 0.4 and in an answer as 40%. */
const thresholds = (metrics: Metrics | null): Figure[] => (metrics?.metrics ?? []).flatMap(({ name, numerator, denominator, unit, baseline, target, kill, windowDays }) => {
  const levels = [baseline, target, kill].filter((level) => level !== UNKNOWN);
  const written = levels.map((level) => (unit === "share" ? `${level}\n${level * 100}%` : unit === "money" ? `$${level}` : `${level}`));
  return [...evidence([name, numerator, denominator].join("\n")), ...figures([...written, `${windowDays} days`].join("\n"))];
});

/** The figures that the plan sets itself. Reasons may name them without a claim. */
export const planFigures = ({ metrics, bets }: Package): Figure[] => [...thresholds(metrics), ...evidence(`$${bets?.budgetUsd ?? 0}`)];

export const layerClaims: Rule = ({ pkg }) => LAYER_IDS.flatMap((layer) => {
  const record = pkg.layers[layer];
  if (!record) return [];
  const asked = LAYERS[layer].fields;
  const at = (key: string, message: string): Found => ({ where: `layer:${layer}.${key}`, message });
  return [
    ...Object.entries(asked).filter(([key]) => !Object.hasOwn(record.fields, key)).map(([key, { asks }]) =>
      at(key, `This layer does not answer "${asks}" Answer it, or write "unknown".`)),
    ...Object.entries(record.fields).flatMap(([key, field]) => {
      if (!Object.hasOwn(asked, key)) return [at(key, `This layer has no question called "${key}". Remove it or correct the name.`)];
      if (field === "unknown") return [];
      if (!field.claims.length) return [at(key, 'This answer cites no claim. Cite one, or write "unknown".')];
      const said = statedFigures(field.value);
      const missing = said.length ? unproven(said, [...withBasis(pkg.claims, field.claims).flatMap((claim) => evidence(...statedBy(claim))),
        // What we hope to earn is no price.
        ...(TODAY.includes(layer) ? [] : thresholds(pkg.metrics).filter((figure) => layer !== "monetization" || !isMoney(figure)))]) : [];
      return missing.length ? [at(key, `This answer says ${missing.join(" and ")}, but no claim it cites does. Correct the number, or cite the claim that has it. `
        + "If it is your own sum or decision, save it first as an inferred claim with its reasoning, and cite that.")] : [];
    }),
  ];
});

export type Gate = { result: GateResult; problems: Problem[] };

/**
 * Computes every gate from the problems found so far, in dependency order. This is also the rule `layer-order`,
 * which cannot stand in the rule table because it needs the results of the other rules and of the layers before it.
 */
export function gates(facts: Facts, problems: readonly Problem[]): Record<LayerId, Gate> {
  const out: Partial<Record<LayerId, Gate>> = {};
  for (const layer of LAYER_IDS) out[layer] = gate(facts, layer, problems, out);
  return out as Record<LayerId, Gate>;
}

function gate(facts: Facts, layer: LayerId, problems: readonly Problem[], before: Partial<Record<LayerId, Gate>>): Gate {
  const record = facts.pkg.layers[layer];
  if (!record) return { result: "not-started", problems: [] };
  const order = (message: string): Problem => ({ rule: "layer-order", where: `layer:${layer}`, message });

  const claims = claimsUnder(facts, layer);
  const target = `layer:${layer}`;
  const subjects = new Set([
    target,
    ...claims.map((claim) => `claim:${claim.id}`),
    ...sourceFiles(claims).map((file) => `source:${file}`),
    ...facts.pkg.reviews.filter((review) => review.target === target).map((review) => `review:${review.id}`),
  ]);
  const failed = problems.filter(({ where }) => subjects.has(where) || where.startsWith(`${target}.`));
  const moved: Problem[] = [];
  for (const input of LAYERS[layer].dependsOn) {
    const { title } = LAYERS[input];
    const result = before[input]!.result;
    if (result === "not-started") failed.push(order(`This layer builds on ${title}, which has no record yet. Write ${title} first.`));
    else if (result === "fail") failed.push(order(`This layer builds on ${title}, which breaks a rule. Fix ${title} first.`));
    else if (result === "stale") moved.push(order(`This layer builds on ${title}, which is out of date. Check ${title} again, then this layer.`));
    else if (record.inputs[input] !== facts.digests[input]) moved.push(order(`${title} changed after this layer was written. Check this layer against it again.`));
  }

  const open = claims.some((claim) => claim.class === "hypothesized");
  const result = failed.length ? "fail" : moved.length ? "stale" : open ? "pass-with-assumptions" : "pass";
  return { result, problems: [...failed, ...moved] };
}

/** The answers that must rest on evidence before anything reaches a buyer, and do not. */
export const launchReady = (facts: Facts, approval: "launch" | "test"): Found[] => LAYER_IDS.flatMap((layer) =>
  Object.entries(LAYERS[layer].fields).flatMap(([key, { asks, supportedFor }]) => {
    if (!supportedFor || (approval === "test" && supportedFor !== "launch-and-test")) return [];
    const field = facts.pkg.layers[layer]?.fields[key] ?? "unknown";
    const at = (message: string): Found[] => [{ where: `layer:${layer}.${key}`, message }];
    if (field === "unknown") return at(`Nobody has answered "${asks}" yet. Find evidence before you ask for a ${approval} approval.`);
    const guess = withBasis(facts.pkg.claims, field.claims).find((claim) => isGuess(facts, claim));
    return guess ? at(`The answer to "${asks}" rests on the guess "${guess.id}". Find evidence before you ask for a ${approval} approval.`) : [];
  }));
