import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { fileDigest } from "./canonical.ts";
import { below, LIST_FILE, locate, WINDOWS } from "./paths.ts";
import { promotions, readRegistry, REGISTRY_FILE, type RegistryLine } from "./registry.ts";
import type { Sealer } from "./seal.ts";
import { verifySignature } from "./signature.ts";
import type { Digest, Problem } from "./types.ts";

/**
 * The SHA-256 of files, by their path in the plugin. Only the owner's signature lets a protected file change.
 * A benchmarked one may also change when it wins against the signed version.
 * The held-out tasks are named by their files in the owner's folder. They judge a benchmark and never an approval.
 */
export type ProtectedLock = { files: Record<string, Digest>; benchmarked: Record<string, Digest>; heldout: Record<string, Digest> };

const NOT_A_PLAIN_FILE = "not a plain file";

/** The entries of `protected.json`. A trailing `/` means a whole folder. `*` stands for one folder name. */
function readList(root: string): string[] {
  const list: unknown = JSON.parse(readFileSync(join(root, LIST_FILE), "utf8"));
  const isEntry = (entry: unknown): entry is string =>
    typeof entry === "string" && entry.replace(/\/$/u, "").split("/").every((name) => /^(?:\*|(?!\.\.?$)[^\\:*]+)$/u.test(name));
  if (!Array.isArray(list) || !list.every(isEntry)) {
    throw new Error(`${LIST_FILE} must be a list of paths inside the plugin, such as "src/" or "agents/writer.md".`);
  }
  return [...new Set([LIST_FILE, ...list])];
}

function digestOf(root: string, path: string): Digest | typeof NOT_A_PLAIN_FILE | null {
  const file = join(root, path);
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return null;
  return stat.isFile() ? fileDigest(readFileSync(file)) : NOT_A_PLAIN_FILE;
}

/** Everything in a folder and its subfolders. A link is listed itself and not followed. */
const filesUnder = (root: string, folder: string): string[] =>
  readdirSync(join(root, folder), { withFileTypes: true }).flatMap((item) =>
    item.isDirectory() ? filesUnder(root, `${folder}${item.name}/`) : [`${folder}${item.name}`]);

function filesFor(root: string, entry: string): string[] {
  const [start, end] = entry.split("*/", 2);
  if (end !== undefined) {
    const isFolder = lstatSync(join(root, start!), { throwIfNoEntry: false })?.isDirectory();
    const items = isFolder ? readdirSync(join(root, start!), { withFileTypes: true }) : [];
    // A link could lead to files that nobody signed, so it is listed itself and then found not to be a plain file.
    return items.flatMap((item) => (item.isDirectory() ? filesFor(root, `${start}${item.name}/${end}`) : item.isSymbolicLink() ? [`${start}${item.name}`] : []));
  }
  const stat = lstatSync(join(root, entry), { throwIfNoEntry: false });
  if (!stat) return [];
  return entry.endsWith("/") && stat.isDirectory() ? filesUnder(root, entry) : [entry.replace(/\/$/u, "")];
}

const isListed = (list: readonly string[], path: string): boolean => {
  const same = (a: string, b: string): boolean => (WINDOWS ? a.toLowerCase() === b.toLowerCase() : a === b);
  const parts = path.split("/");
  return list.some((entry) => {
    const wanted = entry.split("/").filter(Boolean);
    const deepEnough = entry.endsWith("/") ? parts.length >= wanted.length : parts.length === wanted.length;
    return deepEnough && wanted.every((name, i) => name === "*" || same(name, parts[i]!));
  });
};

/** The skills and niche modules that are not on the list. */
const benchmarkedFiles = (root: string, list: readonly string[]): string[] =>
  ["skills/", "niches/"].filter((folder) => existsSync(join(root, folder))).flatMap((folder) => filesUnder(root, folder)).filter((path) => !isListed(list, path));

const digestsOf = (root: string, paths: readonly string[]): Record<string, Digest> => Object.fromEntries([...paths].sort().map((path) => [path, digestOf(root, path)!]));

/** The held-out tasks in the owner's private folder as they are now. */
export function heldoutTasks(home: string): Record<string, Digest> {
  const folder = join(home, "heldout");
  return digestsOf(folder, existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith(".json")) : []);
}

/** The tasks that were added, changed or removed since the owner signed them. */
export function changedTasks(home: string, signed: ProtectedLock["heldout"]): string[] {
  const now = heldoutTasks(home);
  return Object.keys({ ...signed, ...now }).filter((name) => signed[name] !== now[name]).sort();
}

/** The lock for the files as they are now. It names no folder, so it holds for every copy of the suite with the same files. */
export function lockContents(pluginRoot: string, home: string): ProtectedLock {
  const list = readList(pluginRoot);
  const found = list.map((entry) => ({ entry, files: filesFor(pluginRoot, entry) }));
  const missing = found.filter(({ files }) => files.length === 0).map(({ entry }) => entry);
  if (missing.length) {
    throw new Error(`The protected list cannot be sealed, because these entries do not exist yet: ${missing.join(", ")}. Add them, or remove them from ${LIST_FILE}.`);
  }
  const lock = {
    files: digestsOf(pluginRoot, found.flatMap((item) => item.files)), benchmarked: digestsOf(pluginRoot, benchmarkedFiles(pluginRoot, list)), heldout: heldoutTasks(home),
  };
  const odd = [...new Set(Object.values(lock).flatMap((group) => Object.keys(group).filter((path) => group[path] === NOT_A_PLAIN_FILE)))];
  if (odd.length) throw new Error(`The protected list cannot be sealed, because these are links or folders and not plain files: ${odd.join(", ")}.`);
  return lock;
}

function readLock(lockFile: string): ProtectedLock | null {
  try {
    const { files, benchmarked, heldout } = JSON.parse(readFileSync(lockFile, "utf8")) as ProtectedLock;
    return [files, benchmarked, heldout].every((group) => Object.values(group).every((digest) => typeof digest === "string")) ? { files, benchmarked, heldout } : null;
  } catch {
    return null;
  }
}

/**
 * Compares the plugin with the lock the owner signed. Show the fingerprint, so the owner can compare it with their own.
 * `sealer` tells which benchmarks were really run. `heldout` are the test tasks that the owner signed.
 */
export function checkProtected(pluginRoot: string, lockFile: string, signersFile: string, sealer: Sealer): { problems: Problem[]; fingerprint?: string; heldout?: ProtectedLock["heldout"] } {
  const problems: Problem[] = [];
  const report = (where: string, message: string): void => void problems.push({ rule: "protected-set", where, message });

  if (!existsSync(lockFile)) {
    report("lock", "The protected files are not sealed yet, so the owner must seal the list and sign it.");
    return { problems };
  }
  const signed = verifySignature({
    file: lockFile, signature: `${lockFile}.sig`, signersFile, purpose: "gtm-protected",
  });
  if (!signed.ok) {
    report("lock", signed.reason);
    return { problems };
  }
  const { fingerprint } = signed;
  const lock = readLock(lockFile);
  if (!lock) {
    report("lock", "The seal file cannot be read, so the owner must seal the list and sign it again.");
    return { problems, fingerprint };
  }
  const { heldout } = lock;

  const fix = "so undo that, or ask the owner to review it and sign the list again.";
  for (const [path, digest] of Object.entries(lock.files)) {
    const now = digestOf(pluginRoot, path);
    if (now === null) report(path, `The protected file ${path} is missing, ${fix}`);
    else if (now !== digest) report(path, `The protected file ${path} changed after the owner signed the list, ${fix}`);
  }
  let list: string[];
  try {
    list = readList(pluginRoot);
  } catch {
    // A broken list differs from the signed one, so the loop above has already named it.
    return { problems, fingerprint, heldout };
  }
  const present = new Set(list.flatMap((entry) => filesFor(pluginRoot, entry)));
  for (const path of present) if (!Object.hasOwn(lock.files, path)) report(path, `${path} is new in a protected place, ${fix}`);

  let register: RegistryLine[] = [];
  try {
    register = readRegistry(pluginRoot, sealer);
  } catch (error) {
    report(REGISTRY_FILE, `${(error as Error).message} Restore the file from its last good version.`);
  }
  for (const [path, digest] of Object.entries(lock.benchmarked)) {
    const now = digestOf(pluginRoot, path);
    const won = new Set([digest]);
    for (const { predecessor, candidate } of promotions(register, path)) if (won.has(predecessor)) won.add(candidate);
    if (now === null) report(path, `${path} is missing, ${fix}`);
    else if (!won.has(now)) report(path, `${path} changed, and no benchmark on this computer promoted that change, ${fix}`);
  }
  for (const path of benchmarkedFiles(pluginRoot, list)) {
    if (!Object.hasOwn(lock.benchmarked, path) && !present.has(path)) report(path, `${path} is new, and no signature or benchmark covers it, ${fix}`);
  }
  return { problems, fingerprint, heldout };
}

/** True for a path on the protected list, whether or not the file exists. A relative path starts at the plugin folder. */
export function isProtected(pluginRoot: string, path: string): boolean {
  const root = locate(pluginRoot);
  const rest = below(root, locate(path, root));
  return Boolean(rest) && isListed(readList(root), rest!.replaceAll(sep, "/"));
}
