import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { COMMANDS, runCopy } from "../../copy/cli.ts";
import { chosenIn } from "../../copy/kernel/job.ts";
import { openJob, record } from "../../copy/kernel/store.ts";
import { readText } from "../../copy/commands/command.ts";
import { restsOn } from "../../copy/gates/rests.ts";
import { proposalFolder } from "../../copy/playbooks/learn.ts";
import { costOf, submission } from "../../copy/submission.ts";
import { describe, ownerVoiceFile, voices } from "../../copy/voices/voice.ts";
import { bench, ready } from "./bench.ts";
import { request } from "./support.ts";
import { voice } from "./voices.ts";

test("a sentence rests on a fact with the same figure or two of its words", () => {
  const asked = request();
  assert.deepEqual(restsOn("The trial is free for 30 days.", asked).map(({ id }) => id), ["F4"]);
  assert.deepEqual(restsOn("It splits the pooled tips.", asked).map(({ id }) => id), ["F2"]);
  assert.deepEqual(restsOn("You will like it.", asked), []);
});

test("the submission shows the text, its evidence, the angles not used and the reviewer", async () => {
  const { engine, id } = await ready();
  const before = submission(openJob(engine.host, id));
  assert.match(before, /No draft is chosen yet/u);
  record(engine.host, id, { kind: "chosen", draft: "d2" });
  const opened = openJob(engine.host, id);
  const text = submission(opened);
  assert.match(text, /It is never posted/u);
  assert.match(text, /splits the pooled tips\. \| F1, F2 \|/u);
  assert.match(text, /Angle only: Idea 5/u);
  assert.match(text, /took it to offer: a payroll app, for owners/u);
  assert.equal(costOf(opened.folder).calls, 11);
});

test("an agent cannot adopt a voice or compare, because both ask for the ear of a person", async () => {
  const { engine, id } = await ready();
  for (const [name, { owner }] of Object.entries(COMMANDS)) {
    if (owner) await assert.rejects(runCopy([name, id, "d1"], { engineOf: () => engine, isTerminal: false }), /person at their own terminal/u);
  }
  assert.deepEqual(Object.entries(COMMANDS).filter(([, { owner }]) => owner).map(([name]) => name), ["adopt", "compare"]);
  assert.equal(chosenIn(openJob(engine.host, id).job), undefined);
});

test("the commands take a request to the owner's desk", async () => {
  const { engine } = bench();
  const file = join(engine.host.project, "request.json");
  mkdirSync(engine.host.project, { recursive: true });
  writeFileSync(file, JSON.stringify(request({ practice: true, style: "sales-email", footer: "Unsubscribe: [link]\nPostal address: [address]" })));
  const run = (...args: string[]) => runCopy(args, { engineOf: () => engine, isTerminal: false });
  const plan = await run("start", file);
  const id = /^Job (\S+)\. Show the person/u.exec(plan)![1]!;
  assert.match(plan, /2\. Idea 0 \(5%\)/u);
  assert.match(await run("status"), new RegExp(`${id}: planned`, "u"));
  assert.match(await run("go", id, "--angles", "1,2,3"), /Open it for them[^\n]*:\s+node .* desk --in/u);
  assert.match(readFileSync(await run("submission", id), "utf8"), /^# Copy for Tablepay, email/u);
  assert.match(await run(), /Commands:/u);
});

test("the owner's voice is in use only after the owner has read it and said yes", async () => {
  const { engine } = bench();
  const file = join(engine.host.project, "owner.json");
  mkdirSync(engine.host.project, { recursive: true });
  const adopt = (answer: string): Promise<string> => runCopy(["adopt", file], { engineOf: () => engine, isTerminal: true, ask: async () => answer });
  writeFileSync(file, JSON.stringify(voice({ id: "peer-note" })));
  await assert.rejects(adopt("yes"), /Only your own voice/u);
  writeFileSync(file, '{"id":"owner"}');
  await assert.rejects(adopt("yes"), /does not have the right form/u);
  writeFileSync(file, JSON.stringify(voice({ id: "owner", name: "Mine" })));
  assert.equal(await adopt("no"), "Nothing was changed.");
  assert.ok(!existsSync(ownerVoiceFile(engine.host.home)));
  assert.match(await adopt("yes"), /Your voice is in use/u);
  assert.match(describe(voices(engine.host.home).get("owner")!), /Mine/u);
});

test("a file with a mistake is named with everything that is wrong in it", async () => {
  const { engine } = bench();
  const folder = engine.host.project;
  mkdirSync(folder, { recursive: true });
  const write = (name: string, text: string): string => (writeFileSync(join(folder, name), text), join(folder, name));
  const run = (...args: string[]): Promise<string> => runCopy(args, { engineOf: () => engine, isTerminal: false });
  await assert.rejects(run("start", join(folder, "none.json")), /There is no file/u);
  await assert.rejects(run("start", folder), /is a folder/u);
  await assert.rejects(run("start", write("broken.json", "{")), /is not valid JSON/u);
  await assert.rejects(run("start", write("half.json", '{"product":"Tablepay"}')), /what[\s\S]*reader[\s\S]*facts/u);
  await assert.rejects(run("match", write("places.json", '{"places":[]}')), /right form/u);
  await assert.rejects(run("mine", write("sources.json", '{"product":"x","sources":[{"source":"s","date":"d","text":"t"}]}')), /permission/u);
  await assert.rejects(run("propose", write("proposal.json", '{"kind":"voice","id":"../../away","why":"x","change":{}}')), /right form/u);
  await assert.rejects(run("propose", write("proposal.json", '{"kind":"pattern","why":"x"}')), /right form[\s\S]*entry[\s\S]*evidence/u);
  await assert.rejects(run("propose", write("proposal.json", '{"kind":"voice","why":"x"}')), /right form[\s\S]*id[\s\S]*change/u);
  assert.throws(() => proposalFolder(engine.host, "../../away"), /is not the name of a proposal/u);
  writeFileSync(join(folder, "text.md"), '"It works,"\r\nshe said.\r\n');
  assert.equal(readText(join(folder, "text.md")), '"It works,"\nshe said.\n');
  const { language, ...rest } = request();
  await assert.rejects(run("start", write("old.json", JSON.stringify({ ...rest, language: language.map(({ text, source }) => ({ text, source })) }))), /permission/u);
  assert.match(await run("start", write("mark.json", `\uFEFF${JSON.stringify(request({ practice: true, style: "sales-email" }))}`)), /^Job /u);
});
