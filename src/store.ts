import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { parseAsset } from "./asset-text.ts";
import { digest, sha256 } from "./canonical.ts";
import { LAYER_IDS, type LayerId } from "./layers.ts";
import { LEDGER_FILE, parseLedger } from "./ledger.ts";
import { check } from "./schema.ts";
import { normalize } from "./text.ts";
import type {
  Asset, Bets, Claim, Decision, LayerRecord, Metrics, Package, PackageMeta, Problem, ReviewLogEntry, Sealed, SourceLogEntry, Term,
} from "./types.ts";

/** Each approval is a file named after its own content, so a signature is always for the text that was read. */
export const APPROVALS_FOLDER = "approvals";
export const BRIEF_FILE = "brief.md";
/** What stands behind the brief, for looking things up. The brief names its digest. */
export const RECORD_FILE = "record.md";
export const REVIEWS_FILE = "reviews/log.jsonl";
/** What each pass over the whole package read, in files named after their own content. */
export const PASSES_FOLDER = "reviews/passes";
/** What happened after the launch, with its own sources. No approval signs this folder. */
export const RESULTS_FOLDER = "results";
/** What an agent wrote freely: a brief, the texts for buyers, and the sums with their sources. `check.json` holds what the check of it found. */
export const PLAN_FOLDER = "plan";
/** What else its writer made for the owner, such as a script or a table. Nobody checks it, no action can name it, and the owner's page says so. */
export const EXTRAS_FOLDER = "extras";
export const CHECK_FILE = "check.json";

/** The bytes of a file in this folder, or null when there is none. A link that leads out of the folder counts as none. */
export function readInside(root: string, path: string): Uint8Array | null {
  try {
    const real = realpathSync(join(root, path));
    const base = realpathSync(root);
    if (!real.startsWith(base + sep) || !statSync(real).isFile()) return null;
    return readFileSync(real);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/**
 * Loads a launch package. Every file is checked against its schema here, so the rules can trust the types.
 * `pkg` is null when any file is malformed.
 */
export function loadPackage(root: string): { pkg: Package | null; problems: Problem[] } {
  const problems: Problem[] = [];
  const bad = (where: string, message: string): void => void problems.push({ rule: "schema", where, message });
  const read = (path: string): Uint8Array | null => readInside(root, path);
  const text = (path: string): string | null => {
    const bytes = read(path);
    return bytes && new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  };

  function json<T>(path: string, schema: string): T | null {
    const source = text(path);
    if (source === null) return null;
    return parse<T>(source, path, schema);
  }
  function parse<T>(source: string, where: string, schema: string): T | null {
    let value: unknown;
    try {
      value = JSON.parse(source);
    } catch (error) {
      bad(where, `not valid JSON: ${(error as Error).message}`);
      return null;
    }
    const errors = check(schema, value, where);
    for (const message of errors) bad(where, message);
    return errors.length ? null : (value as T);
  }
  const lines = <T>(path: string, schema: string): T[] =>
    (text(path) ?? "").split(/\r?\n/u).flatMap((line, i) => {
      if (!line.trim()) return [];
      const parsed = parse<T>(line, `${path}:${i + 1}`, schema);
      return parsed === null ? [] : [parsed];
    });

  const meta = json<PackageMeta>("package.json", "package");
  if (!meta && !problems.length) bad("package.json", "missing");

  const claims = new Map<string, Claim>();
  for (const claim of lines<Claim>("claims.jsonl", "claim")) {
    if (claims.has(claim.id)) bad("claims.jsonl", `claim "${claim.id}" is listed twice`);
    claims.set(claim.id, claim);
  }

  const terms = new Map<string, Term>();
  for (const term of json<{ terms: Term[] }>("terms.json", "terms")?.terms ?? []) {
    if (terms.has(term.id)) bad("terms.json", `decision "${term.id}" is listed twice`);
    terms.set(term.id, term);
  }

  const layers: Partial<Record<LayerId, LayerRecord>> = {};
  for (const id of LAYER_IDS) {
    const record = json<LayerRecord>(`layers/${id}.json`, "layer");
    if (!record) continue;
    if (record.layer !== id) bad(`layers/${id}.json`, `holds layer "${record.layer}"`);
    layers[id] = record;
  }

  const assets = json<{ assets: Asset[] }>("assets/index.json", "assets")?.assets ?? [];
  for (const [i, asset] of assets.entries()) {
    if (assets.findIndex((other) => other.id === asset.id) !== i) bad("assets/index.json", `asset "${asset.id}" is listed twice`);
  }

  let decisions: Decision[] = [];
  try {
    decisions = parseLedger(text(LEDGER_FILE) ?? "");
  } catch (error) {
    bad(LEDGER_FILE, (error as Error).message);
  }

  const reviewLog = lines<Sealed<ReviewLogEntry>>(REVIEWS_FILE, "reviewLogEntry");
  const loaded = {
    root, claims, terms, layers, assets, decisions, read, files: existsSync(root) ? filesUnder(root) : [],
    sources: lines<Sealed<SourceLogEntry>>("sources/log.jsonl", "sourceLogEntry"),
    metrics: json<Metrics>("metrics.json", "metrics"),
    bets: json<Bets>("bets.json", "bets"),
    reviews: reviewLog.filter((entry) => entry.kind === "review"),
    answers: reviewLog.filter((entry) => entry.kind === "answer"),
  };
  return { pkg: meta && !problems.length ? { ...loaded, meta } : null, problems };
}

/** A claim and everything it is derived from. A missing or circular basis is left to the claim rules. */
export function withBasis(claims: ReadonlyMap<string, Claim>, ids: readonly string[]): Claim[] {
  const seen = new Map<string, Claim>();
  const visit = (id: string): void => {
    const claim = claims.get(id);
    if (!claim || seen.has(id)) return;
    seen.set(id, claim);
    if (claim.class !== "measured") (claim.basis ?? []).forEach(visit);
  };
  ids.forEach(visit);
  return [...seen.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}

export const citedBy = (record: LayerRecord): string[] =>
  [...new Set(Object.values(record.fields).flatMap((field) => (field === "unknown" ? [] : field.claims)))];

/** The same data without what no reader would notice: spaces, the kind of quotes and dashes, the letter case of a file name, the order of IDs. */
function plain(value: unknown, key = ""): unknown {
  if (typeof value === "string") return key === "file" ? normalize(value).toLowerCase() : normalize(value);
  if (value === null || typeof value !== "object") return value;
  if (!Array.isArray(value)) return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, plain(item, name)]));
  const items = value.map((item) => plain(item));
  return items.every((item) => typeof item === "string") ? items.sort() : items;
}

/** One version of the work. A verdict stands for it, so a change that nobody would notice must not make a new one. */
export const versionOf = (work: object): string => digest(plain(work));

/** Covers the record and every claim under it, so a changed claim makes later layers stale. */
export function layerDigest(pkg: Pick<Package, "claims" | "layers">, id: LayerId): string | null {
  const record = pkg.layers[id];
  return record ? versionOf({ record, claims: withBasis(pkg.claims, citedBy(record)) }) : null;
}

/** Without the reasons: explaining a level better changes nothing for the texts. */
export const metricsDigest = ({ metrics }: Metrics): string => versionOf(metrics.map(({ why: _, ...levels }) => levels));

/** Covers the asset's text, its channel, what it was written from, and the claims and decisions it cites. Its own name is left out, so a copy is the same work. */
export function assetDigest(pkg: Pick<Package, "claims" | "terms" | "read">, { file, channel, metricsDigest: metrics, inputs }: Asset): string | null {
  const bytes = pkg.read(`assets/${file}`);
  if (!bytes) return null;
  const text = new TextDecoder().decode(bytes);
  const cited = parseAsset(text);
  const terms = cited.terms.flatMap((id) => pkg.terms.get(id) ?? []);
  return versionOf({ channel, metrics, inputs, text, claims: withBasis(pkg.claims, cited.claims), ...(terms.length && { terms }) });
}

function filesUnder(root: string, folder = root): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    return entry.isDirectory() ? filesUnder(root, path) : [relative(root, path).split(sep).join("/")];
  });
}

/** Files that system programs leave behind by themselves. */
const LITTER = /(?:^|\/)(?:\.DS_Store|Thumbs\.db|desktop\.ini)$/u;
const outsideApproval = (path: string): boolean =>
  path === BRIEF_FILE || path === RECORD_FILE || path === LEDGER_FILE || LITTER.test(path) || [APPROVALS_FOLDER, RESULTS_FOLDER].some((folder) => path.startsWith(`${folder}/`));

/** Files that no record names. Nothing checked them, and the brief would not show them. */
export function unlistedFiles({ files, assets, sources, reviews }: Pick<Package, "files" | "assets" | "sources" | "reviews">): string[] {
  const listed = new Set([
    "package.json", CHECK_FILE, "claims.jsonl", "terms.json", "metrics.json", "bets.json", "assets/index.json", "sources/log.jsonl", REVIEWS_FILE,
    ...LAYER_IDS.map((id) => `layers/${id}.json`), ...assets.map(({ file }) => `assets/${file}`), ...sources.map(({ file }) => file),
    ...reviews.flatMap(({ pass }) => (pass ? [`${PASSES_FOLDER}/${pass}.json`] : [])),
  ]);
  const free = files.some((path) => path.startsWith(`${PLAN_FOLDER}/`)) ? [PLAN_FOLDER, EXTRAS_FOLDER] : [];
  return files.filter((path) => !listed.has(path) && !free.some((folder) => path.startsWith(`${folder}/`)) && !outsideApproval(path));
}

/** Copies a plan with its evidence, reviews and decision log, but without what belongs to the old approval. `package.json` is left to the caller, who writes it last. */
export function copyPlan(from: string, to: string): void {
  for (const path of filesUnder(from).filter((path) => path === LEDGER_FILE || !(outsideApproval(path) || path === "package.json"))) {
    const bytes = readInside(from, path);
    if (!bytes) throw new Error(`${path} cannot be copied, because it is a link that leads out of the package. Replace it with a file.`);
    mkdirSync(dirname(join(to, path)), { recursive: true });
    writeFileSync(join(to, path), bytes);
  }
}

/**
 * What an approval signs: every file except the approvals, the brief, the decision log and the results.
 * The brief is made from the approval, which holds its digest. The log and the results must stay open after the approval.
 * The log's own chain protects it, and each result carries a seal.
 */
export function packageDigest(root: string): string {
  const files = filesUnder(root).filter((path) => !outsideApproval(path)).sort();
  return digest(files.map((path) => [path, sha256(readFileSync(join(root, path)))]));
}
