import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { COMMANDS, runCopy } from "../copy/cli.ts";
import { runCli } from "../src/cli.ts";
import { LAYER_IDS, LAYERS } from "../src/layers.ts";
import { sealer } from "../src/seal.ts";
import { tools } from "../src/tools.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");
const names = (folder: string): string[] => readdirSync(join(ROOT, folder)).map((f) => basename(f, ".md")).sort();
const skills = names("skills");
const playbooks = names("skills/gtm-mode/playbooks");
const principles = names("skills/gtm-mode/principles");
const agents = names("agents");
const copyPlaybooks = names("skills/copy-mode/playbooks");
const copyRouter = read("skills/copy-mode/SKILL.md");
const router = read("skills/gtm-mode/SKILL.md");
const texts = [
  ...skills.map((s) => `skills/${s}/SKILL.md`),
  ...playbooks.map((p) => `skills/gtm-mode/playbooks/${p}.md`),
  ...principles.map((p) => `skills/gtm-mode/principles/${p}.md`),
  ...agents.map((a) => `agents/${a}.md`),
  ...names("src/prompts").map((p) => `src/prompts/${p}.md`),
  "skills/gtm-mode/worker.md", "skills/gtm-mode/models.md",
  ...copyPlaybooks.map((p) => `skills/copy-mode/playbooks/${p}.md`), ...["principles", "request", "proposal", "book"].map((p) => `skills/copy-mode/${p}.md`),
  ...names("copy/kernel/contracts").map((c) => `copy/kernel/contracts/${c}.md`),
];
const section = (text: string, from: string, to: string): string => text.slice(text.indexOf(from), text.indexOf(to));
const codeNames = (text: string): string[] => [...text.matchAll(/`([a-z][a-z-]+)`/gu)].map((m) => m[1]!);

test("the suite has the approved number of parts", () => {
  assert.equal(skills.length, 38);
  assert.equal(playbooks.length, 20);
  assert.equal(copyPlaybooks.length, 12);
  assert.equal(principles.length, 29);
});

test("the router lists every playbook and principle once, and nothing that does not exist", () => {
  const table = [...section(router, "## Playbooks", "## Always").matchAll(/\| `([a-z-]+)` \|/gu)].map((m) => m[1]!).sort();
  assert.deepEqual(table, playbooks);
  assert.deepEqual(codeNames(section(router, "## Principles", "## Workers")).sort(), principles);
});

test("the copy router lists every playbook of its own, and its principles are the shared ones", () => {
  assert.deepEqual([...copyRouter.matchAll(/\| `([a-z-]+)` \|/gu)].map((m) => m[1]!).sort(), copyPlaybooks);
  assert.deepEqual([...read("skills/copy-mode/principles.md").matchAll(/^\| `([a-z-]+)` \|/gmu)].map((m) => m[1]!).sort(), principles);
});

test("the copy router and its skills are short, because each one is read in every job", () => {
  const words = (path: string): number => read(path).replace(/^---[\s\S]*?\n---\n|<!--[\s\S]*?-->/gu, "").split(/\s+/u).filter(Boolean).length;
  assert.ok(words("skills/copy-mode/SKILL.md") <= 300, `${words("skills/copy-mode/SKILL.md")} words`);
  for (const skill of ["acceptance-first", "copy-interrogate", "draft-arena", "hook-swarm", "learn-from-edits", "message-architecture", "slop-edit", "style-rules", "voice-capture"]) {
    assert.ok(words(`skills/${skill}/SKILL.md`) <= 150, `${skill}: ${words(`skills/${skill}/SKILL.md`)} words`);
  }
});

test("every skill has a name that matches its folder and a description that says when to use it", () => {
  for (const skill of skills) {
    const head = read(`skills/${skill}/SKILL.md`).split("---")[1]!;
    assert.match(head, new RegExp(`^name: ${skill}$`, "mu"));
    const description = /^description: "?(.{40,480}?)"?$/mu.exec(head)?.[1];
    assert.ok(description, `${skill}: description missing or not 40 to 480 characters`);
  }
});

test("only the two routers start by themselves. Every other skill waits for the router or a person", () => {
  const auto = skills.filter((s) => !read(`skills/${s}/SKILL.md`).includes("disable-model-invocation: true"));
  assert.deepEqual(auto, ["copy-mode", "gtm-mode"]);
});

test("each layer has a skill that names all of its fields", () => {
  const owner = { market: "market", icp: "icp", positioning: "offer-architect", monetization: "offer-architect", channels: "channels", demand: "demand", sales: "sales", retention: "retention", learning: "learn" };
  for (const id of LAYER_IDS) {
    const text = read(`skills/${owner[id]}/SKILL.md`);
    for (const field of Object.keys(LAYERS[id].fields)) assert.ok(text.includes(`\`${field}\``), `${owner[id]} does not name ${id}.${field}`);
  }
});

test("a part named with 'the X skill' or 'run X' exists", () => {
  const known = new Set([...skills, ...playbooks, ...copyPlaybooks, ...principles, ...agents]);
  for (const path of texts) {
    for (const m of read(path).matchAll(/(?:[Rr]un|[Uu]se|with|through|to) (?:the )?`([a-z]+(?:-[a-z]+)+)`/gu)) {
      if (m[1] !== "ssh-agent" && m[1] !== "ssh-keygen") assert.ok(known.has(m[1]!), `${path} names ${m[1]}, which does not exist`);
    }
  }
});

test("no agent has a shell or a general write tool", () => {
  for (const agent of agents) {
    const tools = /^tools: (.+)$/mu.exec(read(`agents/${agent}.md`))?.[1]?.split(", ");
    assert.ok(tools?.length, `${agent} has no tool list, so it would get every tool`);
    for (const tool of tools) assert.match(tool, /^(Read|Grep|Glob|WebSearch|WebFetch|mcp__plugin_gtm-stack_gtm__gtm_[a-z]+)$/u, `${agent}: ${tool}`);
    assert.ok(!tools.some((t) => /propose|review|supply|bench/u.test(t)), `${agent} can approve, judge or vouch`);
  }
});

test("every gtm tool and command that a text names exists", async () => {
  const nowhere = { project: "", plugin: "", home: "", now: () => new Date(), sealer: sealer(new Uint8Array(32)) };
  const known = Object.keys(tools(nowhere));
  const commands = (await runCli(["--help"])).text;
  for (const path of texts) {
    for (const [name] of read(path).matchAll(/\bgtm_[a-z]+/gu)) assert.ok(known.includes(name), `${path} names ${name}`);
    for (const [, name] of read(path).matchAll(/`gtm ([a-z-]+)/gu)) assert.ok(commands.includes(`\n  ${name}`), `${path} names gtm ${name}`);
    for (const [, name] of read(path).matchAll(/`copy ([a-z-]+)/gu)) assert.ok(name === "help" || Object.hasOwn(COMMANDS, name!), `${path} names copy ${name}`);
  }
});

test("the guide names every part", async () => {
  const guide = read("docs/how-it-works.md");
  const nowhere = { project: "", plugin: "", home: "", now: () => new Date(), sealer: sealer(new Uint8Array(32)) };
  const commands = [...(await runCli(["--help"])).text.matchAll(/^ {2}([a-z][a-z-]+)/gmu)].map((m) => m[1]!);
  assert.ok(commands.length > 10);
  const parts = [...skills, ...playbooks, ...principles, ...agents, ...Object.keys(tools(nowhere)), ...commands, ...readdirSync(join(ROOT, "src")).filter((f) => f.endsWith(".ts"))];
  assert.deepEqual(parts.filter((part) => !new RegExp(`\`${part}[ \`]`, "u").test(guide)), []);
});

test("the page about copy names every playbook, skill, command, kind of text and folder of the engine", async () => {
  const page = read("docs/copy-engine.md");
  const own = readdirSync(join(ROOT, "copy"), { withFileTypes: true }).map((item) => (item.isDirectory() ? `copy/${item.name}/` : `copy/${item.name}`));
  const parts = [...copyPlaybooks, ...Object.keys(COMMANDS), ...names("copy/styles").filter((s) => s.endsWith(".json")).map((s) => basename(s, ".json")), ...own];
  assert.deepEqual(parts.filter((part) => !new RegExp(`\`${part}[ \`]`, "u").test(page)), []);
  assert.match(await runCopy(["help"]), /^Commands:/u);
});

const pages = ["README.md", "CONTRIBUTING.md", "SECURITY.md", "NOTICE.md", ...names("docs").filter((d) => d !== "pictures").map((d) => `docs/${d}.md`)];
const linksIn = (page: string): string[] => [...read(page).matchAll(/\]\(([^)]+)\)|<img src="([^"]+)"/gu)].map((m) => (m[1] ?? m[2])!);

test("every link and picture on a page leads somewhere", () => {
  const anchorsOf = (page: string): string[] => [...read(page).matchAll(/^#+ (.+)$/gmu)].map((m) => m[1]!.toLowerCase().replace(/[^\w\s-]/gu, "").trim().replace(/\s/gu, "-"));
  for (const page of pages) {
    for (const link of linksIn(page).filter((l) => !l.startsWith("http"))) {
      const [file, anchor] = link.split("#");
      const to = file ? join(dirname(page), file) : page;
      assert.ok(existsSync(join(ROOT, to)), `${page}: no file for ${link}`);
      if (anchor) assert.ok(anchorsOf(to).includes(anchor), `${page}: no heading for ${link}`);
    }
  }
});

test("a page shows pictures as images, because some GitHub apps show a Mermaid block as code", () => {
  for (const page of pages) assert.doesNotMatch(read(page), /^```mermaid/mu, page);
  const files = readdirSync(join(ROOT, "docs/pictures"));
  const drawn = files.filter((f) => f.endsWith(".png"));
  assert.deepEqual(files.filter((f) => f.endsWith(".mmd")).map((f) => f.replace(".mmd", ".png")), drawn, "each picture has its source");
  const shown = new Set(pages.flatMap(linksIn).map((l) => basename(l)));
  assert.deepEqual(drawn.filter((f) => !shown.has(f)), [], "each picture is used");
});

test("nothing keeps a reference to a tool that only pstack's host has", () => {
  for (const path of texts) assert.doesNotMatch(read(path), /\/deslop|control-ui|control-cli|AskQuestion|Bugbot|~\/\.cursor|claude-opus-5-5/u, path);
});

test("the text follows its own writing rules", () => {
  for (const path of texts.filter((p) => !p.includes("unslop"))) {
    const text = read(path);
    assert.doesNotMatch(text, /[\u2013\u2014\u2018\u2019\u201C\u201D]/u, `${path}: long dash or curly quote`);
    assert.doesNotMatch(text, /\b(?:delve|leverage|utilize|crucial|pivotal|seamless|robust)\b/iu, `${path}: a word that unslop bans`);
  }
});

test("every file adapted from pstack is listed with its source, and every listed file says so", () => {
  const list = JSON.parse(read("attribution.json")) as { files: Record<string, string[]>; copyright: string };
  assert.ok(read("LICENSE").includes(list.copyright), "Lauren Tan's notice is missing from LICENSE");
  for (const path of texts) assert.equal(read(path).includes("Lauren Tan"), path in list.files, `${path}: attribution list and file disagree`);
  for (const [path, sources] of Object.entries(list.files)) {
    assert.ok(read(path).includes("Lauren Tan"), path);
    assert.ok(sources.length > 0, path);
  }
});

test("the core has no words of a niche, so that it serves every product", () => {
  const words = names("niches").flatMap((id) => (JSON.parse(read(`niches/${id}/rules.json`)) as { words: string[] }).words);
  const nicheWord = new RegExp(`\\b(?:${words.join("|")})\\b`, "iu");
  assert.match("Ask three funded accounts.", nicheWord);
  const filesIn = (folder: string): string[] => readdirSync(join(ROOT, folder), { recursive: true, withFileTypes: true })
    .filter((item) => item.isFile()).map((item) => join(item.parentPath, item.name).slice(ROOT.length + 1));
  const core = ["skills", "agents", "src", "schema", "hooks", ".claude-plugin"].flatMap(filesIn);
  assert.ok(core.length > 100, `only ${core.length} files were read`);
  for (const path of core) assert.doesNotMatch(read(path), nicheWord, `${path} belongs to every niche. Move this to niches/`);
});
