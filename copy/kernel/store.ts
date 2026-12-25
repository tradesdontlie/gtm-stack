import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { digest } from "../../src/canonical.ts";
import type { Digest, Sealed } from "../../src/types.ts";
import { save, saveJson, type Host } from "../../src/workspace.ts";
import { apply, type Entry, type Event, type Job, type Request } from "./job.ts";

export const JOBS_FOLDER = "copy-jobs";
const FILE = "record.jsonl";
/** Names the last record, so that nobody can cut off the end unseen. */
const HEAD = "head.json";
type Head = { number: number; last: Digest };
const START = "0".repeat(64);

const NAME = /^[a-z0-9][a-z0-9-]{0,79}$/u;
export const jobFolder = (host: Pick<Host, "project">, id: string): string => {
  if (!NAME.test(id)) throw new Error(`"${id}" is not the name of a copy job.`);
  return join(host.project, JOBS_FOLDER, id);
};

/** A job counts from its first whole record. When the head names one and the records are empty, it is a job that somebody emptied. */
export const isJob = (host: Pick<Host, "project">, id: string): boolean => {
  const [file, head] = [FILE, HEAD].map((name) => join(jobFolder(host, id), name)) as [string, string];
  if (existsSync(file) && wholeLines(file).lines.length) return true;
  return existsSync(head) && !/"number":\s*0\b/u.test(readFileSync(head, "utf8"));
};
export type Opened = { job: Job; entries: Sealed<Entry>[]; folder: string };

/** Every whole line of the file. A program that was stopped while it wrote can leave half a line, and that step never happened. */
const wholeLines = (file: string): { lines: string[]; isTorn: boolean } => {
  const text = readFileSync(file, "utf8");
  const end = text.lastIndexOf("\n") + 1;
  return { lines: text.slice(0, end).split("\n").filter(Boolean), isTorn: end < text.length };
};

/** Reads a job from its records. Every record is checked: its seal, its place and whether the step was allowed. */
export function openJob(host: Pick<Host, "project" | "sealer">, id: string): Opened {
  const folder = jobFolder(host, id);
  if (!isJob(host, id)) throw new Error(`There is no copy job "${id}" in this folder.`);
  const read = <T extends object>(text: string, what: string): Sealed<T> => {
    try {
      const value = JSON.parse(text) as Sealed<T>;
      if (host.sealer.valid(value)) return value;
    } catch { /* It is no record of ours. */ }
    throw new Error(`${what} of the job "${id}" was changed by something other than this program.`);
  };
  // The head comes first, because another program can add a record between the two.
  const head = read<Head>(existsSync(join(folder, HEAD)) ? readFileSync(join(folder, HEAD), "utf8") : "", "The end");
  const entries = (existsSync(join(folder, FILE)) ? wholeLines(join(folder, FILE)).lines : []).map((line, i) => read<Entry>(line, `Record ${i + 1}`));
  let job: Job | null = null;
  let before = START;
  for (const [i, entry] of entries.entries()) {
    if (entry.number !== i + 1 || entry.before !== before) throw new Error(`Record ${i + 1} of the job "${id}" was changed by something other than this program.`);
    job = apply(job, entry.event);
    before = entry.seal;
  }
  if (!job || (entries[head.number - 1]?.seal ?? START) !== head.last) throw new Error(`The last records of the job "${id}" are gone.`);
  return { job, entries, folder };
}

// --- One at a time --------------------------------------------------------------------

function isRunning(pid: number): boolean {
  // 0 would mean every program of this group, and one of them always runs.
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Makes a file that only one program can make. The lock of a program that has ended counts for nothing. */
function take(file: string): boolean {
  try {
    writeFileSync(file, String(process.pid), { flag: "wx" });
    return true;
  } catch (error) {
    // Windows answers with the last two while a file is being removed.
    if (!["EEXIST", "EPERM", "EBUSY"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
  }
  try {
    const pid = readFileSync(file, "utf8");
    if (pid ? !isRunning(Number(pid)) : Date.now() - statSync(file).mtimeMs > MOMENT) rmSync(file, { force: true });
  } catch { /* The other program has just let go. */ }
  return false;
}

const PATIENCE = 500;
/** So long may a lock stand without the number of its program, because making it and writing into it are two steps. */
const MOMENT = 2000;
/** Takes the lock, waits for a short while if it has to, and lets go afterwards. */
function brieflyAlone<T>(file: string, work: () => T): T {
  for (let tries = 0; !take(file); tries++) {
    if (tries === PATIENCE) throw new Error(`Another program does not let go of ${file}. If none is running, delete that file.`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  }
  try {
    return work();
  } finally {
    rmSync(file, { force: true });
  }
}

/** Keeps a second program from doing the same paid work at the same time. */
export async function alone<T>(host: Pick<Host, "project">, id: string, work: () => Promise<T>): Promise<T> {
  if (!isJob(host, id)) throw new Error(`There is no copy job "${id}" in this folder.`);
  return locked(join(jobFolder(host, id), "working.lock"), `Another program is working on the job "${id}" right now. Wait until it is done.`, work);
}
/** Does the work while no other program holds this file, or says `busy`. */
export async function locked<T>(file: string, busy: string, work: () => Promise<T>): Promise<T> {
  // The second try is for a lock that a stopped program left behind.
  if (!take(file) && !take(file)) throw new Error(busy);
  try {
    return await work();
  } finally {
    rmSync(file, { force: true });
  }
}

/** Adds steps, all of them in one go or none. They are applied first, so one that is not allowed is never written. */
export function record(host: Pick<Host, "project" | "sealer" | "now">, id: string, ...events: readonly [Event, ...Event[]]): Job {
  const folder = jobFolder(host, id);
  const file = join(folder, FILE);
  // Without this, a step for a job that does not exist would leave an empty folder.
  if (!existsSync(file)) apply(null, events[0]);
  mkdirSync(folder, { recursive: true });
  return brieflyAlone(join(folder, "record.lock"), () => {
    const setHead = (head: Head): void => saveJson(folder, HEAD, host.sealer.seal<Head>(head));
    const { lines, isTorn } = existsSync(file) ? wholeLines(file) : { lines: [], isTorn: false };
    const known = lines.length ? openJob(host, id) : null;
    const next = events.reduce<Job | null>(apply, known?.job ?? null)!;
    const last = known?.entries.at(-1);
    if (isTorn) save(folder, FILE, lines.map((line) => `${line}\n`).join(""));
    if (!known) setHead({ number: 0, last: START });
    let head: Head = { number: last?.number ?? 0, last: last?.seal ?? START };
    const added = events.map((event) => {
      const entry = host.sealer.seal<Entry>({ number: head.number + 1, before: head.last, at: host.now().toISOString(), event });
      head = { number: entry.number, last: entry.seal };
      return `${JSON.stringify(entry)}\n`;
    });
    appendFileSync(file, added.join(""), { flush: true });
    setHead(head);
    return next;
  });
}

/** The same request gives the same name, so starting twice does not make two jobs. */
export const nameOf = (request: Request, from?: string): string =>
  `${request.product.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "").slice(0, 40) || "copy"}-${digest([request, from ?? null]).slice(0, 8)}`;

/** The newest job comes first. */
export function listJobs(host: Pick<Host, "project">): string[] {
  const folder = join(host.project, JOBS_FOLDER);
  if (!existsSync(folder)) return [];
  const changed = (id: string): number => statSync([FILE, HEAD].map((name) => join(folder, id, name)).find(existsSync)!).mtimeMs;
  return readdirSync(folder).filter((id) => NAME.test(id) && isJob(host, id)).sort((a, b) => changed(b) - changed(a));
}
