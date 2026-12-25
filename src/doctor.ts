import { existsSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";
import { checkProtected } from "./protected.ts";
import { findSshKeygen } from "./signature.ts";
import { lockFile, ownerCommand, readConfig, reviewers, signersFile, type Host } from "./workspace.ts";

export type Health = {
  ready: boolean;
  /** How the owner starts a command. The plugin puts nothing on the PATH. */
  ownerCommands: string;
  checks: { name: string; ok: boolean; found: string; fix?: string }[];
};

export const onPath = (program: string): boolean => {
  if (isAbsolute(program)) return existsSync(program);
  const names = process.platform === "win32" ? [`${program}.exe`, `${program}.cmd`, program] : [program];
  return (process.env["PATH"] ?? "").split(delimiter).some((folder) => folder && names.some((name) => existsSync(join(folder, name))));
};

/** What this machine has and lacks. Reads only. */
export function doctor(host: Host): Health {
  const checks: Health["checks"] = [];
  const add = (name: string, ok: boolean, found: string, fix: string): void => void checks.push({ name, ok, found, ...(!ok && { fix }) });

  const [major = 0, minor = 0] = process.versions.node.split(".").map(Number);
  add("Node", major > 22 || (major === 22 && minor >= 18), process.versions.node, "Install Node 22.18 or newer.");
  const keygen = findSshKeygen();
  add("ssh-keygen", Boolean(keygen), keygen ?? "not found", "Install OpenSSH.");

  const { authorFamily, reviewers: wanted } = readConfig(host);
  const installed = wanted.filter((name) => reviewers(host)[name] && onPath(reviewers(host)[name]!.command[0]!));
  const independent = installed.some((name) => reviewers(host)[name]!.family !== authorFamily);
  add("Reviewer from another vendor", independent, installed.join(", ") || "none installed",
    "Install the command-line program of another model vendor. Without it, every review is marked as weaker in the brief.");

  add("Owner's key", existsSync(signersFile(host)), existsSync(signersFile(host)) ? signersFile(host) : "no trusted-signer file",
    `The owner makes the key and signs with it in their own terminal: ${ownerCommand(host, "setup")}`);
  const { problems, fingerprint } = checkProtected(host.plugin, lockFile(host), signersFile(host), host.sealer);
  add("Protected list", problems.length === 0, problems.length ? problems.map((p) => p.message).join(" ") : `signed by ${fingerprint}`,
    `If the owner signed newer files in another copy of the plugin, install the plugin again from there. Otherwise the owner sees what changed and signs the list: ${ownerCommand(host, "setup")}`);
  return { ready: checks.every((check) => check.ok), ownerCommands: ownerCommand(host, "<command>"), checks };
}
