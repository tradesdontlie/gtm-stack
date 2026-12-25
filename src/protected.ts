import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { fileDigest } from "./canonical.ts";
import { below, LIST_FILE, locate, WINDOWS } from "./paths.ts";
import { promotions, readRegistry, REGISTRY_FILE, type RegistryLine } from "./registry.ts";
import type { Sealer } from "./seal.ts";
import type { Digest, Sealed } from "./types.ts";

/**
 * The SHA-256 of files, by their path in the plugin, as they were when the owner last said yes. The owner hears of every change since then.
 * A benchmarked file may also change when it wins against the version from then.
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
    // A link could lead to files outside the plugin, so it is listed itself and then found not to be a plain file.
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

/** The tasks that were added, changed or removed since the owner put them there. */
export function changedTasks(home: string, known: ProtectedLock["heldout"]): string[] {
  const now = heldoutTasks(home);
  return Object.keys({ ...known, ...now }).filter((name) => known[name] !== now[name]).sort();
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

/** The lock that this program wrote, or null when there is none that it can trust. */
export function readLock(lockFile: string, sealer: Sealer): ProtectedLock | null {
  try {
    const { seal, ...lock } = JSON.parse(readFileSync(lockFile, "utf8")) as Sealed<ProtectedLock>;
    return sealer.valid({ ...lock, seal }) ? lock : null;
  } catch {
    return null;
  }
}

/** Every file that is not as the lock knows it, each with what happened. `sealer` tells which benchmarks were really run. */
export function changesSince(pluginRoot: string, lock: ProtectedLock, sealer: Sealer): string[] {
  const changes: string[] = [];
  const compare = (path: string, known: ReadonlySet<string>): void => {
    const now = digestOf(pluginRoot, path);
    if (now === null) changes.push(`${path} is missing`);
    else if (!known.has(now)) changes.push(`${path} changed`);
  };
  for (const [path, digest] of Object.entries(lock.files)) compare(path, new Set([digest]));
  let list: string[];
  try {
    list = readList(pluginRoot);
  } catch {
    // A broken list differs from the known one, so the loop above has already named it.
    return changes;
  }
  const present = new Set(list.flatMap((entry) => filesFor(pluginRoot, entry)));
  for (const path of present) if (!Object.hasOwn(lock.files, path)) changes.push(`${path} is new`);

  let register: RegistryLine[] = [];
  try {
    register = readRegistry(pluginRoot, sealer);
  } catch (error) {
    changes.push(`${REGISTRY_FILE} cannot be read: ${(error as Error).message}`);
  }
  for (const [path, digest] of Object.entries(lock.benchmarked)) {
    const won = new Set([digest]);
    for (const { predecessor, candidate } of promotions(register, path)) if (won.has(predecessor)) won.add(candidate);
    compare(path, won);
  }
  for (const path of benchmarkedFiles(pluginRoot, list)) if (!Object.hasOwn(lock.benchmarked, path) && !present.has(path)) changes.push(`${path} is new`);
  return changes;
}

/** True for a path on the protected list, whether or not the file exists. A relative path starts at the plugin folder. */
export function isProtected(pluginRoot: string, path: string): boolean {
  const root = locate(pluginRoot);
  const rest = below(root, locate(path, root));
  return Boolean(rest) && isListed(readList(root), rest!.replaceAll(sep, "/"));
}
