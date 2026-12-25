import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { runCopy } from "../../copy/cli.ts";
import { record } from "../../copy/kernel/store.ts";
import { factsOf, marked } from "../../copy/playbooks/launch.ts";
import { publishable } from "../../src/asset-text.ts";
import { loadPackage } from "../../src/store.ts";
import { tools } from "../../src/tools.ts";
import { goodDraft, NOW, writePackage } from "../support/package.ts";
import { workshop } from "../support/workshop.ts";
import { ready } from "./bench.ts";
import { request } from "./support.ts";

const draft = goodDraft();
draft.terms = [{ id: "refund", text: "Studios get their money back within 30 days.", why: "It answers the first doubt." }];
const root = writePackage(draft);
const pkg = loadPackage(root).pkg!;
const TODAY = NOW.toISOString().slice(0, 10);

test("a text gets what the launch can prove and what the owner decided, and no guess and no cost", () => {
  const { facts } = factsOf(pkg, TODAY);
  assert.deepEqual(facts.map(({ id }) => id).sort(), ["c-ana", "c-cheaper", "c-export", "c-paper", "c-price", "c-rival-price", "term-refund"]);
  assert.equal(facts.find(({ id }) => id === "c-ana")!.text, 'Ana Ruiz said: "Glaze Log saved my Tuesday class."');
  assert.ok(factsOf(pkg, TODAY, ["c-pilot"]).facts.some(({ id }) => id === "c-pilot"));
  assert.throws(() => factsOf(pkg, TODAY, ["c-size"]), /is a guess/u);
  assert.throws(() => factsOf(pkg, "2027-06-01", ["c-pilot"]), /out of date/u);
  assert.throws(() => factsOf(pkg, TODAY, ["c-none"]), /There is no claim/u);
});

const TEXT = `# Glaze Log for studios

Lost a glaze card again? **Glaze Log exports kiln schedules.** It costs $19 per month, and PotLedger costs $29.

- Studios get their money back within 30 days.
- "Glaze Log saved my Tuesday class." Ana Ruiz

[Save your first glaze](https://forum.example/a/)
`;

test("each sentence gets the marks of its facts, and no word changes", () => {
  const { text, loose } = marked(TEXT, { ...factsOf(pkg, TODAY), product: "Glaze Log" });
  assert.equal(publishable(text), TEXT);
  assert.match(text, /kiln schedules\.\*\* \{claim:c-export\} It costs \$19 per month, and PotLedger costs \$29\. .*\{claim:c-price\}/u);
  assert.match(text, /within 30 days\. \{term:refund\}/u);
  assert.match(text, /Ana Ruiz \{claim:c-ana\}/u);
  assert.ok(loose.includes("Lost a glaze card again?"));
  assert.deepEqual(marked("It costs $9.", { product: "X", facts: [{ id: "F1", text: "It costs $9.", source: "price page" }] }), { text: "It costs $9.", loose: ["It costs $9."] });
});

test("a launch package takes the marked text as it is", async () => {
  const { host, close } = await workshop();
  try {
    mkdirSync(join(host.project, "launch"), { recursive: true });
    cpSync(root, join(host.project, "launch/glaze-log"), { recursive: true });
    mkdirSync(join(host.plugin, "niches/pottery-studios"), { recursive: true });
    writeFileSync(join(host.plugin, "niches/pottery-studios/rules.json"), JSON.stringify({ channel: "niche", version: "1.0.0", checkedOn: "2026-06-01", expires: "2026-08-30", source: "https://forum.example/rules", words: ["pottery"], rules: [] }));
    const { text } = marked(TEXT, { ...factsOf(pkg, TODAY), product: "Glaze Log" });
    const saved = await tools(host).gtm_asset!.run({ product: "glaze-log", id: "a-new", channel: "studio-forum", text }) as { claims: string[]; terms: string[] };
    assert.ok(saved.claims.includes("c-price"));
    assert.deepEqual(saved.terms, ["refund"]);
    const printed = JSON.parse(await runCopy(["facts", "glaze-log", "c-pilot"], { engineOf: () => ({ host }), isTerminal: false }));
    assert.ok(printed.facts.length > 5 && printed.note);
  } finally {
    close();
  }
});

test("a launch takes the version that was ranked first, and the owner's choice before it", async () => {
  const asked = request({ practice: true, style: "sales-email", footer: "Unsubscribe: [link]\nPostal address: [address]" });
  const { engine, id } = await ready({ ...asked, facts: asked.facts.map((fact) => ({ ...fact, source: `claim c-${fact.id.toLowerCase()}` })) });
  const run = (): Promise<string> => runCopy(["marked", id], { engineOf: () => engine, isTerminal: false });
  const [first = "", rank = "", ...others] = (await run()).split("\n");
  assert.match(rank, /^Version d\d, which was ranked first/u);
  assert.match(others.join("\n"), /The other versions, best first:\n- d\d: \S/u);
  assert.ok(existsSync(first));
  record(engine.host, id, { kind: "chosen", draft: "d1" });
  const [file, taken] = (await run()).split("\n");
  assert.match(taken!, /^The owner took version d1\.$/u);
  assert.match(readFileSync(file!, "utf8"), /splits the pooled tips\. \{claim:c-f1\} \{claim:c-f2\}/u);
});
