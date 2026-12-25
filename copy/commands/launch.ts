import { join } from "node:path";
import { openPackage, save } from "../../src/workspace.ts";
import { parseAsset } from "../../src/asset-text.ts";
import { chosenIn, latest, versions } from "../kernel/job.ts";
import { openJob } from "../kernel/store.ts";
import { factsOf, marked } from "../playbooks/launch.ts";
import { need, type Command } from "./command.ts";

/** The way in and out of a launch package. */
export const LAUNCH: Record<string, Command> = {
  facts: {
    usage: "facts <product> [claim ...]", about: "Print what a launch package can prove and the owner has decided, as the facts of a request. Name more claims to add them.",
    run: ({ host }, args) => JSON.stringify(factsOf(openPackage(host, need(args, 0, "product")), host.now().toISOString().slice(0, 10), args.slice(1)), null, 2),
  },
  marked: {
    usage: "marked <job>", about: "Write a text with its claims marked, for the launch package: the one that the owner took, or else the one ranked first.",
    run: ({ host }, args) => {
      const { job, folder } = openJob(host, need(args, 0, "job"));
      const [first, ...rest] = job.ranking?.order.length ? versions(job) : [];
      const chosen = chosenIn(job);
      // Nobody waits in a launch, because the owner approves the whole package. A draft that failed a gate never gets in by itself.
      const taken = chosen ?? first;
      if (!taken) throw new Error(`No version of ${job.id} passed every gate, so leave this text out of the launch, or let the owner take one on the desk.`);
      const { text, loose } = marked(latest(taken), job.request);
      save(folder, "marked.md", `${text}\n`);
      const others = [first, ...rest].filter((draft) => draft !== undefined && draft !== taken);
      return [`${join(folder, "marked.md")}`,
        chosen ? `The ${job.picker ? "reviewer" : "owner"} took version ${taken.id}.` : `Version ${taken.id}, which was ranked first.`,
        ...(others.length ? ["The other versions, best first:", ...others.map((draft) => `- ${draft!.id}: ${parseAsset(latest(draft!)).sentences[0]?.text ?? ""}`)] : []),
        ...(loose.length ? ["These sentences rest on no fact. That is fine for a question or an invitation, and not for a statement:", ...loose.map((sentence) => `- ${sentence}`)] : [])].join("\n");
    },
  },
};
