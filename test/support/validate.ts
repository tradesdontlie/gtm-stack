import assert from "node:assert/strict";
import type { ChannelRules } from "../../src/channel-rules.ts";
import { versionFor } from "../../src/rules/reviews.ts";
import { assetDigest, layerDigest, loadPackage } from "../../src/store.ts";
import type { LayerId } from "../../src/layers.ts";
import type { Package, Review } from "../../src/types.ts";
import { validate, type Context, type Report } from "../../src/validate.ts";
import { goodDraft, NOW, TEST_SEALER, writePackage, type Draft, type Records } from "./package.ts";

export const FORUM: ChannelRules = {
  channel: "studio-forum", checkedOn: "2026-06-01", expires: "2026-12-31", source: "https://forum.example/rules",
  rules: [
    { kind: "max-chars", max: 2000, why: "The forum cuts longer posts." },
    { kind: "forbidden", pattern: "guaranteed results", why: "The forum bans promises of results." },
  ],
};
const POTTERY: ChannelRules = { ...FORUM, channel: "niche", version: "1.0.0", words: ["pottery", "glazes", "kiln schedules"], rules: [] };
export const CONTEXT: Context = {
  now: NOW, sealer: TEST_SEALER, channels: new Map([["studio-forum", FORUM]]), niches: new Map([["pottery-studios", POTTERY]]),
};

/** Changes the good draft, writes it, loads it and validates it. `edit` touches the files after they are written. */
export function validated(change: (draft: Draft) => void = () => {}, ctx = CONTEXT, edit: (root: string) => void = () => {}): { pkg: Package; report: Report } {
  const draft = goodDraft();
  change(draft);
  const root = writePackage(draft);
  edit(root);
  const { pkg, problems } = loadPackage(root);
  assert.deepEqual(problems, [], "the package must load, or no rule is tested");
  return { pkg: pkg!, report: validate(pkg!, ctx) };
}

export const rulesIn = (problems: readonly { rule: string }[]): string[] => [...new Set(problems.map((p) => p.rule))].sort();

/** Gives the forum post new text. */
export function post(draft: Draft, text: string): void {
  draft.assets[0]!.text = text;
}

/** Seals every review again for the records as they are now, so that only the change under test is wrong. */
export function reviewAgain(draft: Draft, records: Records): void {
  const claims = new Map(records.claims.map((claim) => [claim.id, claim]));
  const terms = new Map(draft.terms.map((term) => [term.id, term]));
  const text = new Map(draft.assets.map((asset) => [`assets/${asset.file}`, new TextEncoder().encode(asset.text)]));
  const current = ({ lens, target }: Review): string | null => {
    const [kind, id] = target.split(":") as [string, string];
    if (kind === "layer") return layerDigest({ claims, layers: records.layers }, id as LayerId);
    const asset = assetDigest({ claims, terms, read: (path) => text.get(path) ?? null }, records.assets.find((a) => a.id === id)!);
    return asset && versionFor(lens, asset, records.bets);
  };
  records.reviews = records.reviews.map(({ seal: _, ...review }) => TEST_SEALER.seal<Review>({ ...review, targetDigest: current(review) ?? review.targetDigest }));
}
