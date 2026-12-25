import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { runCli } from "../src/cli.ts";
import { answerFor } from "../src/answers.ts";
import { LAYER_IDS } from "../src/layers.ts";
import { recordOutcome } from "../src/outcomes.ts";
import { supply } from "../src/capture.ts";
import { tools } from "../src/tools.ts";
import type { Terminal } from "../src/terminal.ts";
import type { Host } from "../src/workspace.ts";
import { goodDraft } from "./support/package.ts";
import { tempFolder } from "./support/temp.ts";
import { workshop, type Workshop } from "./support/workshop.ts";

// Everything the owner does between the request and the signature: one command to set up, once, and one to sign.

let shop: Workshop;
before(async () => {
  shop = await workshop();
  cpSync(join(import.meta.dirname, "../skills"), join(shop.host.plugin, "skills"), { recursive: true });
});
after(() => shop.close());

/** A person at the keys. ssh-keygen runs for real, with the passphrase given by the test in place of the keyboard. */
const person = (answers: Record<string, string> = {}, passphrase = "correct horse"): Terminal & { asked: string[]; said: string[]; typed: number } => {
  const keygen = (program: string, args: readonly string[]) => {
    terminal.typed++;
    return spawnSync(program, args.includes("-t") ? [...args, "-N", passphrase] : args, {
      stdio: ["ignore", "pipe", "ignore"], encoding: "utf8", env: { ...process.env, SSH_ASKPASS: ask(passphrase), SSH_ASKPASS_REQUIRE: "force" },
    });
  };
  const terminal = {
    interactive: true, asked: [] as string[], said: [] as string[], typed: 0,
    say: (text: string) => void terminal.said.push(text),
    ask: async (question: string) => { terminal.asked.push(question); return Object.entries(answers).find(([key]) => question.includes(key))?.[1] ?? ""; },
    run: (program: string, args: readonly string[]) => keygen(program, args).status === 0,
    read: (program: string, args: readonly string[]) => { const { status, stdout } = keygen(program, args); return status === 0 ? stdout : null; },
  };
  return terminal;
};
const ask = (passphrase: string): string => {
  const file = join(shop.host.home, "..", `ask-${passphrase.length}${process.platform === "win32" ? ".cmd" : ".sh"}`);
  writeFileSync(file, process.platform === "win32" ? `@echo ${passphrase}\r\n` : `#!/bin/sh\necho '${passphrase}'\n`, { mode: 0o755 });
  return file;
};
const on = (host: Host) => (terminal: Terminal, ...args: string[]): Promise<{ text: string; code: number }> => runCli([...args, "--in", host.project], () => host, { terminal });
const cli = (terminal: Terminal, ...args: string[]): Promise<{ text: string; code: number }> => on(shop.host)(terminal, ...args);

/** The same plugin with a private folder of its own, as on a machine that never saw gtm-stack. */
const freshHome = (): { host: Host; at: (name: string) => string } => {
  const home = tempFolder("owner-");
  return { host: { ...shop.host, home }, at: (name) => join(home, name) };
};
const makeKey = (file: string, passphrase: string): string => {
  assert.equal(spawnSync("ssh-keygen", ["-q", "-t", "ed25519", "-C", "approver", "-N", passphrase, "-f", file]).status, 0);
  return fingerprintOf(`${file}.pub`);
};
const fingerprintOf = (file: string): string => spawnSync("ssh-keygen", ["-lf", file], { encoding: "utf8" }).stdout.split(" ")[1]!;

test("no command that signs works without a person at the terminal", async () => {
  for (const args of [["setup"], ["sign", "glaze-log"]]) assert.match((await cli({ ...person(), interactive: false }, ...args)).text, /only for a person at a terminal/u);
  assert.equal(existsSync(join(shop.host.home, "allowed_signers")), false);
});

test("a key without a passphrase is not trusted", async () => {
  const { text, code } = await cli(person({}, ""), "setup");
  assert.equal(code, 1, text);
  assert.match(text, /no passphrase/u);
  assert.equal(existsSync(join(shop.host.home, "allowed_signers")), false);
  assert.equal(existsSync(join(shop.host.home, "approver_key")), false, "the next run starts with a new key");
});

test("a key pair that already lay there is not trusted, unless the owner can open it", async () => {
  const { host, at } = freshHome();
  const planted = makeKey(at("approver_key"), "a passphrase that the owner never chose");
  const { text, code } = await on(host)(person(), "setup");
  assert.equal(code, 1, text);
  assert.match(text, /did not make this key[^]*approver_key/u);
  assert.equal(existsSync(at("allowed_signers")), false);
  assert.equal(fingerprintOf(at("approver_key.pub")), planted, "nothing is deleted, because it could be the owner's own key");
});

test("a key that already lay there without a passphrase is not trusted, and adding one does not help", async () => {
  const { host, at } = freshHome();
  makeKey(at("approver_key"), "");
  const { text, code } = await on(host)(person(), "setup");
  assert.equal(code, 1, text);
  assert.match(text, /no passphrase/u);
  assert.doesNotMatch(text, /ssh-keygen -p/u, "whoever planted it may have kept the open copy");
  assert.equal(existsSync(at("allowed_signers")), false);
});

test("a planted public half beside the owner's own key is noticed, and the owner's key is the one that counts", async () => {
  const { host, at } = freshHome();
  const own = makeKey(at("approver_key"), "correct horse");
  makeKey(at("planted"), "planter");
  copyFileSync(at("planted.pub"), at("approver_key.pub"));
  const terminal = person();
  const { text } = await on(host)(terminal, "setup");
  assert.ok(text.includes(`fingerprint of your key: ${own}`), text);
  assert.match(terminal.said.join("\n"), /approver_key\.pub[^]*another key/u);
  assert.equal(fingerprintOf(at("allowed_signers")), own);
});

test("setup that stops halfway trusts nothing, and the next run goes on with the same key", async () => {
  const { host, at } = freshHome();
  const stopped = person();
  const { run } = stopped;
  const { text, code } = await on(host)({ ...stopped, run: (program, args) => args.includes("-t") && run(program, args) }, "setup");
  assert.equal(code, 1, text);
  assert.match(text, /not signed[^]*again/u);
  assert.equal(existsSync(at("allowed_signers")), false, "a key counts only after its first signature was checked");
  const own = fingerprintOf(at("approver_key.pub"));

  // ssh-keygen also ends well when it kept an old signature that no longer fits.
  writeFileSync(at("lock/protected.json.sig"), "left over\n");
  const kept = await on(host)({ ...person(), run: () => true }, "setup");
  assert.equal(kept.code, 1, kept.text);
  assert.equal(existsSync(at("allowed_signers")), false);

  const again = await on(host)(person(), "setup");
  assert.ok(again.text.includes(`fingerprint of your key: ${own}`), again.text);
  assert.equal(fingerprintOf(at("allowed_signers")), own);
  assert.deepEqual(readdirSync(host.home).filter((name) => /signers/u.test(name)), ["allowed_signers"]);
});

test("a list of trusted keys that nobody ever signed with is not taken over", async () => {
  const { host, at } = freshHome();
  makeKey(at("planted"), "");
  writeFileSync(at("allowed_signers"), `approver ${readFileSync(at("planted.pub"), "utf8")}`);
  const { text, code } = await on(host)(person(), "setup");
  assert.equal(code, 1, text);
  assert.match(text, /allowed_signers[^]*another key/u);
  assert.equal(fingerprintOf(at("allowed_signers")), fingerprintOf(at("planted.pub")), "the file stays as evidence");
});

test("one command makes the key, trusts it and signs the protected list, and a second run changes nothing", async () => {
  const terminal = person();
  const first = await cli(terminal, "setup");
  assert.match(first.text, /ok {5} Owner's key/u);
  assert.match(first.text, /ok {5} Protected list/u);
  assert.match(first.text, /fingerprint of your key: SHA256:/u);
  assert.equal(terminal.typed, 2, "the passphrase for the new key, and once to sign the list");
  const { files, benchmarked } = JSON.parse(readFileSync(join(shop.host.home, "lock/protected.json"), "utf8"));
  const covers = terminal.said.at(-1)!;
  assert.match(covers, new RegExp(`first signature covers ${Object.keys({ ...files, ...benchmarked }).length} files`, "u"));
  assert.ok(covers.includes(join(shop.host.home, "lock/protected.json")), covers);
  assert.ok(covers.split("\n").length <= 2, covers);
  const signers = readFileSync(join(shop.host.home, "allowed_signers"), "utf8");
  const again = person();
  const second = await cli(again, "setup");
  assert.equal(second.code, 0, second.text);
  assert.equal(again.typed, 1, "the owner opens the key, which shows that it is still theirs");
  assert.equal(readFileSync(join(shop.host.home, "allowed_signers"), "utf8"), signers);
});

test("a whole set of key, trusted key and signed list that somebody else made is not taken for the owner's", async () => {
  const { host, at } = freshHome();
  assert.equal((await on(host)(person({}, "planter"), "setup")).code, 0);
  const { text, code } = await on(host)(person(), "setup");
  assert.equal(code, 1, text);
  assert.match(text, /did not make this key/u);
  assert.doesNotMatch(text, /fingerprint of your key/u, "the owner is not told to write down a stranger's key");

  // The owner's own key lies there, and only the trusted key and the list were exchanged.
  for (const end of ["", ".pub"]) rmSync(at(`approver_key${end}`));
  makeKey(at("approver_key"), "correct horse");
  const swapped = await on(host)(person(), "setup");
  assert.equal(swapped.code, 1, swapped.text);
  assert.match(swapped.text, /trusts another key/u);

  for (const end of ["", ".pub"]) rmSync(at(`approver_key${end}`));
  const gone = await on(host)(person(), "setup");
  assert.equal(gone.code, 1, gone.text);
  assert.match(gone.text, /approver_key is missing/u);
  assert.equal(existsSync(at("approver_key")), false, "no second key is made beside a trusted one");
});

test("setup signs again when the owner added test tasks", async () => {
  const { host, at } = freshHome();
  await on(host)(person(), "setup");
  mkdirSync(at("heldout"));
  writeFileSync(at("heldout/task-1.json"), "{}");
  const terminal = person();
  const { code, text } = await on(host)(terminal, "setup");
  assert.equal(code, 0, text);
  assert.match(terminal.said.join("\n"), /Changed since you last signed:\n- held-out task task-1/u);
  assert.equal(terminal.typed, 1);
});

test("a trusted-signer file in a format of Windows is repaired, and trusts the same key as before", async () => {
  const { host, at } = freshHome();
  await on(host)(person(), "setup");
  const plain = readFileSync(at("allowed_signers"), "utf8");
  const windows = `\uFEFF${plain.replaceAll("\n", "\r\n")}`;
  const formats: Record<string, Buffer> = {
    "byte-order mark": Buffer.from(`\uFEFF${plain}`), "Windows line ends": Buffer.from(windows.slice(1)), "PowerShell 5 >": Buffer.from(windows, "utf16le"), "big-endian": Buffer.from(windows, "utf16le").swap16(),
  };
  for (const [name, bytes] of Object.entries(formats)) {
    writeFileSync(at("allowed_signers"), bytes);
    const terminal = person();
    const { text } = await on(host)(terminal, "setup");
    assert.match(text, /ok {5} Protected list/u, name);
    assert.equal(terminal.typed, 1, name);
    assert.match(terminal.said.join("\n"), /allowed_signers[^]*same key/u, name);
    assert.equal(readFileSync(at("allowed_signers"), "utf8"), plain, name);
  }

  // Git's ssh-keygen skips the first line here, so taking the mark away would add a key.
  makeKey(at("other"), "");
  const two = Buffer.from(`\uFEFFapprover ${readFileSync(at("other.pub"), "utf8")}${plain}`);
  writeFileSync(at("allowed_signers"), two);
  const { code, text } = await on(host)(person(), "setup");
  assert.equal(code, 1, text);
  assert.match(text, /another key/u);
  assert.ok(readFileSync(at("allowed_signers")).equals(two), "a file with more than one key is left as it is");
});

test("one command shows the brief, signs exactly that and fills in what the owner knows", async () => {
  const draft = goodDraft();
  const post = draft.assets[0]!;
  mkdirSync(join(shop.host.project, "owner"), { recursive: true });
  writeFileSync(join(shop.host.project, "owner/facts.csv"), readFileSync(shop.factsFile));
  const go = await shop.call("gtm_go", { job: "launch", title: "Glaze Log", goal: "Ten paying studios", niche: "none" });
  assert.match(go, /Saved as sources: sources\/facts\.csv/u);
  await shop.call("gtm_capture", { url: shop.pageUrl, name: "rival" });
  await shop.call("gtm_claim", { claims: draft.claims });
  await shop.call("gtm_metrics", draft.metrics as never);
  for (const layer of LAYER_IDS) {
    await shop.call("gtm_layer", { layer, fields: draft.fields[layer] });
    await shop.call("gtm_review", { targets: [`layer:${layer}`] });
  }
  await shop.call("gtm_bets", { bets: draft.bets });
  await shop.call("gtm_asset", { id: "a-post", channel: post.channel, text: `${post.text}\nSign up: {fill:the signup link}\n{fill:the founder's name}\n` });
  await shop.call("gtm_review", { targets: ["asset:a-post"] });
  const { next } = await shop.call("gtm_propose", {
    kind: "launch", actions: [{ id: "act-post", type: "publish", channel: "studio-forum", what: "Post on Friday morning", undo: "Delete the post", asset: "a-post", on: "2026-06-19" }], spendCapUsd: 0, expires: "2026-07-01T00:00:00Z",
    why: { reason: "Studios already lose paper cards. {claim:c-paper}", objection: "A rival has a head start. {claim:c-rival-price}", rejected: "Paid ads, because we have no baseline." },
    assumptions: [{ id: "u-rush", assume: "Studios answer within a week.", because: "They read the forum every day. {claim:c-forum}", on: "2026-07-01", how: "Count the answers.", otherwise: "Write to them again." }],
    questions: [], steps: [{ on: "2026-06-19", what: "Post on Friday morning.", hours: 1, stopIf: "Fewer than 3 studios answer." }],
  });
  assert.match(next, /cli\.ts" sign glaze-log --in/u);

  // As PowerShell 5 writes a file.
  const signers = join(shop.host.home, "allowed_signers");
  writeFileSync(signers, `\uFEFF${readFileSync(signers, "utf8")}`, "utf16le");
  const wrong = await cli({ ...person(), run: () => false }, "sign", "glaze-log");
  assert.equal(wrong.text, "Nothing was signed.");

  const terminal = person({ "signup link": "https://glazelog.example/start", "founder's name": "Mara Lind" });
  const { text, code } = await cli(terminal, "sign", "glaze-log");
  assert.equal(code, 0, text);
  assert.match(terminal.said.join("\n"), /## Decision[^]*## What goes out/u, "the brief is on the screen before the passphrase");
  assert.equal(terminal.typed, 1);
  assert.equal(terminal.asked.length, 2);
  assert.match(text, /Signed and valid until 2026-07-01/u);
  const marker = join(shop.host.project, ".gtm-run.json");
  const mark = (): { product: string; signedUntil?: string } => JSON.parse(readFileSync(marker, "utf8"));
  assert.match(text, /asks you before/u);
  assert.deepEqual([mark().product, mark().signedUntil], ["glaze-log", "2026-07-01T00:00:00Z"], "until then the hook asks the owner, who has no third command");
  await shop.call("gtm_check");
  await shop.call("gtm_go", { job: "pickup" });
  assert.ok(mark().signedUntil, "reading a signed package starts no run");
  writeFileSync(marker, JSON.stringify({ product: "another" }));
  await cli(person(), "sign", "glaze-log");
  assert.deepEqual(mark(), { product: "another" }, "the open run of another product goes on");
  writeFileSync(marker, JSON.stringify({ product: "glaze-log" }));
  await cli(person(), "sign", "glaze-log");
  assert.ok(mark().signedUntil);
  const ready = readFileSync(join(shop.host.project, "texts/glaze-log/a-post.md"), "utf8");
  assert.match(ready, /Sign up: https:\/\/glazelog\.example\/start\nMara Lind\n/u);
  assert.match((await cli(person(), "verify", "glaze-log")).text, /signed and valid/u);

  assert.deepEqual(answerFor(shop.host.home, "The founder's name", "other"), { value: "Mara Lind", sure: true });
  assert.equal(answerFor(shop.host.home, "the signup link", "other")?.sure, false, "a link of one product is only a suggestion for the next");
  const later = await shop.call("gtm_go", { job: "pickup" });
  assert.match(later, /founder's name/u);
  assert.doesNotMatch(later, /Mara Lind/u, "agents see which blanks are known, and never the words");
});

test("the program prints how to run it each week, and starts nothing itself", async () => {
  const { text, code } = await cli({ ...person(), interactive: false }, "next", "weekly");
  assert.equal(code, 0, text);
  const folder = shop.host.project.replaceAll("\\", "/");
  if (process.platform === "win32") {
    assert.match(text, /^Register-ScheduledTask .*-Weekly -DaysOfWeek Monday.*cmd\.exe/mu);
    assert.ok(text.includes(`next --in "${folder}""'`), text);
  } else assert.ok(/crontab/u.test(text) ? text.includes(`next --in "${folder}"`) : /no program/u.test(text), text);
  assert.match(text, /never publishes/u);
});

test("after the launch, a number is compared with its threshold and becomes a proposal that the owner settles", async () => {
  const later = new Date("2026-07-21T09:00:00.000Z");
  const host = { ...shop.host, now: () => later };
  const run = (terminal: Terminal, ...args: string[]) => runCli([...args, "--in", host.project], () => host, { terminal });
  const due = (await run(person(), "next")).text;
  assert.match(due, /Activated studios was due on 2026-07-20\. Read it from: Product event/u);
  assert.match(due, /u-rush, since 2026-07-01: Studios answer within a week\. Count the answers\. If it is wrong: Write to them again\./u);
  await tools(host)["gtm_decide"]!.run({ product: "glaze-log", decision: "Assumption u-rush", why: "The answers were counted.", evidence: "results", result: "It held." });
  assert.doesNotMatch((await run(person(), "next")).text, /u-rush/u);

  const file = join(host.home, "../export.csv");
  writeFileSync(file, "Trial studios with a saved kiln schedule: 4 of 100 trial studios\n");
  const root = join(host.project, "launch/glaze-log/");
  mkdirSync(join(root, "results"), { recursive: true });
  const source = supply(join(root, "results"), file, "export", "Export of the owner", host).file;
  recordOutcome(root, {
    kind: "metric", metric: "m-activated", day: "2026-07-20", numerator: 4, denominator: 100, evidence: "market",
    source: { file: source, quote: "Trial studios with a saved kiln schedule: 4 of 100 trial studios" }, words: { numerator: "Trial studios with a saved kiln schedule", denominator: "trial studios" },
  }, host);
  const id = "glaze-log/m-activated/2026-07-20";
  const { text } = await run(person(), "next");
  assert.match(text, /Not confirmed by the owner\.[^]*hit its kill threshold of 15%[^]*Proposed: Stop this launch/u);
  const page = (): string => readFileSync(join(root, "results/proposals/m-activated.md"), "utf8");
  assert.match(page(), /waits for your decision[^]*Stop this launch[^]*4 of 100[^]*\| Result \| 4% \|[^]*\| Target \| 40% \|[^]*\| Stop at \| 15% \|[^]*next accept glaze-log\/m-activated\/2026-07-20[^]*next refuse/u);

  const plan = readFileSync(join(root, "package.json"), "utf8");
  mkdirSync(join(host.project, "launch/broken"), { recursive: true });
  writeFileSync(join(host.project, "launch/broken/package.json"), "{");
  const both = await run(person(), "next");
  assert.match(both.text, /Proposed: Stop this launch[^]*cannot be read[^]*broken/u, "one broken package does not hide the others");
  assert.equal(both.code, 1);
  rmSync(join(host.project, "launch/broken"), { recursive: true });

  assert.match((await run({ ...person(), interactive: false }, "next", "accept", id)).text, /only for a person/u);
  writeFileSync(join(root, "results/proposals/m-activated.md"), "Proposed: publish everything at once.\n");
  const accepted = (await run(person(), "next", "accept", id)).text;
  assert.match(accepted, /Accepted[^]*funnel-diagnosis[^]*Stop this launch/u, "worked out again from the sealed result, and not taken from the page");
  assert.match(page(), /accepted on 2026-07-21/u);
  assert.equal((await run(person(), "next")).text, "Nothing is due.");
  assert.equal(readFileSync(join(root, "package.json"), "utf8"), plan);
  assert.match((await run(person(), "verify", "glaze-log")).text, /fingerprint|expired|2026-07-01/u);
});
