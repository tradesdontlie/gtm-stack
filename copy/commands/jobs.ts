import { statSync } from "node:fs";
import { join, resolve } from "node:path";
import { inParallel } from "../../src/parallel.ts";
import { save } from "../../src/workspace.ts";
import { advance, begin, confirm, mustBeComplete, run, type Engine } from "../engine.ts";
import { chosenIn, stage, type Job, type Request, type Stage } from "../kernel/job.ts";
import { callsUsed, MOST_CALLS } from "../kernel/ask.ts";
import { jobFolder, listJobs, locked, openJob, record } from "../kernel/store.ts";
import { outbox } from "../outbox.ts";
import { isStale, pickBest } from "../playbooks/approve.ts";
import { BOOK, outdated, renewed, scout, scoutFolder, SIGNALS, unfinished, type Book, type Signal } from "../playbooks/fill.ts";
import { workFolder } from "../playbooks/desk.ts";
import { prepareTests } from "../playbooks/hear.ts";
import { costOf, submission, summary } from "../submission.ts";
import { jobsOf, pace } from "../taste.ts";
import { need, readJson, type Command } from "./command.ts";

const STALE_DAYS = 14;
/** How many models run at the same time is limited further down. This only takes the first jobs to their end before the last ones start. */
const JOBS_AT_ONCE = 6;
/** So many texts one run puts on the desk, unless the person names another number. */
const MOST = 20;
const CLI = resolve(import.meta.dirname, "../cli.ts");

/** Texts of one campaign tell one story. The same fact, promise of a price or name of the product cannot differ between them. */
export function conflicts(requests: readonly Request[]): string[] {
  const facts = new Map<string, string>();
  return requests.flatMap(({ product, facts: own }) => [
    ...(product === requests[0]!.product ? [] : [`${product} and ${requests[0]!.product} are two products.`]),
    ...own.flatMap(({ id, text }) => {
      const known = facts.get(id) ?? text;
      facts.set(id, known);
      return known === text ? [] : [`The fact ${id} says "${known}" in one request and "${text}" in another.`];
    }),
  ]);
}

/** Starts every request, or none when one of them is not complete or contradicts another. */
function started(engine: Engine, files: readonly string[], from?: string): string[] {
  need(files, 0, "file with the request");
  const requests = files.map((file) => mustBeComplete(engine, readJson<Request>(file)));
  const odd = conflicts(requests);
  if (odd.length) throw new Error(`These texts contradict one another:\n${odd.map((line) => `- ${line}`).join("\n")}`);
  return [...new Set(requests.map((request) => begin(engine, request, from).id))];
}

/** What was decided before, or null. */
const decided = (job: Job): string | null =>
  job.rejected !== undefined ? `You turned it down: ${job.rejected}` : job.posted !== undefined ? "It is posted." : !chosenIn(job) ? null : job.picker ? "The reviewer picked a version." : "You took a version.";

type Way = { from?: number; calls?: number; usd?: number; pick?: boolean | undefined };
/** Takes every job to the desk without a question. One that fails stops no other, and is named at the end. `calls` and `usd` are what it took to find them. With `pick`, the reviewer's first version stands. */
async function toDesk(engine: Engine, ids: readonly string[], { from = Date.now(), pick = false, ...scouted }: Way = {}): Promise<string> {
  const failed: string[] = [];
  const all = (await inParallel(ids, JOBS_AT_ONCE, async (id) => {
    try {
      return [await run(engine, id)];
    } catch (error) {
      failed.push(`- ${id}: ${(error as Error).message}`);
      return [];
    }
  })).flat();
  const jobs = all.filter((job) => stage(job) === "yours" && !chosenIn(job));
  const closed = all.flatMap((job) => (decided(job) === null ? [] : [`- ${job.id}: ${decided(job)}`]));
  // A voice test that cannot be made is no reason to hold the texts back.
  await prepareTests(engine, jobsOf(engine.host)).catch((error: Error) => failed.push(`- The blind test of a voice: ${error.message}`));
  const passed = jobs.map(({ ranking }) => ranking!.order.length).filter((n) => n > 0);
  const costs = ids.map((id) => costOf(jobFolder(engine.host, id)));
  const sum = (key: "calls" | "usd"): number => costs.reduce((all, cost) => all + cost[key], scouted[key] ?? 0);
  const wait = jobs.length - passed.length;
  const picked = pick ? jobs.filter(({ id }) => pickBest(engine, id)).length : 0;
  return [
    `${passed.length} of ${ids.length} texts are on the desk, with ${passed.reduce((all, n) => all + n, 0)} versions that passed every gate.${wait ? ` ${wait} more had no such version and wait there with what is wrong.` : ""}`,
    `${((Date.now() - from) / 60_000).toFixed(1)} minutes, ${sum("calls")} model calls, $${sum("usd").toFixed(2)}.`,
    ...(picked ? [`The reviewer picked the best version of ${picked}. "outbox" lists what is ready to paste, and the desk still changes any of it.`] : []),
    ...(failed.length ? ["These did not finish. The same command takes them up again:", ...failed] : []),
    ...(closed.length ? ["These were decided before. Change the request to have a new text:", ...closed] : []),
    ...(jobs.length ? [`The person decides on one page. Open it for them, or give them the command:\n  node "${CLI}" desk --in "${engine.host.project}"`] : []),
  ].join("\n");
}

/** From a request to the owner's desk. */
export const JOBS: Record<string, Command> = {
  fill: {
    usage: `fill <book.json> [signals.json] [--most ${MOST}] [--pick]`, about: "Find what is worth writing, write it, check it, and put the versions on the desk. Asks nothing. With --pick, the reviewer takes the best version of each.",
    run: async (engine, args, { most = String(MOST), pick }) => {
      const book = readJson<Book>(need(args, 0, "file with the book"), BOOK);
      const signals = args[1] === undefined ? [] : readJson<Signal[]>(args[1], SIGNALS);
      if (!/^[1-9]\d?$/u.test(most)) throw new Error("--most takes a number from 1 to 99.");
      const from = Date.now();
      const costs = (): { calls: number; usd: number } => costOf(scoutFolder(engine, book));
      const before = costs();
      const { ids, went, old } = await locked(join(workFolder(engine.host, "fill", book.product), "scout.lock"), "Another program is looking for openings right now. Wait until it is done.", async () => {
        const jobs = jobsOf(engine.host);
        const old = outdated(book, jobs).map(({ id }) => id);
        const isOpen = (id: string): boolean => (["requested", "planned", "working"] as Stage[]).includes(stage(openJob(engine.host, id).job)) && callsUsed(jobFolder(engine.host, id)) < MOST_CALLS;
        // The book may say something else by now, and a text gets the facts of today. The same request is the same job.
        const again = unfinished(book, jobs).filter(({ id }) => isOpen(id)).flatMap(({ request }) => renewed(book, request) ?? []);
        const open = [...new Set(again.map((request) => begin(engine, request).id))].filter(isOpen).slice(0, Number(most));
        if (open.length) return { ids: open, went: true, old };
        const requests = await scout(engine, book, signals, Number(most), jobs);
        for (const request of requests) mustBeComplete(engine, request);
        return { ids: requests.map((request) => begin(engine, request).id), went: false, old };
      });
      const { calls, usd } = costs();
      return [
        ids.length ? await toDesk(engine, ids, { from, calls: calls - before.calls, usd: usd - before.usd, pick }) : "Nothing new is worth writing. Add messages or facts, and run it again.",
        ...(went ? ["These came from a run that did not finish. Run it again to look for new ones."] : []),
        ...(old.length ? [`The facts in the book have changed since ${old.length === 1 ? "this text was" : "these texts were"} written, so read ${old.length === 1 ? "it" : "them"} with care or turn ${old.length === 1 ? "it" : "them"} down: ${old.join(", ")}`] : []),
      ].join("\n");
    },
  },
  run: {
    usage: "run <request.json ...> [--pick]", about: "Write and check one text, or several that share their facts, and put the versions on the desk. Asks nothing.",
    run: (engine, args, { from, pick }) => toDesk(engine, started(engine, args, from), { pick }),
  },
  start: {
    usage: "start <request.json ...>", about: "Only plan: reader, promise, criteria, voice and eight angles.",
    run: async (engine, args, { from }) => {
      const ids = started(engine, args, from);
      await inParallel(ids, JOBS_AT_ONCE, (id) => advance(engine, id));
      return ids.map((id) => summary(openJob(engine.host, id))).join("\n\n");
    },
  },
  go: {
    usage: "go <job ...> [--angles 1,4,6] [--pick]", about: "Go on from a plan. Without angles the judge picks five, and one writer finds a way in alone.",
    run: async (engine, given, { angles, pick }) => {
      need(given, 0, "job");
      const args = [...new Set(given)];
      if (angles && args.length > 1) throw new Error("Angles belong to one job. Run each job by itself.");
      if (angles && stage(openJob(engine.host, args[0]!).job) === "planned") await confirm(engine, args[0]!, angles.split(",").map(Number));
      return toDesk(engine, args, { pick });
    },
  },
  pick: {
    usage: "pick [job ...]", about: "Let the reviewer take the best version of these jobs, or of every one that nobody has decided.",
    run: async (engine, given) => {
      const picked = (given.length ? [...new Set(given)] : listJobs(engine.host)).filter((id) => pickBest(engine, id));
      const old = picked.filter((id) => isStale(engine, openJob(engine.host, id).job));
      await inParallel(old, JOBS_AT_ONCE, (id) => {
        record(engine.host, id, { kind: "check again", draft: chosenIn(openJob(engine.host, id).job)!.id });
        return advance(engine, id);
      });
      return picked.length ? `The reviewer picked the best version of ${picked.length}:\n${picked.map((id) => `- ${id}`).join("\n")}\n"outbox" lists what is ready to paste.` : "Nothing is left to pick. Every text is decided, not finished, or has no version that passed.";
    },
  },
  status: {
    usage: "status [job]", about: "Show one job, or all of them with the stale ones marked.",
    run: ({ host }, [id]) => {
      if (id) return summary(openJob(host, id));
      const lines = listJobs(host).map((each) => {
        const days = Math.floor((host.now().getTime() - statSync(join(jobFolder(host, each), "record.jsonl")).mtimeMs) / 86_400_000);
        return `${each}: ${stage(openJob(host, each).job)}${days >= STALE_DAYS ? `, untouched for ${days} days` : ""}`;
      });
      return lines.join("\n") || "There are no copy jobs in this folder.";
    },
  },
  submission: {
    usage: "submission <job>", about: "Write the text with its reasons, evidence and open findings to a file.",
    run: ({ host }, args) => {
      const opened = openJob(host, need(args, 0, "job"));
      save(opened.folder, "submission.md", submission(opened));
      return join(opened.folder, "submission.md");
    },
  },
  outbox: {
    usage: "outbox", about: "List the texts that are ready to paste, as JSON, and what holds the others back. Posts nothing.",
    run: (engine) => JSON.stringify(outbox(engine), null, 2),
  },
  pace: {
    usage: "pace", about: "Show how much of the person's time each approved text took, and how often the first version was the right one.",
    run: ({ host }) => {
      const { decided, taken, first, byLuck, edited, minutes } = pace(jobsOf(host));
      if (!decided) return "You have decided nothing on the desk yet.";
      return [
        `${decided} decided, ${taken} taken, ${edited} of them changed.`, `${minutes.toFixed(1)} minutes on the desk${taken ? `, ${(minutes / taken).toFixed(1)} for each text that was taken` : ""}.`,
        `The first version was taken ${first} times. If the order said nothing, it would be about ${byLuck.toFixed(1)}.`,
      ].join("\n");
    },
  },
};
