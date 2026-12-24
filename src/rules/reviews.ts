import { assetDigest, versionOf } from "../store.ts";
import { LAYER_IDS, LAYERS, type LayerId } from "../layers.ts";
import type { Answer, Bets, Finding, Lens, Package, Review } from "../types.ts";
import { newest, type Facts, type Rule } from "./facts.ts";
import type { WeakPoint } from "./weak.ts";

export const ASSET_LENSES = ["claims", "buyer", "competitor", "cfo"] as const;
/** The owner can settle this many disagreements about one layer or asset. More of them mean that the work is not ready. */
export const MOST_DISPUTED = 2;
/** Being refused once or twice and then improved is the normal way of working. */
const MANY_REFUSALS = 3;

/** What a CFO reads of the options. The seed, the draws and the claim IDs say nothing to them. */
export const optionsShown = ({ budgetUsd, bets }: Bets): object => ({
  budgetUsd, options: bets.map(({ id, name, inputs, vetoes }) => ({
    id, name, vetoes, ...Object.fromEntries(Object.entries(inputs).map(([input, range]) => [input, range === "unknown" ? range : [range.low, range.likely, range.high]])),
  })),
});

/**
 * The version of the work that one kind of reviewer judges. The CFO judges the options too. Without them in here,
 * a finding about the budget could only be cleared by changing words in the asset.
 */
export const versionFor = (lens: Lens, digest: string, bets: Bets | null): string =>
  (lens === "cfo" && bets ? versionOf([digest, optionsShown(bets)]) : digest);

/** Where one version of the work stands with one kind of reviewer. */
export type Standing = {
  lens: Lens;
  target: string;
  /** The reviews of exactly this version. There is a second one only when the first gave no proof for what it held against the work. */
  reviews: Review[];
  /** Whether any version was reviewed. */
  known: boolean;
  /** How many verdicts asked for changes before the one that counts. */
  refusals: number;
  /** What stopped the last version before this one that had a blocker. Changing one word makes a new version, so the owner reads it. */
  earlier: Finding[];
  /** What keeps the gate closed. */
  open: Finding[];
  /** Blocker and major findings that two looks left without proof. They no longer hold the work back, but the owner reads them. */
  unproven: Finding[];
  disputed: { finding: Finding; answer: Answer }[];
  /** They hold nothing back, but the owner reads those about a text that goes out. */
  minor: Finding[];
};

/** Every review of a version counts, not only the newest, so asking again never makes a proven finding go away. */
export function standing({ reviews, answers }: Pick<Package, "reviews" | "answers">, lens: Lens, target: string, digest: string): Standing {
  const given = reviews.filter((review) => review.lens === lens && (review.target === target || review.targetDigest === digest));
  const current = given.filter((review) => review.targetDigest === digest);
  const counts = newest(current);
  const found = current.flatMap((review) => review.findings.map((finding) => ({
    finding, answer: finding.severity === "blocker" ? undefined : answers.find((answer) => answer.review === review.id && answer.finding === finding.id),
  })));
  const unanswered = found.flatMap(({ finding, answer }) => (answer ? [] : [finding]));
  const serious = unanswered.filter(({ severity }) => severity !== "minor");
  const blockers = ({ findings }: Review): Finding[] => findings.filter(({ severity, unproven }) => severity === "blocker" && !unproven);
  const stopped = newest(given.filter((review) => review.targetDigest !== digest && blockers(review).length));
  const isSettled = (finding: Finding): boolean => finding.unproven === true && current.length > 1;
  return {
    lens, target, reviews: current, known: given.length > 0,
    refusals: given.filter((review) => review.verdict === "blocked" && review !== counts).length,
    earlier: stopped ? blockers(stopped) : [],
    open: serious.filter((finding) => !isSettled(finding)),
    unproven: serious.filter(isSettled),
    disputed: found.flatMap(({ finding, answer }) => (answer ? [{ finding, answer }] : [])),
    minor: unanswered.filter(({ severity }) => severity === "minor"),
  };
}

/** Every review the package needs, for the content as it is now. */
export const neededReviews = ({ pkg, digests, assets }: Facts): Standing[] => [
  ...LAYER_IDS.flatMap((layer) => (digests[layer] ? [standing(pkg, "gate", `layer:${layer}`, digests[layer])] : [])),
  ...assets.flatMap(({ asset }) => {
    const digest = assetDigest(pkg, asset);
    return digest ? ASSET_LENSES.map((lens) => standing(pkg, lens, `asset:${asset.id}`, versionFor(lens, digest, pkg.bets))) : [];
  }),
];

export const needsSecondLook = ({ reviews, open }: Standing): boolean =>
  reviews.length === 1 && open.length > 0 && open.every((finding) => finding.unproven);

/** What is still to do about a review, or null when nothing holds the work back. */
export function leftToDo(state: Standing): string | null {
  const { lens, reviews, known, open } = state;
  const ids = open.map(({ id }) => id).join(", ");
  if (!reviews.length) {
    return known ? `This changed after its ${lens} review. Run the review again.`
      : `This has no ${lens} review by someone who did not write it. Run the review.`;
  }
  if (!open.length) return null;
  if (needsSecondLook(state)) return `The ${lens} review gave no proof that the program could find in this work: ${ids}. Run the review once more for a second look, or fix the problem.`;
  return `The ${lens} review found a problem that is still open: ${ids}. Fix it and run the review again.`
    + (open.some(({ severity }) => severity === "major") ? " If you can show that a major finding is wrong, answer it with gtm_answer." : "");
}

export const disputedMajors = (states: readonly Standing[]): number =>
  states.flatMap(({ disputed }) => disputed).filter(({ finding }) => finding.severity === "major").length;

export const independentReview: Rule = (facts) => {
  const needed = neededReviews(facts);
  const crowded = [...new Set(needed.map(({ target }) => target))].filter((target) => disputedMajors(needed.filter((state) => state.target === target)) > MOST_DISPUTED);
  return [
    ...needed.flatMap((state) => {
      const message = leftToDo(state);
      return message ? [{ where: state.target, message }] : [];
    }),
    ...crowded.map((target) => ({ where: target, message: `More than ${MOST_DISPUTED} major findings are disputed here. Change the work so that fewer are left, and run its reviews again.` })),
  ];
};

/** What the owner reads for each kind of reviewer. */
export const REVIEW: Readonly<Record<Lens, string>> = { claims: "evidence", buyer: "buyer", competitor: "competitor", cfo: "finance", gate: "strategy" };
const nameOf = (target: string): string => {
  const [kind, id] = target.split(":");
  return kind === "layer" ? `the ${LAYERS[id as LayerId].title.toLowerCase()} layer` : `the text "${id}"`;
};
const sameFamily = ({ reviewer, authorFamily }: Review): boolean => reviewer.family.trim().toLowerCase() === authorFamily.trim().toLowerCase();

/** What the owner should know about the reviews of work that passed them. */
export const reviewPoints = (facts: Facts): WeakPoint[] => neededReviews(facts).filter((state) => leftToDo(state) === null).flatMap(({ lens, target, reviews, refusals, earlier, unproven, disputed }) => {
  const said = ({ severity, text }: Finding): string => `The ${REVIEW[lens]} review of ${nameOf(target)} has a ${severity} objection: "${text}"`;
  return [
    ...reviews.filter(sameFamily).map(({ authorFamily }) =>
      ({ id: `same-family:${lens}:${target}`, message: `The ${lens} review of ${target} came from the same model family that wrote it (${authorFamily}).` })),
    ...(refusals >= MANY_REFUSALS
      ? [{ id: `refused:${target}/${lens}`, message: `${target} passed its ${lens} review only after ${refusals} verdicts that asked for changes. Read it with that in mind.` }] : []),
    ...earlier.map(({ id, text, proof }) =>
      ({ id: `earlier:${target}/${lens}/${id}`, message: `The ${lens} review stopped an earlier version of ${target}: "${text}" Its proof: "${proof}" The review of this version did not repeat it. Check that it no longer applies.` })),
    ...unproven.map((finding) =>
      ({ id: `unproven:${target}/${lens}/${finding.id}`, message: `${said(finding)} Two reviews gave no proof that the program could find in the work. Decide whether the objection is right.`, proof: finding.proof })),
    ...disputed.map(({ finding, answer }) =>
      ({ id: `disputed:${target}/${lens}/${finding.id}`, message: `${said(finding)} The author disagrees: "${answer.reason}" This rests on ${answer.evidence}. Decide who is right.`, proof: finding.proof })),
  ];
});
