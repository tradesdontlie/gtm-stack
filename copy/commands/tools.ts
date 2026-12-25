import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Schema } from "../../src/schema.ts";
import { saveJson } from "../../src/workspace.ts";
import { lint } from "../gates/lint.ts";
import { wordsOf } from "../gates/words.ts";
import { diagnostic } from "../lexicon/lexicon.ts";
import { buildVoice, type Card } from "../voices/build.ts";
import { collect } from "../voices/samples.ts";
import { OWNER } from "../voices/voice.ts";
import { PERMISSIONS, type Request } from "../kernel/job.ts";
import { diagnose, diagnosisText } from "../playbooks/diagnose.ts";
import { hooks } from "../playbooks/hooks.ts";
import { edits, idle, propose, use, type Proposal } from "../playbooks/learn.ts";
import { matchPlaces, mismatchText, type Place } from "../playbooks/match.ts";
import { mine, type Origin } from "../playbooks/mine.ts";
import { need, readJson, readText, type Command } from "./command.ts";

const COPY = resolve(import.meta.dirname, "..");
const LINE: Schema = { type: "string", minLength: 1 };
const PLACES: Schema = {
  type: "object", required: ["places", "action"],
  properties: { places: { type: "array", minItems: 2, items: { type: "object", required: ["name", "text"], properties: { name: LINE, text: LINE } } }, action: { type: "array", items: LINE } },
};
const SOURCES: Schema = {
  type: "object", required: ["product", "sources"],
  properties: {
    product: LINE,
    sources: { type: "array", minItems: 1, items: { type: "object", required: ["source", "date", "permission", "text"], properties: { source: LINE, date: LINE, permission: { enum: [...PERMISSIONS] }, text: LINE } } },
  },
};

const ID: Schema = { type: "string", pattern: "^[a-z][a-z0-9-]*$" };
/** A pattern or a device comes whole. A voice or a kind of text exists already, and the proposal names what changes in it. */
const PROPOSALS: Record<Proposal["kind"], string[]> = { pattern: ["entry", "evidence"], device: ["entry"], voice: ["id", "change"], style: ["id", "change"] };
const proposalSchema = (needs: readonly string[] = []): Schema => ({
  type: "object", required: ["kind", "why", ...needs],
  properties: {
    kind: { enum: Object.keys(PROPOSALS) }, why: LINE, id: ID, evidence: { type: "array", items: LINE }, change: { type: "object" }, entry: { type: "object", required: ["id"], properties: { id: ID } },
  },
});

/** Work that ends in a report and not in a text. */
export const TOOLS: Record<string, Command> = {
  lint: {
    usage: "lint <file> [--voice id] [--channel id]", about: "Check any text against the reviewers' patterns.",
    run: (_, args, { voice, channel }) => {
      const hits = lint(readText(need(args, 0, "file")), diagnostic(), { voice, channel });
      return hits.map(({ entry, quote, permitted }) => `${permitted ? "allowed" : entry.severity}  ${entry.name}: "${quote}"${permitted ? "" : `  ${entry.fix}`}`).join("\n") || "No findings.";
    },
  },
  check: {
    usage: "check <request.json> <file with the text>", about: "Take a text that exists through the gates and name the first one that it fails.",
    run: async (engine, args) => diagnosisText(await diagnose(engine, readJson<Request>(need(args, 0, "file with the request")), readText(need(args, 1, "file with the text")).trim())),
  },
  hooks: {
    usage: 'hooks <request.json> "<element>"', about: "Write one element, such as a headline, on every angle. Twins and failures are left out.",
    run: async (engine, args) => {
      const { hooks: kept, made, twins } = await hooks(engine, readJson<Request>(need(args, 0, "file with the request")), need(args, 1, "element"));
      return [`${made} written, ${twins} twins and ${made - twins - kept.length} failures left out.`, ...kept.map(({ text, angle }) => `- ${text}\n    ${angle}`)].join("\n");
    },
  },
  match: {
    usage: "match <places.json>", about: "Follow the reader from advert to page to product, and list where the message changes.",
    run: async (engine, args) => {
      const { places, action } = readJson<{ places: Place[]; action: string[] }>(need(args, 0, "file with the places"), PLACES);
      return mismatchText(await matchPlaces(engine, places, action));
    },
  },
  mine: {
    usage: "mine <sources.json>", about: "Collect the customers' own words, each with its source, date and permission.",
    run: async (engine, args) => {
      const { product, sources } = readJson<{ product: string; sources: Origin[] }>(need(args, 0, "file with the sources"), SOURCES);
      const { phrases, dropped } = await mine(engine, product, sources);
      return [...phrases.map(({ text, about, source, date, permission }) => `- ${about}: "${text}" (${source}, ${date}, ${permission})`), `${phrases.length} phrases. ${dropped} were left out, because they do not stand in the source word for word.`].join("\n");
    },
  },
  edits: {
    usage: "edits", about: "Show what the owner changed in the drafts, job by job.",
    run: ({ host }) => edits(host).map(({ job, voice, out, in: added }) => [`${job}, ${voice}`, ...out.map((sentence) => `  - ${sentence}`), ...added.map((sentence) => `  + ${sentence}`)].join("\n")).join("\n") || "The owner has changed no draft yet.",
  },
  propose: {
    usage: "propose <proposal.json>", about: "Test a change to a pattern, a device, a voice or a kind of text. Never puts it in.",
    run: async (engine, args) => {
      const file = need(args, 0, "file with the proposal");
      const { kind } = readJson<Proposal>(file, proposalSchema());
      const { id, folder, mistakes, compare } = await propose(engine, readJson<Proposal>(file, proposalSchema(PROPOSALS[kind])));
      if (mistakes.length) return `The change fails its tests:\n${mistakes.map((line) => `- ${line}`).join("\n")}`;
      return compare ? `The pairs are ready. A person compares them in their own terminal: compare ${id}` : `The change passes its tests. The owner decides whether it goes in. The report is in ${join(folder, "report.md")}`;
    },
  },
  prune: {
    usage: "prune", about: "Name the patterns that caught nothing, or that the judge mostly set aside.",
    run: ({ host }) => {
      const all = use(host);
      return [`${all.length} patterns. These do not earn their place so far:`, ...idle(all).map(({ id, caught, upheld, dismissed }) => `- ${id}: caught ${caught} weak texts, ${upheld} upheld and ${dismissed} dismissed in the jobs here`)].join("\n");
    },
  },
  voice: {
    usage: "voice collect <list.json> --data <folder> | voice build <id> --data <folder>", about: "Fetch real samples, or build a profile from them. A person puts a profile in.",
    run: async ({ host }, [what, ...rest], { data }) => {
      if (!data) throw new Error("Name the private folder with --data. Samples never go into the repository.");
      const folder = resolve(data);
      mkdirSync(folder, { recursive: true });
      if (what === "collect") {
        const { voice, kept, problems } = await collect(folder, readText(need(rest, 0, "list")), host);
        return [`${voice}: ${kept.length} samples`, ...kept.map(({ title, text }) => `  ok ${wordsOf(text).length} words, ${title}`), ...problems.map((problem) => `  FAILED ${problem}`)].join("\n");
      }
      if (what !== "build") throw new Error("Say collect or build.");
      const cards = readJson<Card[]>(join(COPY, "voices/cards.json"));
      const id = need(rest, 0, "voice");
      return (id === "all" ? cards.map((card) => card.id) : [id]).map((each) => {
        const card = each === OWNER ? { id: OWNER, name: "The owner's own voice", family: "owner", clashes: [], names: [] } : cards.find((known) => known.id === each);
        if (!card) throw new Error(`There is no voice "${each}".`);
        try {
          const voice = buildVoice(folder, card);
          saveJson(folder, `profiles/${each}.json`, voice);
          return `${each}: ${voice.samples.length} samples, ${voice.measures?.words ?? 0} words${voice.missing ? `. ${voice.missing}` : ""}. It is in ${join(folder, `profiles/${each}.json`)} and not in use yet.`;
        } catch (error) {
          return `${each}: not built. ${(error as Error).message}`;
        }
      }).join("\n");
    },
  },
};
