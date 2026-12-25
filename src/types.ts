import type { LayerId } from "./layers.ts";

/** ISO calendar date, `2026-12-24`. */
export type Day = string;
/** ISO instant, `2026-12-24T06:00:00.000Z`. */
export type Instant = string;
export type Digest = string;
export const UNKNOWN = "unknown";
export type Unknown = typeof UNKNOWN;

// --- Claims ---------------------------------------------------------------

type ClaimBase = {
  id: string;
  text: string;
  /** When the claim was true, as far as the source shows. */
  date: Day;
  expires: Day;
  /** Marks a statement by a customer. It must be measured and needs the signer's confirmation. */
  testimonial?: { person: string; permission: string };
};

export type MeasuredClaim = ClaimBase & {
  class: "measured";
  source: { file: string; quote: string };
};
export type InferredClaim = ClaimBase & { class: "inferred"; basis: string[]; reasoning: string };
export type HypothesizedClaim = ClaimBase & {
  class: "hypothesized";
  basis?: string[];
  test?: {
    method: string;
    kill: string;
    decideBy: Day;
    result?: { outcome: "survived" | "killed"; on: Day; evidence: string };
  };
};
export type Claim = MeasuredClaim | InferredClaim | HypothesizedClaim;
export type ClaimClass = Claim["class"];

// --- What the owner decides -----------------------------------------------

/**
 * What no evidence can show, because it is up to the owner: a price, a start date, how to cancel. An agent proposes it, and the
 * signature settles it. Copy may state it, because nothing goes out before the owner has signed.
 */
export type Term = { id: string; text: string; why: string };

// --- Sealed records -------------------------------------------------------

/** A record only our programs write. The seal shows that it was not typed in by hand. */
export type Sealed<T> = T & { seal: string };

export type SourceRecord =
  | { kind: "source"; origin: "captured"; file: string; url: string; finalUrl: string; status: number; at: Instant; sha256: Digest }
  | { kind: "source"; origin: "operator-supplied"; file: string; note: string; at: Instant; sha256: Digest };

/** A later fetch of a captured page, and the quotes that were still on it. */
export type RecheckRecord = { kind: "recheck"; file: string; at: Instant; status: number; quotesFound: string[]; quotesMissing: string[] };
export type SourceLogEntry = SourceRecord | RecheckRecord;

export type Family = string;
export type Lens = "gate" | "buyer" | "competitor" | "cfo" | "claims";
export type Finding = {
  id: string;
  severity: "blocker" | "major" | "minor";
  text: string;
  /** A claim ID, a source file, or a recomputed number. */
  proof: string;
  /** The program could not match the proof to the work. A minor finding like that is dropped instead. */
  unproven?: true;
};
export type Review = {
  kind: "review";
  id: string;
  lens: Lens;
  target: string;
  targetDigest: Digest;
  authorFamily: Family;
  reviewer: { family: Family; model: string; run: string };
  at: Instant;
  verdict: "clear" | "blocked";
  findings: Finding[];
  /** How many minor findings the program left out because they gave no proof. */
  dropped?: number;
  /** The digest of what a pass over the whole package read. The next pass compares with it. */
  pass?: Digest;
};
/** The author's reason why a finding is wrong. It stands beside the finding, and the owner decides when signing. */
export type Answer = {
  kind: "answer";
  review: string;
  finding: string;
  reason: string;
  /** A claim ID, a file of the package, or a row of the decision log. */
  evidence: string;
  at: Instant;
};
export type ReviewLogEntry = Review | Answer;

// --- Metrics, layers, assets, bets ---------------------------------------

/** Stands in for the denominator of a total, such as "40 paying studios". */
export const NO_DENOMINATOR = "none";
export type Metric = {
  id: string;
  name: string;
  role: "success" | "guardrail";
  /** A share is the part of the people or things counted, from 0 to 1. Money is in dollars. Money and counts are averages when there is a denominator, and totals when there is none. */
  unit: "share" | "money" | "count";
  numerator: string;
  denominator: string | typeof NO_DENOMINATOR;
  direction: "up" | "down";
  baseline: number | Unknown;
  target: number;
  kill: number;
  windowDays: number;
  decideOn: Day;
  readFrom: string;
  /** Where the target and the kill level come from. */
  why: string;
};
export type Metrics = { metrics: Metric[] };

export type Field = { value: string; claims: string[] } | Unknown;
export type LayerRecord = {
  layer: LayerId;
  /** Digest of each layer this one was built on, at the time it was built. */
  inputs: Partial<Record<LayerId, Digest>>;
  fields: Record<string, Field>;
};

export type Asset = {
  id: string;
  file: string;
  channel: string;
  metricsDigest: Digest;
  /** Digests of the positioning and monetization layers the asset was written from. */
  inputs: { positioning: Digest; monetization: Digest };
  /** The drafts of the same text that were not taken. They are for the record, so a review does not depend on them. */
  others?: { opens: string; why: string }[];
};

export type Range = {
  low: number;
  likely: number;
  high: number;
  claims: string[];
  /** Cost in dollars to narrow this range, when known. */
  costToLearn?: number;
};
export type Input = Range | Unknown;
export const BET_INPUTS = [
  "grossProfit", "probability", "reuse", "compute", "media",
  "weeklyDelayLoss", "weeks", "riskProbability", "riskLoss",
] as const;
export type BetInput = (typeof BET_INPUTS)[number];
export type Bet = { id: string; name: string; inputs: Record<BetInput, Input>; vetoes: string[] };
export type Bets = {
  budgetUsd: number;
  minExpectedGrossProfitUsd: number;
  bets: Bet[];
};

// --- Decisions and approval ----------------------------------------------

export type Decision = {
  at: Instant;
  actor: string;
  decision: string;
  why: string;
  evidence: string;
  result: string;
  /** Hash of the previous row's chain value and this row, so an edited row is visible. */
  chain: Digest;
};

export type Action = {
  id: string;
  type: "publish" | "outreach" | "spend";
  channel: string;
  /** What a person does, where and when. */
  what: string;
  undo: string;
  asset?: string;
  /** The heading of the message that goes out, when a file of a plan holds several. */
  part?: string;
  /** Older approvals have no day here. */
  on?: Day;
};
/** A fact that only the owner can find out, the actions that it changes, what the agents tried first, and what happens without it. Older approvals name no actions. */
export type Question = { ask: string; by: Day; tried: string; why: string; otherwise: string; changes?: string[] };
/** What the plan takes as true although nobody has confirmed it, and the day on which somebody looks. */
export type Assumption = { id: string; assume: string; because: string; on: Day; how: string; otherwise: string };
/** One line of the plan, for the owner. Its claims are marked like those in the reasons. */
export type Step = { on: Day; what: string; hours: number; stopIf?: string };

export type Approval = {
  kind: "launch" | "test";
  product: string;
  packageDigest: Digest;
  actions: Action[];
  spendCapUsd: number;
  /** When the program wrote this. The package had to be in order then, with its pages freshly checked. */
  prepared: Instant;
  expires: Instant;
  /** The chain value of the last row in the decision log, so that a row lost later shows. */
  log: Digest;
  /** The one guess a test approval may settle. */
  settles?: string;
  /** The case for signing. Its claims are marked like those in an asset. */
  why: { reason: string; objection: string; rejected: string };
  questions: Question[];
  /** Everything else that is open. Older approvals have no such list. */
  assumptions?: Assumption[];
  /** What people do and on which day, from the first preparation to the last decision, with the hours it takes them. */
  steps: Step[];
  /** SHA-256 of the brief, so a signature covers what the person read. The brief names the digest of the record behind it. */
  brief: Digest;
};

export type PackageMeta = {
  schema: 1;
  product: string;
  title: string;
  niche: { id: string; version: string };
  created: Day;
};

export type Package = {
  root: string;
  /** Without a seal it was not written by `gtm_start`. */
  meta: PackageMeta & { seal?: string };
  claims: Map<string, Claim>;
  terms: Map<string, Term>;
  sources: Sealed<SourceLogEntry>[];
  metrics: Metrics | null;
  layers: Partial<Record<LayerId, LayerRecord>>;
  bets: Bets | null;
  assets: Asset[];
  reviews: Sealed<Review>[];
  answers: Sealed<Answer>[];
  decisions: Decision[];
  /** Every file in the folder. */
  files: readonly string[];
  /** Reads a file inside the package, or null when it is missing. */
  read(relativePath: string): Uint8Array | null;
};

// --- Validation -----------------------------------------------------------

export type Problem = { rule: string; where: string; message: string };
export type GateResult = "pass" | "pass-with-assumptions" | "fail" | "stale" | "not-started";
