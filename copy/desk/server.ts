import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { check, type Schema } from "../../src/schema.ts";
import { advance, type Engine } from "../engine.ts";
import { chosenIn, type Event } from "../kernel/job.ts";
import { openJob, record } from "../kernel/store.ts";
import { hear } from "../playbooks/hear.ts";
import { deskOf, itemOf } from "./queue.ts";

// The owner's desk: one page in their own browser, served to this computer only and gone when the program ends.

const LINE: Schema = { type: "string", minLength: 1 };
const SECONDS: Schema = { type: "number", minimum: 0, maximum: 3600 };
const SEEN: Schema = { type: "integer", minimum: 1 };
/** What the page may ask for, and what it has to send along. */
const ASKS = {
  take: { type: "object", additionalProperties: false, required: ["job", "draft", "seconds"], properties: { job: LINE, draft: LINE, seconds: SECONDS, seen: SEEN } },
  edit: { type: "object", additionalProperties: false, required: ["job", "draft", "text", "seconds"], properties: { job: LINE, draft: LINE, text: LINE, seconds: SECONDS, seen: SEEN } },
  again: { type: "object", additionalProperties: false, required: ["job"], properties: { job: LINE } },
  looked: { type: "object", additionalProperties: false, required: ["job", "seconds"], properties: { job: LINE, seconds: SECONDS } },
  vouch: { type: "object", additionalProperties: false, required: ["job", "quote", "reason"], properties: { job: LINE, quote: { type: "string" }, reason: LINE } },
  reject: { type: "object", additionalProperties: false, required: ["job", "why", "seconds"], properties: { job: LINE, why: LINE, seconds: SECONDS } },
  posted: { type: "object", additionalProperties: false, required: ["job", "where"], properties: { job: LINE, where: LINE } },
  hear: { type: "object", additionalProperties: false, required: ["voice", "marked"], properties: { voice: LINE, marked: { type: "array", items: { type: "integer" } } } },
  sign: { type: "object", additionalProperties: false, required: ["jobs"], properties: { jobs: { type: "array", minItems: 1, items: LINE } } },
  close: { type: "object", additionalProperties: false },
} satisfies Record<string, Schema>;
type Asked = { job: string; draft: string; text: string; quote: string; reason: string; why: string; where: string; voice: string; seconds: number; seen?: number; marked: number[]; jobs: string[] };

export type Served = { address: string; close: () => Promise<void>; closed: Promise<void> };
type Setting = {
  /** Why nothing can be signed now. The owner can choose all the same. */
  problem?: string;
  /** Signs these jobs at the owner's terminal and says what happened. */
  sign: (jobs: string[]) => Promise<string>;
};

const MOST_BYTES = 200_000;
async function bodyOf(request: IncomingMessage): Promise<unknown> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of request as AsyncIterable<Buffer>) {
    if ((size += part.length) > MOST_BYTES) throw new Error("This is too long.");
    parts.push(part);
  }
  return JSON.parse(Buffer.concat(parts).toString("utf8"));
}

export async function serveDesk(engine: Engine, { problem, sign }: Setting): Promise<Served> {
  const { host } = engine;
  // The key opens the page once. After that a cookie does, which no other site can send and no script can read.
  let key: string | null = randomBytes(24).toString("base64url");
  const pass = randomBytes(24).toString("base64url");
  const same = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
  // Only the script with this mark runs, so words in a text can never become a program.
  const mark = randomBytes(16).toString("base64url");
  const page = readFileSync(new URL("./page.html", import.meta.url), "utf8").replace("<script>", `<script nonce="${mark}">`);
  const checks = new Map<string, Promise<unknown>>();
  const failed = new Map<string, string>();
  /** Checks an edited text while the owner goes on with the next one. */
  const checkAgain = (id: string): void => {
    failed.delete(id);
    checks.set(id, advance(engine, id).catch((error: Error) => failed.set(id, error.message)).finally(() => checks.delete(id)));
  };
  const add = (id: string, ...events: [Event, ...Event[]]): void => void record(host, id, ...events);
  const item = (id: string) => itemOf(engine, openJob(host, id).job);
  const state = () => {
    const desk = deskOf(engine, problem);
    // An edit whose check was interrupted, by a full stop of the program or by a model that gave no answer, is taken up again.
    // A text that the owner took is also checked again when the brief, a voice or a check has changed since.
    const items = desk.items.map((each) => {
      if (each.stale) add(each.job, { kind: "check again", draft: each.chosen! });
      if ((each.stale || each.checking) && !checks.has(each.job) && !failed.has(each.job)) checkAgain(each.job);
      return each.stale ? item(each.job) : each;
    });
    return { ...desk, items: items.map((each) => ({ ...each, ...(failed.has(each.job) && { trouble: failed.get(each.job) }) })) };
  };

  let isClosed = (): void => undefined;
  const closed = new Promise<void>((done) => { isClosed = done; });
  /** Waits for the texts that are still being checked, so that the owner finds them done next time. */
  const close = async (): Promise<void> => {
    await Promise.allSettled(checks.values());
    server.close(isClosed);
    server.closeAllConnections();
    await closed;
  };

  const answer: Record<keyof typeof ASKS, (asked: Asked) => unknown> = {
    take: ({ job, draft, seconds, seen }) => {
      add(job, { kind: "chosen", draft, seconds, ...(seen !== undefined && { seen }) });
      if (item(job).stale) {
        add(job, { kind: "check again", draft });
        checkAgain(job);
      }
      return item(job);
    },
    edit: ({ job, draft, text, seconds, seen }) => {
      const words = text.replaceAll("\r\n", "\n").trim();
      if (!words) throw new Error("The text is empty.");
      // The new words and the choice are one step, so a program that stops never keeps one without the other.
      const change: Event = { kind: "edited", draft, text: words, seconds };
      if (chosenIn(openJob(host, job).job)?.id === draft) add(job, change);
      else add(job, { kind: "chosen", draft, ...(seen !== undefined && { seen }) }, change);
      checkAgain(job);
      return item(job);
    },
    again: ({ job }) => {
      if (!checks.has(job)) checkAgain(job);
      return item(job);
    },
    looked: ({ job, seconds }) => (add(job, { kind: "looked", seconds }), {}),
    vouch: ({ job, quote, reason }) => (add(job, { kind: "vouched", reasons: { [quote]: reason } }), item(job)),
    reject: ({ job, why, seconds }) => {
      if (checks.has(job)) throw new Error("Your text is still being checked. Turn it down when that is done.");
      add(job, { kind: "rejected", why, seconds });
      return {};
    },
    posted: ({ job, where }) => (add(job, { kind: "posted", where }), {}),
    hear: ({ voice, marked }) => hear(engine, voice, marked),
    sign: async ({ jobs }) => {
      if (problem) throw new Error(problem);
      return { said: await sign(jobs) };
    },
    close: () => (setTimeout(() => void close(), 100), {}),
  };

  const server = createServer((request, response) => void respond(request, response).catch((error: Error) => send(response, 400, { error: error.message })));
  const send = (response: ServerResponse, status: number, body: unknown, more: Record<string, string> = {}): void => {
    const isPage = typeof body === "string";
    response.writeHead(status, {
      "content-type": isPage ? "text/html; charset=utf-8" : "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
      "content-security-policy": `default-src 'none'; script-src 'nonce-${mark}'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`, ...more,
    });
    response.end(isPage ? body : JSON.stringify(body));
  };
  const respond = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const { address, port } = server.address() as AddressInfo;
    const here = `${address}:${port}`;
    // Another site can make a name of its own point at this computer, but it cannot send this one.
    if (request.headers.host !== here) return send(response, 403, { error: "Open the address that the terminal shows." });
    const { pathname, searchParams } = new URL(request.url ?? "/", `http://${here}`);
    const given = searchParams.get("key");
    if (pathname === "/" && given !== null && key !== null && same(given, key)) {
      key = null;
      return send(response, 303, {}, { "set-cookie": `desk=${pass}; HttpOnly; SameSite=Strict; Path=/`, location: "/" });
    }
    const cookie = /(?:^|;\s*)desk=([\w-]+)/u.exec(request.headers.cookie ?? "")?.[1] ?? "";
    if (!same(cookie, pass)) return send(response, 403, { error: "This desk is open in another browser. Start it again in the terminal." });
    if (request.method === "GET" && pathname === "/") return send(response, 200, page);
    if (request.method === "GET" && pathname === "/desk") return send(response, 200, state());
    const name = pathname.slice(1);
    if (request.method !== "POST" || !Object.hasOwn(ASKS, name)) return send(response, 404, { error: "There is nothing here." });
    if (request.headers.origin !== `http://${here}` || request.headers["content-type"] !== "application/json") return send(response, 403, { error: "Only the desk itself may do this." });
    const asked = await bodyOf(request);
    const mistakes = check(ASKS[name as keyof typeof ASKS], asked, "it");
    if (mistakes.length) return send(response, 400, { error: mistakes.join("; ") });
    return send(response, 200, await answer[name as keyof typeof ASKS](asked as Asked));
  };

  await new Promise<void>((ready, fail) => server.once("error", fail).listen(0, "127.0.0.1", ready));
  return { address: `http://127.0.0.1:${(server.address() as AddressInfo).port}/?key=${key}`, close, closed };
}
