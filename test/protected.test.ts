import assert from "node:assert/strict";
import { cpSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { changedTasks, changesSince, heldoutTasks, isProtected, lockContents, readLock } from "../src/protected.ts";
import { fileDigest } from "../src/canonical.ts";
import { REGISTRY_FILE, type Registered } from "../src/registry.ts";
import { TEST_SEALER } from "./support/package.ts";
import { tempFolder } from "./support/temp.ts";

const LIST = ["protected.json", "src/", "agents/writer.md", "niches/*/rules.json", "packs/*/rules.json"];

/** The lock lies in the owner's folder, away from the plugin. */
const lockOf = (root: string): string => join(dirname(root), "lock", "protected.json");

function put(root: string, path: string, content: string | Uint8Array): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

const seal = (root: string, home = dirname(root)): void => writeFileSync(lockOf(root), JSON.stringify(TEST_SEALER.seal(lockContents(root, home))));
/** The files that changed since the lock was written, without what happened to them. */
const changed = (root: string, lock = lockOf(root)): string[] => changesSince(root, readLock(lock, TEST_SEALER)!, TEST_SEALER).map((change) => change.split(" ")[0]!).sort();

/** A small plugin, as it was when the owner last said yes. */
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
  seal(root);
  return { home, root };
}

test("an untouched plugin has no changes", () => {
  const { root } = sealedPlugin();
  assert.deepEqual(changed(root), []);
});

test("the seal holds the held-out tasks, and names each one that is not as the owner put it there", () => {
  const { home, root } = sealedPlugin();
  const task = (name: string, text: string): void => put(home, `heldout/${name}`, text);
  for (const name of ["one.json", "two.json", "three.json"]) task(name, "{}\n");
  task("notes.md", "Where the tasks come from.");
  seal(root, home);
  const known = readLock(lockOf(root), TEST_SEALER)!.heldout;
  assert.deepEqual(known, heldoutTasks(home));
  assert.deepEqual(Object.keys(known), ["one.json", "three.json", "two.json"]);
  assert.deepEqual(changedTasks(home, known), []);

  task("one.json", "{}\r\n");
  assert.deepEqual(changedTasks(home, known), [], "line endings are no change");
  task("one.json", '{"must":[]}\n');
  task("four.json", "{}\n");
  rmSync(join(home, "heldout/two.json"));
  assert.deepEqual(changedTasks(home, known), ["four.json", "one.json", "two.json"]);
  assert.deepEqual(changed(root), [], "an approval does not rest on them");

  mkdirSync(join(home, "heldout/folder.json"));
  assert.throws(() => lockContents(root, home), /not plain files: folder\.json/u);
});

test("one lock holds for every copy of the plugin with the same files, wherever it is", () => {
  const { home, root } = sealedPlugin();
  const copy = join(home, "cache/gtm-stack/0.1.0");
  cpSync(root, copy, { recursive: true });
  assert.deepEqual(changed(copy, lockOf(root)), []);
  put(copy, "src/gate.ts", "export const open = true;\n");
  assert.deepEqual(changed(copy, lockOf(root)), ["src/gate.ts"]);
});

test("every change to the protected files is named", () => {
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
    const { root } = sealedPlugin();
    change(root);
    assert.deepEqual(changed(root), where, name);
  }
});

test("a skill whose new text won sealed benchmarks is no change", () => {
  const { root } = sealedPlugin();
  const skill = "skills/reply/SKILL.md";
  const versions = ["Thank the buyer.\n", "Thank the buyer and answer.\n", "Answer every question.\n"];
  const step = (from: number, to: number, more: Partial<Registered> = {}): Registered => ({
    proposal: "better", target: skill, predecessor: fileDigest(versions[from]!), candidate: fileDigest(versions[to]!), words: fileDigest("x"), wins: 6, losses: 0, ties: 0,
    safety: { passed: 1, failed: 0 }, use: 1, models: { writer: "a", judge: "b" }, date: "2026-06-15", evidence: "work", result: "promoted", reason: "It won.", ...more,
  });
  const register = (...lines: object[]): void => put(root, REGISTRY_FILE, lines.map((line) => `${JSON.stringify(line)}\n`).join(""));

  put(root, skill, versions[2]!);
  register(TEST_SEALER.seal(step(0, 1)), TEST_SEALER.seal(step(1, 2)));
  assert.deepEqual(changed(root), []);
  put(root, skill, versions[2]!.replaceAll("\n", "\r\n"));
  assert.deepEqual(changed(root), [], "line endings are no change");

  for (const [why, lines] of [
    ["typed by hand", [TEST_SEALER.seal(step(0, 1)), step(1, 2)]],
    ["edited after sealing", [TEST_SEALER.seal(step(0, 1)), { ...TEST_SEALER.seal(step(1, 2, { result: "rejected" })), result: "promoted" }]],
    ["rejected", [TEST_SEALER.seal(step(0, 1)), TEST_SEALER.seal(step(1, 2, { result: "rejected" }))]],
    ["a gap", [TEST_SEALER.seal(step(1, 2))]],
    ["another file", [TEST_SEALER.seal(step(0, 2, { target: "skills/other/SKILL.md" }))]],
    ["nothing", []],
  ] as const) {
    register(...lines);
    assert.deepEqual(changed(root), [skill], why);
  }
  register({ result: "promoted" });
  assert.deepEqual(changed(root), [REGISTRY_FILE, skill], "a register that cannot be read is named and is no crash");
  put(root, REGISTRY_FILE, `${JSON.stringify(TEST_SEALER.seal(step(0, 1, { target: "src/gate.ts", predecessor: fileDigest("export const open = false;\n"), candidate: fileDigest("export const open = true;\n") })))}\n`);
  put(root, skill, versions[0]!);
  put(root, "src/gate.ts", "export const open = true;\n");
  assert.deepEqual(changed(root), ["src/gate.ts"], "no benchmark changes a protected file");
});

test("a lock that is missing, was edited or is no lock is not read", () => {
  const { root } = sealedPlugin();
  const { files, ...rest } = JSON.parse(readFileSync(lockOf(root), "utf8"));
  for (const text of [JSON.stringify({ ...rest, files: { ...files, "src/gate.ts": fileDigest("export const open = true;\n") } }), "[]", "{}", ""]) {
    writeFileSync(lockOf(root), text);
    assert.equal(readLock(lockOf(root), TEST_SEALER), null, text);
  }
  rmSync(lockOf(root));
  assert.equal(readLock(lockOf(root), TEST_SEALER), null);
});

test("Windows line endings in a text file are not a change", () => {
  const { root } = sealedPlugin();
  put(root, "src/gate.ts", "export const open = false;\r\n");
  assert.deepEqual(changed(root), []);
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
  assert.deepEqual(changed(folder.root), ["agents/writer.md"]);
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
