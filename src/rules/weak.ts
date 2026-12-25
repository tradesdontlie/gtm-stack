import { LAYER_IDS } from "../layers.ts";
import { withBasis } from "../store.ts";
import type { BetInput, Range } from "../types.ts";
import { asRead } from "../asset-text.ts";
import { anyOf } from "./assets.ts";
import { claimsUnder, sourceFiles, type Facts } from "./facts.ts";
import { reviewPoints } from "./reviews.ts";

/** Something true about the package that the brief names, so that the owner knows it before they decide. */
/** `proof` is what a reviewer gave for an objection. The record shows it. */
export type WeakPoint = { id: string; message: string; proof?: string };

/** A package says what it is about in many places, so a niche that was left out shows somewhere. */
function nichePoints({ pkg, assets, niches }: Facts): WeakPoint[] {
  const text = [
    pkg.meta.title, pkg.decisions[0]?.decision ?? "", ...[...pkg.claims.values()].map((claim) => claim.text), ...assets.map((asset) => asRead(asset.text ?? "")),
    ...Object.values(pkg.layers).flatMap((layer) => Object.values(layer.fields).flatMap((field) => (field === "unknown" ? [] : field.value))),
  ].join("\n");
  return [
    ...(pkg.meta.niche.id === "none"
      ? [{ id: "niche:none", message: "No niche module was named. If this trade has laws of its own, as money and health have, nobody checked the texts against them." }] : []),
    ...[...niches].filter(([id]) => id !== pkg.meta.niche.id).flatMap(([id, { words = [] }]) => {
      const said = [...new Set((text.match(anyOf(words)) ?? []).map((word) => `"${word.toLowerCase().replace(/\s+/gu, " ")}"`))];
      return said.length && words.length ? [{
        id: `niche:${id}`,
        message: `The package says ${said.slice(0, 3).join(", ")}, but the niche module "${id}" is not named, so its rules were not applied. If the product belongs there, call gtm_start again with this niche.`,
      }] : [];
    }),
  ];
}

/** Under a dollar at its likely value counts as nothing. A cost of nothing raises the score, and only a person can judge the reason. */
function costsNothing({ pkg }: Facts): WeakPoint[] {
  const ranked = (pkg.bets?.bets ?? []).filter((bet) => !bet.vetoes.length && Object.values(bet.inputs).every((input) => input !== "unknown"));
  return ranked.flatMap(({ id, name, inputs }) => {
    const likely = (...parts: BetInput[]): number => parts.reduce((product, part) => product * (inputs[part] as Range).likely, 1);
    const parts: [name: string, inputs: BetInput[]][] = [["work", ["compute"]], ["media", ["media"]], ["waiting", ["weeklyDelayLoss", "weeks"]], ["risk", ["riskProbability", "riskLoss"]]];
    const free = parts.filter(([, from]) => likely(...from) < 1);
    if (!free.length) return [];
    const cited = new Set(free.flatMap(([, from]) => from.flatMap((part) => (inputs[part] as Range).claims)));
    const reasons = [...cited].map((claim) => `"${pkg.claims.get(claim)?.text ?? claim}"`);
    return [{
      id: `zero-cost:${id}`,
      message: `"${name}" is ranked as if its ${free.map(([part]) => part).join(", ").replace(/, (?=[^,]*$)/u, " and ")} cost nothing. The reason given: ${reasons.join(" ")} If that does not explain it, the option ranks too high.`,
    }];
  });
}

/** Reuse multiplies the whole score, and the program cannot tell whether the reason given has anything to do with it. */
const usedAgain = ({ pkg }: Facts): WeakPoint[] => (pkg.bets?.bets ?? []).flatMap(({ id, name, inputs: { reuse } }) => (reuse !== "unknown" && reuse.likely >= MUCH_REUSE ? [{
  id: `reuse:${id}`,
  message: `The score of "${name}" is multiplied by about ${reuse.likely}, because its work is to be used again. The reason given: ${reuse.claims.map((claim) => `"${pkg.claims.get(claim)?.text ?? claim}"`).join(" ")}`,
}] : []));
const MUCH_REUSE = 1.5;

export function weakPoints(facts: Facts): WeakPoint[] {
  const { claims } = facts.pkg;
  const inLayers = LAYER_IDS.flatMap((layer) => claimsUnder(facts, layer));
  const inAssets = [...new Set(facts.assets.flatMap((asset) => asset.claims))].flatMap((id) => claims.get(id) ?? []);
  const used = [...inLayers, ...withBasis(claims, inAssets.map((claim) => claim.id))];

  const points: WeakPoint[] = [
    ...nichePoints(facts),
    ...costsNothing(facts),
    ...usedAgain(facts),
    ...reviewPoints(facts),
    ...facts.drafts.map(({ id }) => ({ id: `draft:${id}`, message: `The draft ${id} is in the package, but no action uses it. It is not approved, so do not publish it.` })),
    ...inAssets.filter((claim) => claim.class === "inferred").map((claim) =>
      ({ id: `inferred:${claim.id}`, message: `The copy states a conclusion, not a measured fact: ${claim.text}` })),
    ...inAssets.filter((claim) => claim.testimonial).map((claim) =>
      ({ id: `testimonial:${claim.id}`, message: `The copy uses a statement by ${claim.testimonial!.person}. Permission on file: ${claim.testimonial!.permission}` })),
    ...sourceFiles(used).flatMap((file) => {
      const record = facts.sources.get(file);
      return record?.origin === "operator-supplied"
        ? [{ id: `supplied:${file}@${record.sha256.slice(0, 12)}`, message: `Claims rest on ${file}, a file you supplied: ${record.note}` }] : [];
    }),
    ...inLayers.flatMap((claim) => (claim.class === "hypothesized"
      ? [{ id: `guess:${claim.id}`, message: `The plan rests on a guess: ${claim.text}${claim.test ? ` To be decided by ${claim.test.decideBy}.` : ""}` }] : [])),
  ];
  return [...new Map(points.map((point) => [point.id, point])).values()];
}
