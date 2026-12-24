import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { approvalState } from "./approval.ts";
import { supply } from "./capture.ts";
import type { LayerId } from "./layers.ts";
import { SIMULATION } from "./outcomes.ts";
import { RESULTS_FOLDER } from "./store.ts";
import { UNKNOWN, type Approval, type Package } from "./types.ts";
import { CONFIG_FILE, openPackage, readConfig, saveJson, type Host } from "./workspace.ts";

// AutoGTM keeps the record of what happens after an approval. Version 1 only rehearses: it never opens a live ledger.

/** Runs AutoGTM once and returns what it printed. A test passes its own. */
export type Run = (args: string[], input?: string) => string;

/** The only commands that are ever sent. A command that AutoGTM adds later is refused until it is listed here. */
const ALLOWED = ["create", "status", "outcomes"] as const;
type Allowed = (typeof ALLOWED)[number];

/** Written out in full, because AutoGTM allows 10 sends when they are left out. */
const NOTHING_ALLOWED = { turns: 0, sends: 0, perTask: 0, daily: 0, monthly: 0, armed: false } as const;

/** Our channels, as AutoGTM calls them. It knows no page of your own and no shop, so those go to the nearest name. */
const CHANNELS: Readonly<Record<string, string>> = {
  email: "email", instagram: "instagram", "landing-page": "seo", linkedin: "linkedin", reddit: "reddit",
  tiktok: "tiktok", whop: "directory", x: "x", youtube: "youtube",
};

export const projectChannels = (channels: readonly string[]): string[] => [...new Set(channels.map((channel) => {
  const name = Object.hasOwn(CHANNELS, channel) ? CHANNELS[channel] : undefined;
  if (!name) throw new Error(`AutoGTM has no channel for "${channel}".`);
  return name;
}))];

/** The longest name AutoGTM takes. */
const LABEL = 320;

const answer = (pkg: Package, layer: LayerId, field: string): string => {
  const given = pkg.layers[layer]?.fields[field];
  return given && given !== UNKNOWN ? given.value : UNKNOWN;
};

/** The approved plan in AutoGTM's own words. Claim classes, scores and approvals have no place there and stay in the package. */
function projectFile(pkg: Package, approval: Approval, site: string): object {
  const pages = pkg.sources.flatMap((entry) => (entry.kind === "source" && entry.origin === "captured" ? [entry.url] : []));
  return {
    brief: {
      id: pkg.meta.product, name: pkg.meta.title.slice(0, LABEL), url: site,
      description: answer(pkg, "positioning", "value"), audience: answer(pkg, "icp", "buyer"),
      goals: (pkg.metrics?.metrics ?? []).filter(({ role }) => role === "success").map(({ name, target, decideOn }) => `${name}: ${target} by ${decideOn}`),
      markets: ["Not set in the launch package"], channels: projectChannels(approval.actions.map(({ channel }) => channel)),
      evidence: [...new Set(pages)], exclusions: [answer(pkg, "icp", "excluded")],
    },
    limits: NOTHING_ALLOWED,
  };
}

function start(host: Host): Run {
  const config = readConfig(host).autogtm;
  if (!config) throw new Error("AutoGTM is not set up. Run: autogtm setup <ledger file> -- <command that starts it>");
  const [program, ...before] = config.command as [string, ...string[]];
  return (args, input) => {
    const { status, stdout, stderr, error } = spawnSync(program, [...before, "--db", config.ledger, ...args], { input: input ?? "", encoding: "utf8", timeout: 120_000, maxBuffer: 64 * 1024 * 1024, windowsHide: true });
    if (error || status !== 0) throw new Error(`AutoGTM did not finish: ${(error?.message ?? (stderr.trim() || stdout.trim())).slice(0, 600)}`);
    return stdout;
  };
}

/** Sends one allowed command and refuses an answer that does not come from a rehearsal. */
function ask(run: Run, command: Allowed, product: string, input?: string): Record<string, any> {
  const printed = command === "create" ? run([command, "-"], input) : run([command, product]);
  let answered: Record<string, any>;
  try {
    answered = JSON.parse(printed);
  } catch {
    throw new Error(`AutoGTM did not answer with JSON: ${printed.trim().slice(0, 200)}`);
  }
  if (command !== "create" && answered.simulated !== true) throw new Error("AutoGTM did not say that this ledger is a simulation, so nothing was read from it.");
  return answered;
}

function limitsStayZero(limits: Record<string, unknown> | undefined): void {
  const open = Object.entries(NOTHING_ALLOWED).filter(([name, value]) => limits?.[name] !== value).map(([name]) => name);
  if (open.length) throw new Error(`AutoGTM did not keep these limits at zero: ${open.join(", ")}.`);
}

/** Adds the approved package to the rehearsal ledger, with every limit at zero. */
function create(host: Host, pkg: Package, run: Run, site = ""): string {
  const address = URL.parse(site);
  if (address?.protocol !== "https:" || address.username) throw new Error("Give the product's own web address after its name, starting with https://. AutoGTM ties its brand rules to it.");
  const { state, approval } = approvalState(host, pkg);
  if (state !== "signed and valid" || !approval) throw new Error(`Only an approved package goes to AutoGTM. This one is: ${state}.`);
  const made = ask(run, "create", pkg.meta.product, JSON.stringify(projectFile(pkg, approval, site)));
  limitsStayZero(made.product?.limits);
  return `Added "${pkg.meta.product}" to the rehearsal ledger. Nothing can be sent or spent: every limit is zero.`;
}

function status(pkg: Package, run: Run): string {
  const { settings, audiences = [] } = ask(run, "status", pkg.meta.product);
  const delivered = audiences.reduce((sum: number, row: { delivered?: number }) => sum + (row.delivered ?? 0), 0);
  return [`Rehearsal of "${pkg.meta.product}". ${delivered} delivered in the simulation.`, `Limits: ${JSON.stringify(settings?.limits)}`].join("\n");
}

/** Saves what the rehearsal counted as a sealed source of the package, marked so that it can never count as a market result. */
function outcomes(host: Host, pkg: Package, run: Run): string {
  const { totals, asOf } = ask(run, "outcomes", pkg.meta.product);
  const counted = Object.entries((totals?.events ?? {}) as Record<string, number>).filter(([, count]) => count > 0);
  if (!counted.length) return "The rehearsal has no outcomes yet, so nothing was saved.";
  const day = new Date(asOf).toISOString();
  const lines = counted.map(([event, count]) => `${event}: ${count} from ${totals.delivered} delivered`);
  const folder = mkdtempSync(join(tmpdir(), "gtm-autogtm-"));
  try {
    const file = join(folder, "report.txt");
    writeFileSync(file, `${SIMULATION}. Product ${pkg.meta.product}. Read ${day}. No real buyer did any of this.\n\n${lines.join("\n")}\n`);
    const results = join(pkg.root, RESULTS_FOLDER);
    mkdirSync(results, { recursive: true });
    const record = supply(results, file, `autogtm-${day.slice(0, 19).replace(/[^0-9]/gu, "-").toLowerCase()}`, `${SIMULATION}, read by gtm autogtm`, host);
    return [`Saved ${record.file}:`, ...lines.map((line) => `  ${line}`), "Record one with gtm_outcome and the evidence \"simulated\"."].join("\n");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** Keeps how AutoGTM starts on this machine, and which ledger is for rehearsals. */
export function setUp(host: Host, [ledger, ...command]: string[]): string {
  if (!ledger || !command.length) throw new Error("Give the ledger file, then two dashes, then the command that starts AutoGTM.");
  if (command.includes("--live")) throw new Error("Version 1 only rehearses, so the command cannot hold --live.");
  saveJson(host.home, CONFIG_FILE, { ...readConfig(host), autogtm: { ledger, command } });
  return `AutoGTM starts with: ${command.join(" ")}\nIts rehearsal ledger is ${ledger}.`;
}

export function autogtm(host: Host, [command = "", product = "", site]: string[], run?: Run): string {
  if (!(ALLOWED as readonly string[]).includes(command)) throw new Error(`"${command}" is not sent to AutoGTM. Only these are: ${ALLOWED.join(", ")}.`);
  if (!product) throw new Error("Say which product.");
  const pkg = openPackage(host, product);
  const send = run ?? start(host);
  if (command === "create") return create(host, pkg, send, site);
  return command === "status" ? status(pkg, send) : outcomes(host, pkg, send);
}
