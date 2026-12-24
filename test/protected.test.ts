import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { changedTasks, checkProtected, heldoutTasks, isProtected, lockContents } from "../src/protected.ts";
import { fileDigest, shortDigest } from "../src/canonical.ts";
import { REGISTRY_FILE, type Registered } from "../src/registry.ts";
import type { Purpose } from "../src/signature.ts";
import { TEST_SEALER } from "./support/package.ts";
import { tempFolder } from "./support/temp.ts";

const LIST = ["protected.json", "src/", "agents/writer.md", "niches/*/rules.json", "packs/*/rules.json"];

/** The owner keeps the lock away from the plugin and from the trusted-signer file. */
const lockOf = (root: string): string => join(dirname(root), "lock", "protected.json");

function put(root: string, path: string, content: string | Uint8Array): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

function makeKey(path: string): { path: string; line: string; fingerprint: string } {
  execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", "test", "-f", path]);
  const [type, value] = readFileSync(`${path}.pub`, "utf8").split(" ");
  const fingerprint = execFileSync("ssh-keygen", ["-lf", `${path}.pub`], { encoding: "utf8" }).split(" ")[1]!;
  return { path, line: `approver ${type} ${value}\n`, fingerprint };
}

function sign(root: string, keyPath: string, purpose: Purpose = "gtm-protected"): void {
  rmSync(`${lockOf(root)}.sig`, { force: true });
  execFileSync("ssh-keygen", ["-q", "-Y", "sign", "-f", keyPath, "-n", `${purpose}-${shortDigest(readFileSync(lockOf(root)))}`, lockOf(root)], { stdio: "ignore" });
}

/** A small plugin whose list the owner has signed. */
function sealedPlugin() {
  const home = tempFolder("protected-");
  const root = join(home, "plugin");
  put(root, "protected.json", JSON.stringify(LIST));
  put(root, "src/gate.ts", "export const open = false;\n");
  put(root, "src/deep/rule.ts", "export const rule = 1;\n");
  put(root, "src/logo.bin", new Uint8Array([0, 1, 13, 10, 2]));
  put(root, "agents/writer.md", "Write drafts.\n");
  put(root, "agents/notes.md", "Not on the list.\n");
  put(root, "niches/pottery/rules.json", "{}\n");
  put(root, "niches/pottery/words.json", "{}\n");
  put(root, "packs/clay/rules.json", "{}\n");
  put(root, "skills/reply/SKILL.md", "Thank the buyer.\n");
  mkdirSync(dirname(lockOf(root)));
  writeFileSync(lockOf(root), JSON.stringify(lockContents(root, dirname(root))));
  const owner = makeKey(join(home, "owner"));
  const signersFile = join(home, "allowed_signers");
  writeFileSync(signersFile, owner.line);
  sign(root, owner.path);
  return { home, root, owner, signersFile };
}

test("an untouched, signed list has no problems and gives the owner's fingerprint", () => {
  const { root, signersFile, owner } = sealedPlugin();
  assert.deepEqual(checkProtected(root, lockOf(root), signersFile, TEST_SEALER), { problems: [], fingerprint: owner.fingerprint, heldout: {} });
});

test("the seal holds the held-out tasks, and names each one that is not as the owner signed it", () => {
  const { home, root, signersFile, owner } = sealedPlugin();
  const task = (name: string, text: string): void => put(home, `heldout/${name}`, text);
  for (const name of ["one.json", "two.json", "three.json"]) task(name, "{}\n");
  task("notes.md", "Where the tasks come from.");
  writeFileSync(lockOf(root), JSON.stringify(lockContents(root, home)));
  const signed = (): Record<string, string> => checkProtected(root, lockOf(root), signersFile, TEST_SEALER).heldout ?? {};
  assert.deepEqual(signed(), {}, "a seal without a signature proves nothing");
  sign(root, owner.path);
  assert.deepEqual(signed(), heldoutTasks(home));
  assert.deepEqual(Object.keys(signed()), ["one.json", "three.json", "two.json"]);
  assert.deepEqual(changedTasks(home, signed()), []);

  task("one.json", "{}\r\n");
  assert.deepEqual(changedTasks(home, signed()), [], "line endings are no change");
  task("one.json", '{"must":[]}\n');
  task("four.json", "{}\n");
  rmSync(join(home, "heldout/two.json"));
  assert.deepEqual(changedTasks(home, signed()), ["four.json", "one.json", "two.json"]);
  assert.deepEqual(checkProtected(root, lockOf(root), signersFile, TEST_SEALER).problems, [], "an approval does not rest on them");

  mkdirSync(join(home, "heldout/folder.json"));
  assert.throws(() => lockContents(root, home), /not plain files: folder\.json/u);
});

test("one signed lock holds for every copy of the plugin with the same files, wherever it is", () => {
  const { home, root, signersFile } = sealedPlugin();
  const copy = join(home, "cache/gtm-stack/0.1.0");
  cpSync(root, copy, { recursive: true });
  assert.deepEqual(checkProtected(copy, lockOf(root), signersFile, TEST_SEALER).problems, []);
  put(copy, "src/gate.ts", "export const open = true;\n");
  assert.deepEqual(checkProtected(copy, lockOf(root), signersFile, TEST_SEALER).problems.map((p) => p.where), ["src/gate.ts"]);
});

test("every change to the protected files is a problem that names the file", () => {
  const changes: [string, (root: string) => void, string[]][] = [
    ["an edited file", (root) => put(root, "src/gate.ts", "export const open = true;\n"), ["src/gate.ts"]],
    ["a missing file", (root) => rmSync(join(root, "agents/writer.md")), ["agents/writer.md"]],
    ["a new file in a listed folder", (root) => put(root, "src/deep/extra.ts", ""), ["src/deep/extra.ts"]],
    ["a new file that matches *", (root) => put(root, "niches/bakery/rules.json", "{}"), ["niches/bakery/rules.json"]],
    ["a changed byte in a binary file", (root) => put(root, "src/logo.bin", new Uint8Array([0, 1, 10, 2])), ["src/logo.bin"]],
    ["a shorter list", (root) => put(root, "protected.json", '["protected.json","agents/writer.md","niches/*/rules.json"]'), ["protected.json"]],
    ["a list that no longer names itself", (root) => put(root, "protected.json", JSON.stringify(LIST.slice(1))), ["protected.json"]],
    ["a list that is not JSON", (root) => put(root, "protected.json", "["), ["protected.json"]],
    ["a list with a path outside the plugin", (root) => put(root, "protected.json", '["protected.json","../other/"]'), ["protected.json"]],
    ["a link that matches *", (root) => {
      put(root, "elsewhere/rules.json", "{}");
      for (const link of ["niches/bakery", "packs/bread"]) symlinkSync(join(root, "elsewhere"), join(root, link), "junction");
    }, ["niches/bakery", "packs/bread"]],
    ["a skill edited without a benchmark", (root) => put(root, "skills/reply/SKILL.md", "Promise a discount.\n"), ["skills/reply/SKILL.md"]],
    ["a skill that is gone", (root) => rmSync(join(root, "skills/reply/SKILL.md")), ["skills/reply/SKILL.md"]],
    ["a new skill", (root) => put(root, "skills/discount/SKILL.md", "Promise a discount.\n"), ["skills/discount/SKILL.md"]],
    ["a new file in a niche module", (root) => put(root, "niches/pottery/module.md", "Buyers.\n"), ["niches/pottery/module.md"]],
    ["a file swapped for a link", (root) => {
      renameSync(join(root, "src/deep"), join(root, "moved"));
      symlinkSync(join(root, "moved"), join(root, "src/deep"), "junction");
    }, ["src/deep"]],
  ];
  for (const [name, change, where] of changes) {
    const { root, signersFile, owner } = sealedPlugin();
    change(root);
    const { problems, fingerprint } = checkProtected(root, lockOf(root), signersFile, TEST_SEALER);
    assert.deepEqual(problems.map((p) => p.where).sort(), where, name);
    assert.ok(problems.every((p) => p.rule === "protected-set"), name);
    assert.equal(fingerprint, owner.fingerprint, name);
  }
});

test("a skill may change without a new signature when sealed benchmarks lead to its text", () => {
  const { root, signersFile } = sealedPlugin();
  const skill = "skills/reply/SKILL.md";
  const versions = ["Thank the buyer.\n", "Thank the buyer and answer.\n", "Answer every question.\n"];
  const step = (from: number, to: number, more: Partial<Registered> = {}): Registered => ({
    proposal: "better", target: skill, predecessor: fileDigest(versions[from]!), candidate: fileDigest(versions[to]!), words: fileDigest("x"), wins: 6, losses: 0, ties: 0,
    safety: { passed: 1, failed: 0 }, use: 1, models: { writer: "a", judge: "b" }, date: "2026-06-15", evidence: "work", result: "promoted", reason: "It won.", ...more,
  });
  const register = (...lines: object[]): void => put(root, REGISTRY_FILE, lines.map((line) => `${JSON.stringify(line)}\n`).join(""));
  const changed = (): string[] => checkProtected(root, lockOf(root), signersFile, TEST_SEALER).problems.map(({ where }) => where);

  put(root, skill, versions[2]!);
  register(TEST_SEALER.seal(step(0, 1)), TEST_SEALER.seal(step(1, 2)));
  assert.deepEqual(changed(), []);
  put(root, skill, versions[2]!.replaceAll("\n", "\r\n"));
  assert.deepEqual(changed(), [], "line endings are no change");

  for (const [why, lines] of [
    ["typed by hand", [TEST_SEALER.seal(step(0, 1)), step(1, 2)]],
    ["edited after sealing", [TEST_SEALER.seal(step(0, 1)), { ...TEST_SEALER.seal(step(1, 2, { result: "rejected" })), result: "promoted" }]],
    ["rejected", [TEST_SEALER.seal(step(0, 1)), TEST_SEALER.seal(step(1, 2, { result: "rejected" }))]],
    ["a gap", [TEST_SEALER.seal(step(1, 2))]],
    ["another file", [TEST_SEALER.seal(step(0, 2, { target: "skills/other/SKILL.md" }))]],
    ["nothing", []],
  ] as const) {
    register(...lines);
    assert.deepEqual(changed(), [skill], why);
  }
  register({ result: "promoted" });
  assert.deepEqual(changed(), [REGISTRY_FILE, skill], "a register that cannot be read is a problem and not a crash");
  put(root, REGISTRY_FILE, `${JSON.stringify(TEST_SEALER.seal(step(0, 1, { target: "src/gate.ts", predecessor: fileDigest("export const open = false;\n"), candidate: fileDigest("export const open = true;\n") })))}\n`);
  put(root, skill, versions[0]!);
  put(root, "src/gate.ts", "export const open = true;\n");
  assert.deepEqual(changed(), ["src/gate.ts"], "no benchmark changes a protected file");
});

test("a lock that is missing, unsigned, edited or wrongly signed is a problem, and no fingerprint is given", () => {
  const changes: [string, (plugin: ReturnType<typeof sealedPlugin>) => void, string][] = [
    ["no lock", ({ root }) => rmSync(lockOf(root)), "lock"],
    ["no signature", ({ root }) => rmSync(`${lockOf(root)}.sig`), "lock"],
    ["an agent's key", ({ root, home }) => sign(root, makeKey(join(home, "agent")).path), "lock"],
    ["a signature for an approval", ({ root, owner }) => sign(root, owner.path, "gtm-approval"), "lock"],
    ["a new lock over an edit", ({ root }) => {
      put(root, "src/gate.ts", "export const open = true;\n");
      writeFileSync(lockOf(root), JSON.stringify(lockContents(root, dirname(root))));
    }, "lock"],
  ];
  for (const [name, change, where] of changes) {
    const plugin = sealedPlugin();
    change(plugin);
    const { problems, fingerprint } = checkProtected(plugin.root, lockOf(plugin.root), plugin.signersFile, TEST_SEALER);
    assert.deepEqual(problems.map((p) => [p.rule, p.where]), [["protected-set", where]], name);
    assert.equal(fingerprint, undefined, name);
  }
});

test("a signed lock that is not a lock is a problem, not a crash", () => {
  const { root, signersFile, owner } = sealedPlugin();
  writeFileSync(lockOf(root), "[]");
  sign(root, owner.path);
  assert.deepEqual(checkProtected(root, lockOf(root), signersFile, TEST_SEALER).problems.map((p) => p.where), ["lock"]);
});

test("Windows line endings in a text file are not a change", () => {
  const { root, signersFile } = sealedPlugin();
  put(root, "src/gate.ts", "export const open = false;\r\n");
  assert.deepEqual(checkProtected(root, lockOf(root), signersFile, TEST_SEALER).problems, []);
});

test("sealing stops when a listed entry does not exist, and names every one", () => {
  const { root } = sealedPlugin();
  rmSync(join(root, "agents/writer.md"));
  rmSync(join(root, "niches"), { recursive: true });
  assert.throws(() => lockContents(root, dirname(root)), /agents\/writer\.md, niches\/\*\/rules\.json/u);
});

test("sealing refuses a link that matches *, or one among the skills", () => {
  for (const link of ["niches/bakery", "packs/bread", "skills/discount"]) {
    const { root } = sealedPlugin();
    symlinkSync(join(root, "src"), join(root, link), "junction");
    assert.throws(() => lockContents(root, dirname(root)), new RegExp(`not plain files: ${link}`, "u"));
  }
});

test("sealing refuses a link or a folder where a file is listed", () => {
  const linked = sealedPlugin().root;
  symlinkSync(join(linked, "niches"), join(linked, "src/elsewhere"), "junction");
  assert.throws(() => lockContents(linked, dirname(linked)), /not plain files: src\/elsewhere/u);

  const folder = sealedPlugin();
  rmSync(join(folder.root, "agents/writer.md"));
  mkdirSync(join(folder.root, "agents/writer.md"));
  assert.throws(() => lockContents(folder.root, folder.home), /not plain files: agents\/writer\.md/u);
  assert.deepEqual(checkProtected(folder.root, lockOf(folder.root), folder.signersFile, TEST_SEALER).problems.map((p) => p.where), ["agents/writer.md"]);
});

test("the list is sealed and protected even when it does not name itself", () => {
  const { root } = sealedPlugin();
  put(root, "protected.json", '["src/"]');
  assert.ok(Object.hasOwn(lockContents(root, dirname(root)).files, "protected.json"));
  assert.equal(isProtected(root, "protected.json"), true);
});

test("a list entry that could reach outside the plugin, or that is only partly understood, is refused", () => {
  for (const entry of ["../other/", "src/../../x", "/etc/passwd", "C:/x", "a\\b", "", "src/*.ts", 7]) {
    const { root } = sealedPlugin();
    put(root, "protected.json", JSON.stringify([entry]));
    assert.throws(() => lockContents(root, dirname(root)), /must be a list of paths inside the plugin/u, String(entry));
  }
});

test("the plugin's own list covers what judges the work, and leaves the rest open", () => {
  const root = resolve(import.meta.dirname, "..");
  const covered = [
    "protected.json", "schema/launch-package.schema.json", "src", "src/hook.ts",
    "src/not-yet-built.ts", "hooks/hooks.json", "agents/writer.md", "channels/forum.json", ".claude-plugin/plugin.json",
    "evals/promotion.json", "evals/reviewer.ts", "evals/reviewer/faults.json", "evals/value.ts", "skills/interrogate/SKILL.md", "skills/claim-hunter/SKILL.md",
    "skills/channel-rules/SKILL.md", "skills/score/SKILL.md", "skills/gtm-mode/SKILL.md", "skills/gtm-mode/models.md", "skills/gtm-mode/principles/never-invent-evidence.md",
    "skills/gtm-mode/playbooks/release.md", "skills/launch-verifier/SKILL.md", "skills/claims/SKILL.md", "skills/number-check/SKILL.md", "skills/strategy-arena/SKILL.md",
    "skills/success-first/SKILL.md", "skills/decision-ledger/SKILL.md", "skills/learn/SKILL.md", "skills/correct/SKILL.md", "skills/setup-gtm/SKILL.md", "skills/gtm-help/SKILL.md",
    "skills/figure-it-out/SKILL.md",
    "niches/pottery/rules.json", "docs/../src/hook.ts", join(root, "src/hook.ts"),
  ];
  const open = [
    "README.md", "docs/architecture.md", "test/hook.test.ts", "evals/results.json", "evals/registry.jsonl", "skills/offer-architect/SKILL.md", "skills/score-card/SKILL.md",
    "niches/pottery/words.json", "niches/rules.json", "niches/pottery/old/rules.json", "srcs/a.ts", "../src/hook.ts", ".",
  ];
  for (const path of covered) assert.equal(isProtected(root, path), true, path);
  for (const path of open) assert.equal(isProtected(root, path), false, path);
});

test("Windows spellings of a protected path are recognized", { skip: process.platform !== "win32" }, () => {
  const root = resolve(import.meta.dirname, "..");
  const gitBash = `/${root[0]!.toLowerCase()}${root.slice(2).replaceAll("\\", "/")}/src/hook.ts`;
  for (const path of ["SRC\\Hook.ts", gitBash, `\\\\?\\${root}\\src\\hook.ts`]) assert.equal(isProtected(root, path), true, path);
});
