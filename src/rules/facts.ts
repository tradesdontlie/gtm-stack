import { parseAsset, type Sentence } from "../asset-text.ts";
import type { ChannelRules } from "../channel-rules.ts";
import { LAYER_IDS, type LayerId } from "../layers.ts";
import type { Sealer } from "../seal.ts";
import { citedBy, layerDigest, withBasis } from "../store.ts";
import type { Approval, Asset, Bet, Claim, Day, Metrics, Package, SourceRecord, Term } from "../types.ts";

/** `niches` holds every niche module there is. `channels` holds the rules for this package, with those of its own module. */
export type Context = { now: Date; sealer: Sealer; channels: ReadonlyMap<string, ChannelRules>; niches: ReadonlyMap<string, ChannelRules> };

/** `text` is null when the file is missing or is not text. */
export type AssetFacts = { asset: Asset; text: string | null; sentences: Sentence[]; claims: string[]; terms: string[]; blanks: string[] };

/** What only the owner can settle: the decisions that the texts and the reasons cite, and what the blanks in the texts need. */
export type OwnerPart = { terms: Term[]; blanks: { needs: string; assets: string[] }[] };

/** What the rules read: the package, plus values that several rules derive from it. */
export type Facts = Context & {
  pkg: Package;
  today: Day;
  /** The assets that the approval uses, or every asset when no approval is judged. */
  assets: AssetFacts[];
  /** The other ones. They stop nothing, and the brief says that they are not approved. */
  drafts: Asset[];
  owner: OwnerPart;
  /** The newest source record of each file. */
  sources: ReadonlyMap<string, SourceRecord>;
  digests: Readonly<Record<LayerId, string | null>>;
  /** The approval that is judged, if there is one. */
  approval: Approval | null;
  /** The one guess a test approval may settle. Nothing else treats it differently. */
  settles: string | null;
};

/**
 * `where` names the thing that is wrong: `claim:<id>`, `source:<file>`, `review:<id>`, `layer:<id>` or `layer:<id>.<field>`,
 * `asset:<id>`, `term:<id>`, `metric:<id>`, `bet:<id>` or `bet:<id>.<input>`, or a file name.
 */
export type Found = { where: string; message: string };
export type Rule = (facts: Facts) => Found[];

export function newest<T extends { at: string }>(records: readonly T[]): T | undefined {
  return records.reduce<T | undefined>((best, next) => (best && Date.parse(best.at) > Date.parse(next.at) ? best : next), undefined);
}

function readText(pkg: Package, path: string): string | null {
  const bytes = pkg.read(path);
  try {
    return bytes && new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

export function gatherFacts(pkg: Package, ctx: Context, approval: Approval | null = null): Facts {
  const records = pkg.sources.filter((entry) => entry.kind === "source");
  const goesOut = ({ id }: Asset): boolean => !approval || approval.actions.some((action) => action.asset === id);
  const assets = pkg.assets.filter(goesOut).map((asset) => {
    const text = readText(pkg, `assets/${asset.file}`);
    return { asset, text, ...parseAsset(text ?? "") };
  });
  const terms = [...assets.flatMap((asset) => asset.terms), ...toTheOwner(approval, pkg.metrics).flatMap(({ text }) => parseAsset(text).terms)];
  return {
    ...ctx, pkg, approval, assets, settles: (approval?.kind === "test" && approval.settles) || null,
    today: ctx.now.toISOString().slice(0, 10),
    drafts: pkg.assets.filter((asset) => !goesOut(asset)),
    owner: {
      terms: [...new Set(terms)].flatMap((id) => pkg.terms.get(id) ?? []),
      blanks: [...new Set(assets.flatMap(({ blanks }) => blanks))].map((needs) =>
        ({ needs, assets: assets.filter(({ blanks }) => blanks.includes(needs)).map(({ asset }) => asset.id) })),
    },
    sources: new Map(records.map(({ file }) => [file, newest(records.filter((r) => r.file === file))!])),
    digests: Object.fromEntries(LAYER_IDS.map((id) => [id, layerDigest(pkg, id)])) as Facts["digests"],
  };
}

export const isGuess = (facts: Facts, claim: Claim): boolean => claim.class === "hypothesized" && claim.id !== facts.settles;

/** The claims a layer rests on, directly or through a basis. */
export const claimsUnder = ({ pkg }: Facts, layer: LayerId): Claim[] => {
  const record = pkg.layers[layer];
  return record ? withBasis(pkg.claims, citedBy(record)) : [];
};

/** The claims that the plan rests on: those under a layer or under a scored option. */
export const planClaims = (facts: Facts): Claim[] => withBasis(facts.pkg.claims, [
  ...LAYER_IDS.flatMap((layer) => claimsUnder(facts, layer).map(({ id }) => id)),
  ...(facts.pkg.bets?.bets ?? []).flatMap(claimsOfBet),
]);
export const claimsOfBet = ({ inputs }: Bet): string[] => Object.values(inputs).flatMap((input) => (input === "unknown" ? [] : input.claims));

/** `chooses` says which numbers a sentence sets itself, so that they need no proof: a stop rule sets any, and a question only small counts. */
export type ToTheOwner = { part: string; text: string; chooses: "any" | "counts" | "none" };

/** What an agent wrote for the owner to read before signing: the case for it, what to find out, the plan and how it is judged. */
export function toTheOwner(approval: Pick<Approval, "why" | "questions" | "assumptions" | "steps"> | null, metrics: Metrics | null): ToTheOwner[] {
  if (!approval) return [];
  const told = (part: string, text: string, chooses: ToTheOwner["chooses"] = "none"): ToTheOwner => ({ part, text, chooses });
  return [
    ...Object.entries(approval.why).map(([part, text]) => told(part, text)),
    ...approval.questions.flatMap(({ ask, tried, why, otherwise }, i) =>
      [told(`question ${i + 1}`, ask, "counts"), told(`what was tried for question ${i + 1}`, tried), told(`reason for question ${i + 1}`, why), told(`way out of question ${i + 1}`, otherwise, "counts")]),
    ...(approval.assumptions ?? []).flatMap(({ id, assume, because, how, otherwise }) => [
      told(`assumption "${id}"`, assume, "counts"), told(`reason for assumption "${id}"`, because), told(`check of assumption "${id}"`, how, "counts"), told(`way out of assumption "${id}"`, otherwise, "counts")]),
    ...approval.steps.flatMap(({ on, what, stopIf }) => [told(`step of ${on}`, what), ...(stopIf === undefined ? [] : [told(`stop of ${on}`, stopIf, "any")])]),
    ...(metrics?.metrics ?? []).map(({ id, why }) => told(`reason for the levels of "${id}"`, why)),
  ];
}

/** The claims cited in what the owner reads: in the case for signing, in the plan, and in the reason for each decision. */
export const reasonsOf = ({ approval, owner, pkg }: Facts): string[] =>
  [...toTheOwner(approval, pkg.metrics).map(({ text }) => text), ...owner.terms.map(({ why }) => why)].flatMap((text) => parseAsset(text).claims);

/** Everything the owner would sign for: the plan, the texts, the reasons given for signing and the guess that a test settles. */
export const claimsInUse = (facts: Facts): Claim[] => withBasis(facts.pkg.claims, [
  ...planClaims(facts).map(({ id }) => id), ...facts.assets.flatMap(({ claims }) => claims),
  ...reasonsOf(facts), ...(facts.settles ? [facts.settles] : []),
]);

export const sourceFiles = (claims: readonly Claim[]): string[] =>
  [...new Set(claims.flatMap((claim) => (claim.class === "measured" ? [claim.source.file] : [])))];
