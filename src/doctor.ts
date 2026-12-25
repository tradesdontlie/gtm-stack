import { existsSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";
import { changedChecks } from "./owner.ts";
import { ownerCommand, readConfig, reviewers, type Host } from "./workspace.ts";

export type Health = {
  ready: boolean;
  /** How to start a command. The plugin puts nothing on the PATH. */
  commands: string;
  checks: { name: string; ok: boolean; found: string; fix?: string }[];
};

export const onPath = (program: string): boolean => {
  if (isAbsolute(program)) return existsSync(program);
  const names = process.platform === "win32" ? [`${program}.exe`, `${program}.cmd`, program] : [program];
  return (process.env["PATH"] ?? "").split(delimiter).some((folder) => folder && names.some((name) => existsSync(join(folder, name))));
};

/** What this machine has and lacks. */
export function doctor(host: Host): Health {
  const checks: Health["checks"] = [];
  const add = (name: string, ok: boolean, found: string, fix: string): void => void checks.push({ name, ok, found, ...(!ok && { fix }) });

  const [major = 0, minor = 0] = process.versions.node.split(".").map(Number);
  add("Node", major > 22 || (major === 22 && minor >= 18), process.versions.node, "Install Node 22.18 or newer.");

  const { authorFamily, reviewers: wanted } = readConfig(host);
  const installed = wanted.filter((name) => reviewers(host)[name] && onPath(reviewers(host)[name]!.command[0]!));
  const independent = installed.some((name) => reviewers(host)[name]!.family !== authorFamily);
  add("Reviewer from another vendor", independent, installed.join(", ") || "none installed",
    "Install the command-line program of another model vendor. Without it, every review is marked as weaker in the brief.");

  const changed = changedChecks(host);
  // A change is no fault. Right after an update every file counts as one.
  add("Checks", true, changed.length ? `${changed.length} files that check the work changed since the owner last said yes, which is normal after an update: ${changed.slice(0, 5).join(", ")}${changed.length > 5 ? " and more" : ""}` : "unchanged since the owner last said yes", "");
  return { ready: checks.every((check) => check.ok), commands: ownerCommand(host, "<command>"), checks };
}
