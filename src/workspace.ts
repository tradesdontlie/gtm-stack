import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { CaptureDeps } from "./capture.ts";
import { loadChannelRules, readChannelRules, type ChannelRules } from "./channel-rules.ts";
import { REVIEWERS, type ReviewerConfig } from "./reviewers.ts";
import { check } from "./schema.ts";
import type { Sealer } from "./seal.ts";
import { loadPackage } from "./store.ts";
import type { Package, Problem } from "./types.ts";
import type { Context } from "./validate.ts";

/** Where one session works. Tests pass temporary folders and stand-ins. */
export type Host = {
  /** The folder the session works in. Packages are in its `launch` folder. */
  project: string;
  plugin: string;
  /** Private state: seal key, trusted signers, reviewer choice. */
  home: string;
  now: () => Date;
  sealer: Sealer;
  capture?: Partial<CaptureDeps>;
  reviewers?: Readonly<Record<string, ReviewerConfig>>;
  /** The program that writes the first version of a launch, and its arguments. */
  writer?: readonly string[];
};

export const signersFile = (host: Pick<Host, "home">): string => join(host.home, "allowed_signers");
/** In a folder of its own, away from the trusted-signer file. */
export const lockFile = (host: Host): string => join(host.home, "lock/protected.json");
export const reviewers = (host: Host): Readonly<Record<string, ReviewerConfig>> => host.reviewers ?? REVIEWERS;

/** The command a person types in their own terminal. The plugin puts nothing on the PATH. */
export const ownerCommand = (host: Host, ...args: string[]): string =>
  [`node "${join(host.plugin, "src/cli.ts")}"`, ...args, `--in "${host.project}"`].join(" ").replaceAll("\\", "/");

export type Config = {
  authorFamily: string;
  reviewers: string[];
  /** How many of them may work side by side when a package is checked. Each takes about as much memory as a browser tab. */
  atOnce: number;
  /** How to start AutoGTM on this machine, and the ledger for rehearsals. */
  autogtm?: { ledger: string; command: string[] };
};
export const CONFIG_FILE = "config.json";
const DEFAULT_CONFIG: Config = { authorFamily: "claude", reviewers: ["gemini", "claude"], atOnce: 3 };

export function readConfig(host: Host): Config {
  const file = join(host.home, CONFIG_FILE);
  return existsSync(file) ? { ...DEFAULT_CONFIG, ...(JSON.parse(readFileSync(file, "utf8")) as Partial<Config>) } : DEFAULT_CONFIG;
}

export function packageRoot(host: Host, product: string): string {
  if (check("id", product).length) throw new Error(`"${product}" cannot be a product ID. Use small letters, digits and hyphens.`);
  return join(host.project, "launch", product);
}

export const describeProblems = (problems: readonly Problem[]): string =>
  problems.map(({ rule, where, message }) => `- ${rule}, ${where}: ${message}`).join("\n");

export function openPackage(host: Host, product: string): Package {
  const root = packageRoot(host, product);
  if (!existsSync(root)) throw new Error(`There is no launch package for "${product}" in this folder. Start one with gtm_start.`);
  const { pkg, problems } = loadPackage(root);
  if (!pkg) throw new Error(`The package cannot be read. Fix these files first:\n${describeProblems(problems)}`);
  return pkg;
}

export const NO_NICHE = "none";

const nicheFile = (host: Host, id: string): string => join(host.plugin, "niches", id, "rules.json");
/** Every answer to the question for a niche. Reads no file, so that a mistake in one module does not stop the tools from starting. */
export function nicheAnswers(host: Host): string[] {
  const folder = join(host.plugin, "niches");
  return [...(existsSync(folder) ? readdirSync(folder).filter((id) => existsSync(nicheFile(host, id))).sort() : []), NO_NICHE];
}
export const nicheModules = (host: Host): Map<string, ChannelRules> =>
  new Map(nicheAnswers(host).filter((id) => id !== NO_NICHE).map((id) => [id, readChannelRules(nicheFile(host, id))]));

export function findNiche(niches: ReadonlyMap<string, ChannelRules>, id: string): ChannelRules {
  const found = niches.get(id);
  if (!found) throw new Error(`There is no niche module "${id}". Call gtm_start with one of these: ${[...niches.keys(), NO_NICHE].map((name) => `"${name}"`).join(", ")}.`);
  return found;
}

/** Channel rules for this package. The rules of its niche module count on every channel. */
function channelRules(host: Host, niches: ReadonlyMap<string, ChannelRules>, id: string): Map<string, ChannelRules> {
  const channels = loadChannelRules(join(host.plugin, "channels"));
  if (id === NO_NICHE) return channels;
  const niche = findNiche(niches, id);
  return new Map([...channels].map(([id, rules]) => [id, {
    ...rules, rules: [...rules.rules, ...niche.rules], expires: rules.expires < niche.expires ? rules.expires : niche.expires,
  }]));
}

export function context(host: Host, pkg: Package): Context {
  const niches = nicheModules(host);
  return { now: host.now(), sealer: host.sealer, channels: channelRules(host, niches, pkg.meta.niche.id), niches };
}

/** Replaces the file in one step, so a crash never leaves half of it. Two programs that save the same file do not share the half. */
export function save(root: string, path: string, text: string): void {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  const half = `${file}.${process.pid}.new`;
  writeFileSync(half, text, { flush: true });
  renameSync(half, file);
}
export const saveJson = (root: string, path: string, value: unknown): void => save(root, path, `${JSON.stringify(value, null, 2)}\n`);
