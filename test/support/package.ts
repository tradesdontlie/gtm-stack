import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { sha256 } from "../../src/canonical.ts";
import { LAYER_IDS, LAYERS, type LayerId } from "../../src/layers.ts";
import { appendDecision } from "../../src/ledger.ts";
import { versionFor } from "../../src/rules/reviews.ts";
import { sealer } from "../../src/seal.ts";
import { assetDigest, layerDigest, metricsDigest } from "../../src/store.ts";
import { tempFolder } from "./temp.ts";
import type {
  Answer, Asset, Bets, Claim, LayerRecord, Metrics, PackageMeta, Range, Review, Sealed, SourceLogEntry, Term,
} from "../../src/types.ts";

/** "Now" for every test that uses this fixture. */
export const NOW = new Date("2026-06-15T12:00:00.000Z");
export const TEST_SEALER = sealer(new Uint8Array(32).fill(7));
const AT = "2026-06-10T09:00:00.000Z";

const PAGE = `<!doctype html><html><body><h1>PotLedger pricing</h1>
<p>PotLedger costs $29 per month for one studio.</p>
<p>Rated 4.2 out of 5 by 118 studios.</p>
<p>We still track glazes on paper cards, and we lose them.</p>
<p><a href="/sign-up/?from=pricing">Sign up</a> or <a href="https://forum.example/a/">read the forum</a>.</p></body></html>`;
const SHEET = `item,value
price,$19 per month
cost to serve,$2.40 per studio per month
kiln schedule export,ships in version 1.0
activation event,first_kiln_schedule_saved
pilot studios,12 studios ran the pilot
channel rules,studio forum allows vendor posts on Fridays
Ana Ruiz,"Glaze Log saved my Tuesday class."
guide,https://glazelog.example/2026/7-best-kilns
picture,https://pots.example/ana.png
`;

const measured = (id: string, text: string, file: string, quote: string): Claim => ({
  id, text, class: "measured", date: "2026-06-01", expires: "2026-12-31", source: { file, quote },
});

/** The editable contents of a package. A test changes one thing, then writes it. */
export type Draft = {
  meta: PackageMeta;
  files: Record<string, string>;
  claims: Claim[];
  terms: Term[];
  sources: SourceLogEntry[];
  metrics: Metrics;
  fields: Record<LayerId, LayerRecord["fields"]>;
  bets: Bets;
  assets: ({ text: string } & Pick<Asset, "id" | "file" | "channel" | "others">)[];
  /** Last changes to the finished records, after digests and seals are filled in. */
  finish: (records: Records) => void;
};
export type Records = {
  layers: Partial<Record<LayerId, LayerRecord>>;
  assets: Asset[];
  sources: Sealed<SourceLogEntry>[];
  reviews: Sealed<Review>[];
  answers: Sealed<Answer>[];
  claims: Claim[];
  metrics: Metrics;
  bets: Bets;
};

const FIELD_CLAIMS: Record<LayerId, Record<string, string>> = {
  market: { alternatives: "c-paper", size: "c-size", whyNow: "c-paper" },
  icp: { buyer: "c-paper", problem: "c-paper", trigger: "c-paper", vetoes: "c-rival-price", excluded: "c-pilot" },
  positioning: { against: "c-paper", category: "c-export", value: "c-cheaper", proof: "c-export" },
  monetization: { offer: "c-export", price: "c-price", alternativePrices: "c-rival-price", costToServe: "c-cost", guarantee: "c-price" },
  channels: { order: "c-forum", reach: "c-pilot", newBuyers: "c-forum", allowed: "c-forum" },
  demand: { content: "c-paper", search: "c-paper", answerEngines: "c-paper", paid: "c-price", earned: "c-forum" },
  sales: { objections: "c-rival-price", proof: "c-ana", path: "c-forum" },
  retention: { activation: "c-activation", renewal: "c-activation", churn: "c-activation" },
  learning: { signals: "c-activation", changeOurMind: "c-pilot" },
};

const range = (low: number, likely: number, high: number, claim = "c-price"): Range => ({ low, likely, high, claims: [claim] });

/** A fictional, complete package that every rule accepts: glaze tracking for pottery studios. */
export function goodDraft(): Draft {
  return {
    meta: { schema: 1, product: "glaze-log", title: "Glaze Log", niche: { id: "pottery-studios", version: "1.0.0" }, created: "2026-06-01" },
    files: { "sources/rival.html": PAGE, "sources/facts.csv": SHEET },
    claims: [
      measured("c-rival-price", "PotLedger costs $29 per month.", "sources/rival.html", "PotLedger costs $29 per month"),
      measured("c-paper", "Some studios track glazes on paper cards.", "sources/rival.html", "We still track glazes on paper cards"),
      measured("c-price", "Glaze Log costs $19 per month.", "sources/facts.csv", "$19 per month"),
      measured("c-cost", "One studio costs $2.40 per month to serve.", "sources/facts.csv", "$2.40 per studio per month"),
      measured("c-export", "Glaze Log exports kiln schedules.", "sources/facts.csv", "kiln schedule export,ships in version 1.0"),
      measured("c-activation", "Activation is the first saved kiln schedule.", "sources/facts.csv", "first_kiln_schedule_saved"),
      measured("c-pilot", "12 studios ran the pilot.", "sources/facts.csv", "12 studios ran the pilot"),
      measured("c-forum", "The studio forum allows vendor posts on Fridays.", "sources/facts.csv", "studio forum allows vendor posts on Fridays"),
      {
        ...measured("c-ana", "Glaze Log saved my Tuesday class.", "sources/facts.csv", "Glaze Log saved my Tuesday class."),
        testimonial: { person: "Ana Ruiz", permission: "Email of 2026-05-30, kept by the owner" },
      },
      {
        id: "c-cheaper", class: "inferred", text: "Glaze Log costs $10 less per month than PotLedger.",
        date: "2026-06-01", expires: "2026-12-31", basis: ["c-price", "c-rival-price"], reasoning: "$29 minus $19 is $10.",
      },
      {
        id: "c-size", class: "hypothesized", text: "Between 3,000 and 9,000 studios would consider this.",
        date: "2026-06-01", expires: "2026-12-31",
        test: { method: "Count studios in two public directories", kill: "Fewer than 1,000 listings", decideBy: "2026-07-15" },
      },
    ],
    terms: [],
    sources: [
      { kind: "source", origin: "captured", file: "sources/rival.html", url: "https://potledger.example/pricing", finalUrl: "https://potledger.example/pricing", status: 200, at: AT, sha256: sha256(PAGE) },
      { kind: "source", origin: "operator-supplied", file: "sources/facts.csv", note: "Product facts from the owner", at: AT, sha256: sha256(SHEET) },
      { kind: "recheck", file: "sources/rival.html", at: "2026-06-14T09:00:00.000Z", status: 200, quotesFound: ["PotLedger costs $29 per month", "We still track glazes on paper cards"], quotesMissing: [] },
    ],
    metrics: {
      metrics: [
        { id: "m-activated", name: "Activated studios", role: "success", unit: "share", numerator: "Trial studios with a saved kiln schedule", denominator: "Trial studios that signed up", direction: "up", baseline: "unknown", target: 0.4, kill: 0.15, windowDays: 14, decideOn: "2026-07-20", readFrom: "Product event first_kiln_schedule_saved", why: "Below this, the trial does not pay for its support." },
        { id: "m-refunds", name: "Refund rate", role: "guardrail", unit: "share", numerator: "Refunded studios", denominator: "Paying studios", direction: "down", baseline: 0, target: 0.03, kill: 0.1, windowDays: 30, decideOn: "2026-07-31", readFrom: "Billing export", why: "One refund in ten costs more than the margin." },
      ],
    },
    fields: Object.fromEntries(
      LAYER_IDS.map((layer) => [layer, Object.fromEntries(
        Object.keys(LAYERS[layer].fields).map((key) => [key, { value: `The ${key} answer for ${layer}.`, claims: [FIELD_CLAIMS[layer][key]!] }]),
      )]),
    ) as Draft["fields"],
    bets: {
      budgetUsd: 500, minExpectedGrossProfitUsd: 50,
      bets: [
        {
          id: "b-forum", name: "Friday forum post", vetoes: [],
          inputs: {
            grossProfit: range(100, 600, 2000), probability: range(0.1, 0.3, 0.5, "c-size"), reuse: range(1, 1.2, 1.5), compute: range(5, 10, 20),
            media: range(0, 0, 0), weeklyDelayLoss: range(5, 10, 20), weeks: range(1, 2, 3), riskProbability: range(0, 0.02, 0.05), riskLoss: range(0, 100, 300),
          },
        },
      ],
    },
    assets: [
      {
        id: "a-post", file: "forum-post.md", channel: "studio-forum",
        text: [
          "# Glaze Log for studios",
          "",
          "Stop losing glaze cards. Glaze Log exports your kiln schedules. {claim:c-export}",
          "It costs $19 per month. {claim:c-price}",
          "PotLedger costs $29 per month. {claim:c-rival-price}",
          "\"Glaze Log saved my Tuesday class.\" Ana Ruiz {claim:c-ana}",
          "",
        ].join("\n"),
      },
    ],
    finish: () => {},
  };
}

/** Writes the draft to a new folder with correct digests, seals and clear reviews. Returns the folder. */
export function writePackage(draft: Draft): string {
  const root = tempFolder("package-");
  const put = (path: string, text: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const claims = new Map(draft.claims.map((claim) => [claim.id, claim]));
  const terms = new Map(draft.terms.map((term) => [term.id, term]));
  const layers: Partial<Record<LayerId, LayerRecord>> = {};
  for (const layer of LAYER_IDS) {
    layers[layer] = {
      layer, fields: draft.fields[layer],
      inputs: Object.fromEntries(LAYERS[layer].dependsOn.map((id) => [id, layerDigest({ claims, layers }, id)!])),
    };
  }
  for (const [path, text] of Object.entries(draft.files)) put(path, text);
  for (const asset of draft.assets) put(`assets/${asset.file}`, asset.text);
  const read = (path: string): Uint8Array | null => {
    const asset = draft.assets.find((a) => `assets/${a.file}` === path);
    return asset ? new TextEncoder().encode(asset.text) : null;
  };
  const assets: Asset[] = draft.assets.map(({ id, file, channel, others }) => ({
    id, file, channel, ...(others && { others }), metricsDigest: metricsDigest(draft.metrics),
    inputs: { positioning: layerDigest({ claims, layers }, "positioning")!, monetization: layerDigest({ claims, layers }, "monetization")! },
  }));

  const review = (lens: Review["lens"], target: string, targetDigest: string): Sealed<Review> => TEST_SEALER.seal<Review>({
    kind: "review", id: `r-${lens}-${target.replace(/[^a-z0-9]+/gu, "-")}`, lens, target, targetDigest, authorFamily: "claude",
    reviewer: { family: "gemini", model: "gemini-4-neon", run: `run-${lens}-${target}` }, at: AT, verdict: "clear", findings: [],
  });
  const reviews = [
    ...LAYER_IDS.map((layer) => review("gate", `layer:${layer}`, layerDigest({ claims, layers }, layer)!)),
    ...assets.flatMap((asset) => {
      const value = assetDigest({ claims, terms, read }, asset)!;
      return (["claims", "buyer", "competitor", "cfo"] as const).map((lens) => review(lens, `asset:${asset.id}`, versionFor(lens, value, draft.bets)));
    }),
  ];
  const records: Records = {
    layers, assets, reviews, answers: [], claims: draft.claims, metrics: draft.metrics, bets: draft.bets,
    sources: draft.sources.map((entry) => TEST_SEALER.seal(entry)),
  };
  draft.finish(records);

  const jsonl = (rows: readonly unknown[]): string => rows.map((row) => `${JSON.stringify(row)}\n`).join("");
  put("package.json", JSON.stringify(TEST_SEALER.seal(draft.meta)));
  put("claims.jsonl", jsonl(records.claims));
  if (draft.terms.length) put("terms.json", JSON.stringify({ terms: draft.terms }));
  put("sources/log.jsonl", jsonl(records.sources));
  put("metrics.json", JSON.stringify(records.metrics));
  for (const [layer, record] of Object.entries(records.layers)) put(`layers/${layer}.json`, JSON.stringify(record));
  put("bets.json", JSON.stringify(records.bets));
  put("assets/index.json", JSON.stringify({ assets: records.assets }));
  put("reviews/log.jsonl", jsonl([...records.reviews, ...records.answers]));
  appendDecision(root, { at: AT, actor: "lead", decision: "Lead with paper cards, not PotLedger", why: "Pilot studios use paper", evidence: "c-paper", result: "positioning written" });
  return root;
}
