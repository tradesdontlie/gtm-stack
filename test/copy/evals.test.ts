import assert from "node:assert/strict";
import { test } from "node:test";
import { codeFindings, type Engine } from "../../copy/engine.ts";
import { strong, weak } from "../../copy/evals/known.ts";
import { briefOf, hits, score, spoil } from "../../copy/evals/planted.ts";
import { lint } from "../../copy/gates/lint.ts";
import { GATES, isSerious } from "../../copy/kernel/job.ts";
import { diagnostic } from "../../copy/lexicon/lexicon.ts";
import { localHost } from "../../src/host.ts";
import { tempFolder } from "../support/temp.ts";
import { finding } from "./support.ts";

const engine = (): Engine => ({ host: { ...localHost(tempFolder("evals")), now: () => new Date("2026-12-24T12:00:00Z") } });

test("the weak set has three texts for each gate, and code catches the ones that need no reader", () => {
  for (const gate of GATES) assert.equal(weak().filter((each) => each.gate === gate).length, 3, gate);
  for (const { id, brief, gate, text } of weak().filter(({ by }) => by === "code")) {
    const caught = codeFindings(briefOf(engine(), brief), text).filter((each) => each.ruling === "upheld" && isSerious(each));
    assert.ok(caught.some((each) => each.gate === gate), `${id}: ${caught.map((each) => each.gate).join(", ") || "nothing"}`);
  }
});

test("code by itself stops none of the strong texts", () => {
  const blocking = diagnostic().filter(({ blocks }) => blocks);
  assert.ok(strong().length >= 50);
  for (const { id, brief, voice, text } of strong()) {
    const found = brief ? codeFindings(briefOf(engine(), brief), text).filter((each) => each.ruling === "upheld" && isSerious(each) && !each.owner).map(({ quote, defect }) => `${quote}: ${defect}`)
      : lint(text, blocking, { voice }).filter(({ permitted }) => !permitted).map(({ quote }) => quote);
    assert.deepEqual(found, [], id);
  }
});

test("a planted defect is exactly what the edit changed", () => {
  const clean = "It copies files every hour. It keeps them for 7 years. You test it once. Then you stop thinking about it.";
  const edits = [
    { gate: "veracity", old: "every hour", new: "every hour, as insurers ask" }, { gate: "density", old: "7 years.", new: "7 years. They stay that long." },
    { gate: "voice", old: "You test it once.", new: "One tests it once." }, { gate: "slop", old: "stop thinking", new: "finally stop thinking" }, { gate: "clarity", old: "not there", new: "x" },
  ];
  const { spoiled, defects } = spoil(clean, JSON.stringify(edits));
  assert.equal(spoiled, "It copies files every hour, as insurers ask. It keeps them for 7 years. They stay that long. One tests it once. Then you finally stop thinking about it.");
  assert.deepEqual(defects.map(({ quote }) => quote), ["hour, as insurers ask", "They stay that long.", "One tests", "finally"]);
});

test("a finding hits a defect when both are about the same words", () => {
  const defect = { gate: "density" as const, quote: "Throughout that time, every version stays stored." };
  assert.ok(hits({ quote: "every version stays stored" }, defect, ""));
  assert.ok(!hits({ quote: "It keeps each version for 7 years." }, defect, ""));
  const term = { gate: "clarity" as const, quote: "holds your files to a one-hour RPO" };
  assert.ok(hits({ quote: "RPO" }, term, "It copies your files every hour."), "one word can be the whole defect");
  assert.ok(!hits({ quote: "files" }, term, "It copies your files every hour."), "a word that was there before is none");
  const pair = { id: "a", style: "x", clean: "", spoiled: "", defects: [defect] };
  const { gates, alarms } = score([pair], new Map([["a", { found: [finding({ quote: "every version stays stored", severity: "minor" })], clean: [finding({ quote: "Text" })] }]]));
  assert.equal(gates.find(({ gate }) => gate === "density")!.found, 0, "nobody acts on a small point");
  assert.equal(alarms.length, 1);
});
