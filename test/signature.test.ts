import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { shortDigest } from "../src/canonical.ts";
import { signCommand, verifySignature, type Purpose } from "../src/signature.ts";
import { tempFolder } from "./support/temp.ts";

type Key = { path: string; line: string; fingerprint: string };

function makeKey(path: string): Key {
  execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", "test", "-f", path]);
  const [type, value] = readFileSync(`${path}.pub`, "utf8").split(" ");
  const fingerprint = execFileSync("ssh-keygen", ["-lf", `${path}.pub`], { encoding: "utf8" }).split(" ")[1]!;
  return { path, line: `approver ${type} ${value}\n`, fingerprint };
}

const sign = (key: Key, file: string, purpose: Purpose = "gtm-approval", content = shortDigest(readFileSync(file))): void =>
  void execFileSync("ssh-keygen", ["-q", "-Y", "sign", "-f", key.path, "-n", `${purpose}-${content}`, file], { stdio: "ignore" });

/** A folder for the person's own files and a separate launch package with one signed approval. */
function signedApproval(purpose: Purpose = "gtm-approval") {
  const root = tempFolder("signature-");
  const pack = join(root, "launch", "glaze-log");
  mkdirSync(pack, { recursive: true });
  const owner = makeKey(join(root, "owner"));
  const file = join(pack, "approval.json");
  const signersFile = join(root, "allowed_signers");
  writeFileSync(file, '{"product":"glaze-log","spendCapUsd":0}');
  writeFileSync(signersFile, owner.line);
  sign(owner, file, purpose);
  return { root, pack, owner, input: { file, signature: `${file}.sig`, signersFile, purpose: "gtm-approval" as Purpose } };
}

function withEnv(values: Record<string, string>, run: () => void): void {
  const before = Object.keys(values).map((name) => [name, process.env[name]] as const);
  try {
    Object.assign(process.env, values);
    run();
  } finally {
    for (const [name, value] of before) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

function reasonFor(input: Parameters<typeof verifySignature>[0]): string {
  const result = verifySignature(input);
  assert.equal(result.ok, false, "expected a refusal");
  return result.ok ? "" : result.reason;
}

test("a good signature verifies and gives the fingerprint of the key that signed", () => {
  const { input, owner } = signedApproval();
  assert.deepEqual(verifySignature(input), { ok: true, fingerprint: owner.fingerprint, signersFile: input.signersFile });
});

test("a signature is refused after an edit, for another purpose, or from an untrusted key", () => {
  const edited = signedApproval();
  writeFileSync(edited.input.file, '{"product":"glaze-log","spendCapUsd":999}');
  assert.match(reasonFor(edited.input), /does not match/u);

  assert.match(reasonFor(signedApproval("gtm-protected").input), /does not match/u);

  const untrusted = signedApproval();
  writeFileSync(untrusted.input.signersFile, makeKey(join(untrusted.root, "stranger")).line);
  assert.match(reasonFor(untrusted.input), /does not match/u);

  const nobody = signedApproval();
  writeFileSync(nobody.input.signersFile, "");
  assert.match(reasonFor(nobody.input), /names no key/u);
});

test("a signers file that PowerShell saved with a byte-order mark is named as the cause", () => {
  for (const encoding of ["utf8", "utf16le"] as const) {
    const { input, owner } = signedApproval();
    writeFileSync(input.signersFile, `\uFEFF${owner.line}`, encoding);
    assert.match(reasonFor(input), /UTF-8 without a byte-order mark/u);
  }
});

test("a file exchanged after the person read it is refused, although they signed it", () => {
  const { input, owner } = signedApproval();
  const read = shortDigest(readFileSync(input.file));
  writeFileSync(input.file, '{"product":"glaze-log","spendCapUsd":999}');
  rmSync(input.signature);
  sign(owner, input.file, "gtm-approval", read);
  assert.match(reasonFor(input), /does not match/u);
});

test("a swapped signers file verifies, but the fingerprint is not the owner's", () => {
  const { root, input, owner } = signedApproval();
  const agent = makeKey(join(root, "agent"));
  renameSync(input.signature, join(root, "old.sig"));
  sign(agent, input.file);
  writeFileSync(input.signersFile, agent.line);
  const result = verifySignature(input);
  assert.ok(result.ok);
  assert.equal(result.fingerprint, agent.fingerprint);
  assert.notEqual(result.fingerprint, owner.fingerprint);
});

test("each missing part has its own reason", () => {
  const { root, input } = signedApproval();
  const absent = join(root, "absent");
  const reasons = [
    reasonFor({ ...input, file: absent }),
    reasonFor({ ...input, signersFile: absent }),
    reasonFor({ ...input, signature: absent }),
  ];
  // The fallback on other systems is a fixed folder, so only Windows can hide the program.
  if (process.platform === "win32") {
    withEnv({ PATH: root, SystemRoot: root, ProgramFiles: root }, () => reasons.push(reasonFor(input)));
    assert.match(reasons.at(-1)!, /ssh-keygen was not found/u);
  }
  assert.equal(new Set(reasons).size, reasons.length, reasons.join("\n"));
  for (const reason of reasons) assert.doesNotMatch(reason, /does not match/u);
});

test("a program in the current folder cannot pose as ssh-keygen", () => {
  const { root, input } = signedApproval();
  const before = process.cwd();
  writeFileSync(join(root, process.platform === "win32" ? "ssh-keygen.exe" : "ssh-keygen"), "not a program", { mode: 0o755 });
  try {
    process.chdir(root);
    withEnv({ PATH: `.${delimiter}${process.env.PATH}` }, () => assert.equal(verifySignature(input).ok, true));
  } finally {
    process.chdir(before);
  }
});

test("a signers file that agents can write to is refused, also through a link", () => {
  const { root, pack, input, owner } = signedApproval();
  writeFileSync(join(pack, "allowed_signers"), owner.line);
  assert.match(reasonFor({ ...input, signersFile: join(pack, "allowed_signers") }), /agents can change/u);
  symlinkSync(pack, join(root, "linked"), "junction");
  assert.match(reasonFor({ ...input, signersFile: join(root, "linked", "allowed_signers") }), /agents can change/u);
  assert.match(reasonFor({ ...input, signersFile: join(import.meta.dirname, "allowed_signers") }), /agents can change/u);
});

test("the printed command signs the file with the owner's own key", () => {
  const home = tempFolder("home ");
  withEnv({ USERPROFILE: home, HOME: home }, () => {
    mkdirSync(join(home, ".gtm-stack"));
    mkdirSync(join(home, "glaze log"));
    const owner = makeKey(join(home, ".gtm-stack", "approver_key"));
    const signersFile = join(home, ".gtm-stack", "allowed_signers");
    const file = join(home, "glaze log", "approval.json");
    writeFileSync(signersFile, owner.line);
    writeFileSync(file, "{}");
    const run = spawnSync(signCommand(file, "gtm-approval", shortDigest("{}")), { shell: true, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    const result = verifySignature({ file, signature: `${file}.sig`, signersFile, purpose: "gtm-approval" });
    assert.ok(result.ok);
    assert.equal(result.fingerprint, owner.fingerprint);
  });
});

test("a path that a shell could run as a command is not printed", () => {
  for (const name of ["$(calc)", "a`b", 'a"; calc; "', "%PATH%", "a\u201Db"]) {
    assert.throws(() => signCommand(join("launch", name, "approval.json"), "gtm-approval", "00"), /Rename/u, name);
  }
  assert.match(signCommand("launch/Töpferei & co/approval.json", "gtm-approval", "00"), /Töpferei & co/u);
});
