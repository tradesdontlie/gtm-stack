import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { parse, type Schema } from "../../src/schema.ts";
import type { Severity } from "../kernel/job.ts";

/** Names one place: a voice, a channel or a style. */
export type Permit = { voice?: string; channel?: string; style?: string; max: number; attitude?: boolean; why: string };
type Base = {
  id: string; name: string; definition: string; example: string; counterexample: string; permitted: Permit[];
  severity: Severity; status: "active" | "retired"; version: string; source: string;
};
export type Generative = Base & { half: "generative"; kind: string; use: string };
export type Detect = { type: "regex"; pattern: string } | { type: "rule"; name: "triad" } | { type: "reader" };
export type Diagnostic = Base & {
  half: "diagnostic"; kind: "slop pattern" | "cliche" | "hollow intensifier" | "formulaic structure" | "unsupported claim type"; detect: Detect; blocks: boolean; fix: string;
};

const FOLDER = import.meta.dirname;
const SCHEMA = JSON.parse(readFileSync(join(FOLDER, "schema.json"), "utf8")) as Record<string, Schema>;
/** The schema checker knows only the references of the launch package, so ours are filled in first. */
const filled = (schema: Schema): Schema =>
  JSON.parse(JSON.stringify(schema), (_, value: Schema) => (value?.$ref ? SCHEMA[value.$ref] : value)) as Schema;

export function readEntry<T extends Generative | Diagnostic>(half: T["half"], text: string, where: string): T {
  const entry = parse<T>(text, filled(SCHEMA[half]!), where);
  for (const permit of entry.permitted) {
    if ([permit.voice, permit.channel, permit.style].filter(Boolean).length !== 1) throw new Error(`${where}: a permit names one voice, one channel or one style.`);
  }
  if (entry.half === "diagnostic" && entry.detect.type === "regex") new RegExp(entry.detect.pattern, "giu");
  return entry;
}

function load<T extends Generative | Diagnostic>(half: T["half"], folder: string): T[] {
  return readdirSync(join(folder, half)).filter((name) => name.endsWith(".json")).sort().map((name) => {
    const entry = readEntry<T>(half, readFileSync(join(folder, half, name), "utf8"), name);
    if (entry.id !== basename(name, ".json")) throw new Error(`${name} holds the entry "${entry.id}".`);
    return entry;
  }).filter(({ status }) => status === "active");
}

/** Two loaders with two types. What builds a writer's prompt takes the first and cannot take the second. */
export const generative = (folder = FOLDER): Generative[] => load<Generative>("generative", folder);
export const diagnostic = (folder = FOLDER): Diagnostic[] => load<Diagnostic>("diagnostic", folder);

/** Where a text is used. The second voice lends only humor and attitude. */
export type Setting = { voice?: string | undefined; second?: string | undefined; channel?: string | undefined; style?: string | undefined };
/** How often the setting allows an entry in one text. */
export const allowance = ({ permitted }: Pick<Base, "permitted">, { voice, second, channel, style }: Setting): number =>
  Math.max(0, ...permitted.filter((permit) =>
    (permit.voice !== undefined && (permit.voice === voice || (permit.voice === second && permit.attitude)))
    || (permit.channel !== undefined && permit.channel === channel) || (permit.style !== undefined && permit.style === style)).map(({ max }) => max));

/** The devices and exemplars that fit the voice of the job. */
export const devicesFor = (entries: readonly Generative[], setting: Setting): Generative[] =>
  entries.filter((entry) => !entry.permitted.length || allowance(entry, setting) > 0);
