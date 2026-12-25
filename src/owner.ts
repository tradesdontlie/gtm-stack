import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { answerFor, remember } from "./answers.ts";
import { approvalState } from "./approval.ts";
import { publishable } from "./asset-text.ts";
import { shortDigest } from "./canonical.ts";
import { doctor, onPath } from "./doctor.ts";
import { RUN_FILE, runIn } from "./paths.ts";
import { textsOf } from "./plan.ts";
import { changedTasks, checkProtected, isProtected, lockContents, type ProtectedLock } from "./protected.ts";
import { findSshKeygen, keyFile, signArgs, verifySignature } from "./signature.ts";
import { needPerson, type Terminal } from "./terminal.ts";
import type { Package } from "./types.ts";
import { APPROVALS_FOLDER } from "./store.ts";
import { CONFIG_FILE, describeProblems, lockFile, openPackage, ownerCommand, readConfig, reviewers, save, saveJson, signersFile, type Host } from "./workspace.ts";

// The two things that only the owner does: set up the key once, and sign. Each is one command.

type Done = { text: string; ok: boolean };

/** The texts that go out, with every blank filled that the owner has the words for. */
async function writeTexts(host: Host, pkg: Package, assets: readonly string[], terminal: Terminal): Promise<{ lines: string[]; open: string[]; reused: string[] }> {
  const product = pkg.meta.product;
  const folder = join(host.project, "texts", basename(pkg.root));
  mkdirSync(folder, { recursive: true });
  const [lines, open, reused]: [string[], string[], string[]] = [[], [], []];
  const words = new Map<string, string>();
  for (const { id, file, text: draft } of textsOf(pkg)) {
    if (!assets.includes(id)) continue;
    const text = publishable(draft, "{fill:$1}");
    for (const [, blank = ""] of text.matchAll(/\{fill:([^{}]+)\}/gu)) {
      if (words.has(blank)) continue;
      const known = answerFor(host.home, blank, product);
      const typed = known?.sure ? "" : await terminal.ask(`${blank}${known ? ` [${known.value}]` : ""}: `);
      const value = typed || known?.value;
      if (known?.sure) reused.push(`${blank}: ${known.value}`);
      if (value) remember(host.home, blank, product, value);
      else open.push(blank);
      words.set(blank, value ?? `[${blank}]`);
    }
    const path = join(folder, file);
    // The owner may have changed words there, so a second run must not take them away.
    if (existsSync(path)) lines.push(`- kept as you have it: ${path}`);
    else {
      writeFileSync(path, text.replace(/\{fill:([^{}]+)\}/gu, (_, blank: string) => words.get(blank)!));
      lines.push(`- ${path}`);
    }
  }
  return { lines, open, reused };
}

/** Marks the run of a product as signed, so that the hook asks instead of refusing. The open run of another product in the same folder goes on. */
function markSigned({ project }: Host, product: string, signedUntil: string): boolean {
  const run = runIn(project) === "open" ? JSON.parse(readFileSync(join(project, RUN_FILE), "utf8")) as { product?: string } : { product };
  if (run.product !== product) return false;
  saveJson(project, RUN_FILE, { ...run, signedUntil });
  return true;
}

/** Shows the brief, lets the owner sign exactly that, checks the signature and writes the final texts. */
export async function sign(host: Host, product: string, terminal: Terminal): Promise<Done> {
  needPerson(terminal);
  repairSigners(host, terminal);
  const pkg = openPackage(host, product);
  const { state, problems, brief, name } = approvalState(host, pkg);
  if (state === "none") throw new Error("There is no approval to sign yet.");
  if (!brief || !name || problems.length) return { ok: false, text: `Do not sign yet:\n${describeProblems(problems)}` };
  if (state !== "signed and valid") {
    terminal.say(`${brief}\nTo agree, type your passphrase. To refuse, press Ctrl+C or leave it empty.\n`);
    // The digest of what is on the screen is part of what gets signed, so a file that is exchanged meanwhile cannot be signed.
    if (!terminal.run(findSshKeygen() ?? "ssh-keygen", signArgs(join(pkg.root, APPROVALS_FOLDER, `${name}.json`), "gtm-approval", name, keyFile(host.home)))) {
      return { ok: false, text: "Nothing was signed." };
    }
  }
  const signed = openPackage(host, product);
  const after = approvalState(host, signed);
  if (after.state !== "signed and valid") return { ok: false, text: `The signature does not count:\n${describeProblems(after.problems)}` };
  const marked = markSigned(host, product, after.approval!.expires);
  const { lines, open, reused } = await writeTexts(host, signed, [...new Set(after.approval!.actions.flatMap(({ asset }) => asset ?? []))], terminal);
  return {
    ok: true,
    text: [
      `Signed and valid until ${after.approval!.expires}, with the key ${after.fingerprint}.`,
      ...(lines.length ? ["The texts, ready to use:", ...lines] : []),
      ...(reused.length ? ["Filled in from what you gave before, so check it:", ...reused.map((line) => `- ${line}`)] : []),
      ...(open.length ? [`Still blank: ${open.join(", ")}. Run the same command again when you have them, or type them into the texts.`] : []),
      ...(marked ? ["Until then, Claude Code asks you before a tool publishes, sends or buys anything in this folder."] : []),
      "Nothing was published or sent. You carry out the plan.",
      `This shows how to have the results compared with the plan each week: ${ownerCommand(host, "next", "weekly")}`,
    ].join("\n"),
  };
}

// --- The key and the protected list -----------------------------------------------------

type SealedList = { file: string; text: string; lock: ProtectedLock; /** Null when no signed list is there to compare with. */ changed: string[] | null };

/** Writes the list of protected files as they are now, and says what changed since the owner last signed it. */
export function sealList(host: Host): SealedList {
  const lock = lockContents(host.plugin, host.home);
  const file = lockFile(host);
  // Kept apart, so that sealing twice still shows what changed since the owner last signed.
  const lastSigned = lastSignedFile(host);
  if (listSignedAt(host, file).fingerprint) for (const end of ["", ".sig"]) copyFileSync(file + end, lastSigned + end);
  const { problems, fingerprint, heldout = {} } = listSignedAt(host, lastSigned);
  const text = `${JSON.stringify(lock, null, 2)}\n`;
  // An old signature that no longer fits would only make ssh-keygen ask whether to overwrite it.
  if (existsSync(file) && readFileSync(file, "utf8") !== text) rmSync(`${file}.sig`, { force: true });
  save(dirname(file), basename(file), text);
  return {
    file, text, lock,
    changed: fingerprint ? [
      ...problems.map(({ where }) => `- ${where}${isProtected(host.plugin, where) ? "" : ", without a benchmark that shows a gain"}`),
      ...changedTasks(host.home, heldout).map((name) => `- held-out task ${name}`),
    ] : null,
  };
}
const lastSignedFile = (host: Host): string => join(dirname(lockFile(host)), "last-signed.json");
const listSignedAt = (host: Host, file: string): ReturnType<typeof checkProtected> => checkProtected(host.plugin, file, signersFile(host), host.sealer);

const opensWithoutPassphrase = (keygen: string, key: string): boolean => spawnSync(keygen, ["-y", "-P", "", "-f", key], { windowsHide: true }).status === 0;
/** The type and the key itself, without the comment that may follow. */
const publicPart = (line: string): string => line.trim().split(/\s+/u).slice(0, 2).join(" ");
/** The keys that a trusted-signer file names, each without the word "approver" before it. */
const trustedKeys = (text: string): string[] => text.split("\n").filter((line) => /^\s*[^#\s]/u.test(line)).map((line) => publicPart(line.trim().replace(/^\S+\s+/u, "")));

/**
 * The public half of the owner's key, from a key made in this run or from one that the owner opens now.
 * A `.pub` file that lay there already proves nothing, because any program can put one beside the key.
 */
function ownKey(terminal: Terminal, keygen: string, key: string): { own: string } | { refused: string } {
  if (!existsSync(key)) {
    terminal.say("Your signing key. Choose a passphrase that no program knows, and type it twice:");
    if (!terminal.run(keygen, ["-q", "-t", "ed25519", "-C", "approver", "-f", key])) return { refused: "No key was made, so nothing changed." };
    if (opensWithoutPassphrase(keygen, key)) {
      for (const end of ["", ".pub"]) rmSync(key + end, { force: true });
      return { refused: "The key had no passphrase, so any program could have signed as you. It was removed. Run setup again and choose a passphrase." };
    }
    return { own: publicPart(readFileSync(`${key}.pub`, "utf8")) };
  }
  const putAside = `move ${key} and ${key}.pub to another folder and run setup again. It then makes a new key.`;
  if (opensWithoutPassphrase(keygen, key)) return { refused: `The key ${key} has no passphrase, so any program could sign as you, and any program could have put it there. It is not trusted. To go on, ${putAside}` };
  terminal.say(`There is a key already: ${key}\nType its passphrase to show that it is yours:`);
  const opened = terminal.read(keygen, ["-y", "-f", key]);
  if (!opened) return { refused: `The key was not opened, so it is not trusted. If you mistyped the passphrase, run setup again. If you did not make this key or no longer know its passphrase, ${putAside}` };
  const own = publicPart(opened);
  const beside = existsSync(`${key}.pub`) ? publicPart(readFileSync(`${key}.pub`, "utf8")) : null;
  if (beside !== own) {
    if (beside) terminal.say(`The file ${key}.pub belonged to another key. It was written again from the key that you opened.`);
    writeFileSync(`${key}.pub`, `${own} approver\n`);
  }
  return { own };
}

/** What a text file says, whichever of the formats of Windows it was saved in. */
function decoded(bytes: Buffer): string {
  const start = bytes.toString("latin1", 0, 2);
  return new TextDecoder(start === "\xFF\xFE" ? "utf-16le" : start === "\xFE\xFF" ? "utf-16be" : "utf-8").decode(bytes);
}

/**
 * Writes the trusted-signer file again when an editor or PowerShell saved it in a format that ssh-keygen cannot read.
 * Only when it names a single key. With more than one, ssh-keygen may have skipped a line that would then count.
 */
function repairSigners(host: Host, terminal: Terminal): void {
  const file = signersFile(host);
  if (!existsSync(file)) return;
  const bytes = readFileSync(file);
  const text = decoded(bytes).replaceAll("\r\n", "\n");
  if (bytes.equals(Buffer.from(text)) || trustedKeys(text).length !== 1) return;
  save(host.home, basename(file), text);
  terminal.say(`The file ${file} was saved in a format that ssh-keygen cannot read. It is written again as plain text and trusts the same key as before.`);
}

/**
 * Checks this machine and repairs what it can. Creates the key, signs the protected list with it and then trusts it, with the owner at the keys.
 * It ends well only after the owner has typed the passphrase of the trusted key, because any program can lay a key, a trusted-signer file and a signed list there.
 */
export async function setup(host: Host, terminal: Terminal): Promise<Done> {
  needPerson(terminal);
  const keygen = findSshKeygen();
  if (!keygen) throw new Error("OpenSSH is missing. Install it and run this command again.");
  mkdirSync(host.home, { recursive: true });

  if (!existsSync(join(host.home, CONFIG_FILE))) {
    const { authorFamily } = readConfig(host);
    const installed = Object.entries(reviewers(host)).filter(([, { command }]) => onPath(command[0]!));
    // One from another vendor first, because it does not share the author's blind spots.
    const names = installed.sort(([, a], [, b]) => Number(a.family === authorFamily) - Number(b.family === authorFamily)).map(([name]) => name);
    if (names.length) saveJson(host.home, CONFIG_FILE, { reviewers: names });
  }

  repairSigners(host, terminal);
  const [key, signers] = [keyFile(host.home), signersFile(host)];
  let own: string | undefined;
  // A trusted-signer file counts once a list was signed with it. Until then the owner has to show that the key is theirs.
  if (![lockFile(host), lastSignedFile(host)].some((file) => listSignedAt(host, file).fingerprint)) {
    const found = ownKey(terminal, keygen, key);
    if ("refused" in found) return { ok: false, text: found.refused };
    ({ own } = found);
    if (existsSync(signers) && trustedKeys(readFileSync(signers, "utf8")).some((other) => other !== own)) {
      return { ok: false, text: `The file ${signers} trusts another key than yours, and nothing was ever signed with it. Nothing was changed. If you did not write that file, move it to another folder and run setup again.` };
    }
  }

  const { problems, heldout = {} } = listSignedAt(host, lockFile(host));
  if (own || problems.length || changedTasks(host.home, heldout).length) {
    const { file, text, lock, changed } = sealList(host);
    terminal.say([
      changed ? `Changed since you last signed:\n${changed.join("\n") || "- nothing"}`
        : `Your first signature covers ${Object.values(lock).flatMap(Object.keys).length} files that check the work of the agents: the program with its hook, the reviewers' instructions, the channel rules and the skills. If one of them changes, no launch can be approved until you have signed again.`,
      `The list is in ${file}. To agree, type your passphrase. To refuse, press Ctrl+C.`,
    ].join("\n"));
    rmSync(`${file}.sig`, { force: true });
    const signed = terminal.run(keygen, signArgs(file, "gtm-protected", shortDigest(text), key));
    // A new key stands in a file that nothing else reads until its first signature was checked.
    const trusted = own ? `${signers}.new` : signers;
    if (own) writeFileSync(trusted, `approver ${own}\n`);
    const checked = verifySignature({ file, signature: `${file}.sig`, signersFile: trusted, purpose: "gtm-protected" });
    if (!signed || !checked.ok) {
      if (own) rmSync(trusted, { force: true });
      return { ok: false, text: `The list was not signed. Run setup again to go on from here.${signed && !checked.ok ? `\n${checked.reason}` : ""}` };
    }
    if (own) renameSync(trusted, signers);
  } else {
    if (!existsSync(key)) return { ok: false, text: `A key is trusted on this computer, but ${key} is missing, so you cannot sign. Put your key back there. If you never made one, move the folder ${host.home} somewhere else and run setup again.` };
    const found = ownKey(terminal, keygen, key);
    if ("refused" in found) return { ok: false, text: found.refused };
    if (trustedKeys(readFileSync(signers, "utf8")).some((other) => other !== found.own)) {
      return { ok: false, text: `The file ${signers} trusts another key than yours, so somebody else could sign for you. Nothing was changed. Move the folder ${host.home} somewhere else and run setup again.` };
    }
  }

  const { ready, checks } = doctor(host);
  return {
    ok: ready,
    text: [
      ...checks.map((c) => `${c.ok ? "ok     " : "missing"} ${c.name}: ${c.found}${c.fix ? `\n        ${c.fix}` : ""}`), "",
      `Write this down on paper or in your password manager. It is the fingerprint of your key: ${listSignedAt(host, lockFile(host)).fingerprint}`,
      "Do not add the key to ssh-agent.", `To sign a launch: ${ownerCommand(host, "sign", "<product>")}`,
    ].join("\n"),
  };
}
