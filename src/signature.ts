import { spawnSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { delimiter, dirname, isAbsolute, join, resolve } from "node:path";
import { shortDigest } from "./canonical.ts";
import { below, locate, WINDOWS } from "./paths.ts";
import { gtmHome } from "./seal.ts";

export type Purpose = "gtm-approval" | "gtm-protected" | "gtm-result";
/**
 * What ssh-keygen signs besides the file. It names the exact content, so a signing command that a person has on screen
 * makes a useless signature when the file was exchanged after they read it.
 */
const namespace = (purpose: Purpose, content: string): string => `${purpose}-${content}`;
export type SignatureCheck = { ok: true; fingerprint: string; signersFile: string } | { ok: false; reason: string };

const PLUGIN_ROOT = resolve(import.meta.dirname, "..");
const isFile = (path: string): boolean => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;

export function findSshKeygen(): string | undefined {
  const { PATH = "", SystemRoot = "C:/Windows", ProgramFiles = "C:/Program Files" } = process.env;
  const usual = WINDOWS ? [join(SystemRoot, "System32/OpenSSH"), join(ProgramFiles, "Git/usr/bin")] : ["/usr/bin"];
  // Relative entries are skipped, so a file in the current folder cannot pose as ssh-keygen.
  return [...PATH.split(delimiter).filter(isAbsolute), ...usual]
    .map((folder) => join(folder, WINDOWS ? "ssh-keygen.exe" : "ssh-keygen"))
    .find(isFile);
}

/**
 * Checks a signature against the owner's trusted-signer file. Anyone who can replace that file can pass this check,
 * so callers must show the fingerprint for the owner to compare with their own.
 */
export function verifySignature(input: {
  file: string;
  signature: string;
  signersFile: string;
  purpose: Purpose;
}): SignatureCheck {
  const { file, signature, signersFile, purpose } = input;
  const refuse = (reason: string): SignatureCheck => ({ ok: false, reason });
  const signers = locate(signersFile);

  if (!isFile(file)) return refuse(`There is nothing to check, because ${file} is missing.`);
  if ([dirname(resolve(file)), PLUGIN_ROOT].some((folder) => below(locate(folder), signers) !== null)) {
    return refuse(`The trusted-signer file ${signersFile} is in a folder that agents can change, so keep it in ${gtmHome()} instead.`);
  }
  if (!isFile(signers)) {
    return refuse(`The trusted-signer file ${signersFile} is missing, so create it by hand with the word "approver" and your public key on one line.`);
  }
  const trusted = readFileSync(signers, "utf8");
  // PowerShell's `>` adds a byte-order mark, which ssh-keygen reads as part of the name "approver".
  if (/^\uFEFF|\0/u.test(trusted)) {
    return refuse(`The trusted-signer file ${signersFile} has a text format that ssh-keygen cannot read, so save it as UTF-8 without a byte-order mark.`);
  }
  if (!/^\s*[^#\s]/mu.test(trusted)) {
    return refuse(`The trusted-signer file ${signersFile} names no key, so add the word "approver" and your public key on one line.`);
  }
  if (!isFile(signature)) return refuse(`${file} is not signed yet, because ${signature} is missing.`);
  const program = findSshKeygen();
  if (!program) return refuse("The program ssh-keygen was not found, so install OpenSSH and check again.");

  const bytes = readFileSync(file);
  const args = ["-Y", "verify", "-f", signers, "-I", "approver", "-n", namespace(purpose, shortDigest(bytes)), "-s", resolve(signature)];
  const run = spawnSync(program, args, { input: bytes, encoding: "utf8", windowsHide: true });
  if (run.status === null) return refuse(`${program} could not run, so repair OpenSSH and check again.`);
  const fingerprint = /\bkey (SHA256:\S+)\s*$/u.exec(run.stdout)?.[1];
  if (run.status !== 0 || !fingerprint) {
    return refuse(
      `The signature does not match, because ${file} changed after it was signed, was signed for another purpose, ` +
      `or was signed with a key that is not in ${signersFile}, so review the file and sign it again.`,
    );
  }
  return { ok: true, fingerprint, signersFile };
}

/** The owner's private key, protected by a passphrase that no program knows. */
export const keyFile = (): string => join(gtmHome(), "approver_key");

/** Refuses a path that is not safe to print in a command. These characters act inside double quotes in at least one of cmd, PowerShell and bash. */
export function mustBeTypable(path: string): void {
  if (/[$`"%!\p{Cc}\u201C-\u201F]/u.test(path)) {
    throw new Error(`The path ${path} contains a character that a terminal could run as a command. Rename the folder and try again.`);
  }
}

/** The command for the person to run in their own terminal. It asks for the passphrase of their key. `content` is the short digest of what they read. */
export function signCommand(file: string, purpose: Purpose, content: string): string {
  const quoted = [keyFile(), resolve(file)].map((path) => {
    mustBeTypable(path);
    return `"${WINDOWS ? path.replaceAll("\\", "/") : path}"`;
  });
  return `ssh-keygen -Y sign -f ${quoted[0]} -n ${namespace(purpose, content)} ${quoted[1]}`;
}
