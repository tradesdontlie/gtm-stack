import type { LookupAddress } from "node:dns";
import { lookup } from "node:dns/promises";
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList } from "node:net";
import { basename, dirname, extname, join } from "node:path";
import { Readable, type Transform } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { sha256 } from "./canonical.ts";
import { below, isPrivate, locate } from "./paths.ts";
import { check } from "./schema.ts";
import type { Sealer } from "./seal.ts";
import { loadPackage, RESULTS_FOLDER } from "./store.ts";
import { contains, readable } from "./text.ts";
import type { RecheckRecord, SourceLogEntry, SourceRecord } from "./types.ts";

export type CaptureDeps = {
  sealer: Sealer;
  now: () => Date;
  fetch?: typeof fetch;
  /** Hosts with port, such as `127.0.0.1:8080`, that may be local. For tests only. */
  localServers?: readonly string[];
  timeoutMs?: number;
};

const LOG = "sources/log.jsonl";
const MAX_REDIRECTS = 5;
const MAX_BYTES = 10_000_000;
const TIMEOUT_MS = 20_000;
/** Names no person, company or project. */
const USER_AGENT = "Mozilla/5.0 (compatible; page-capture/1.0)";
const FORMATS = "text, HTML, JSON, CSV or XML";
/** A page with less text than this is an empty shell that a script fills in. */
const MIN_READABLE = 100;

const EXTENSIONS: Record<string, string> = {
  "text/html": "html", "application/xhtml+xml": "html", "text/plain": "txt", "text/markdown": "txt",
  "application/json": "json", "text/csv": "csv", "application/csv": "csv", "text/xml": "xml", "application/xml": "xml",
};
const SUPPLIED = new Set([".html", ".htm", ".txt", ".md", ".json", ".csv", ".tsv", ".xml"]);

// --- Addresses ------------------------------------------------------------

const privateV4 = new BlockList();
for (const [network, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) privateV4.addSubnet(network, bits, "ipv4");

const publicV6 = new BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");
/** Ranges inside the public block that are reserved or carry an IPv4 address. */
const reservedV6 = new BlockList();
for (const [network, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) {
  reservedV6.addSubnet(network, bits, "ipv6");
}

const isPublic = ({ address, family }: LookupAddress): boolean =>
  family === 6 ? publicV6.check(address, "ipv6") && !reservedV6.check(address, "ipv6") : !privateV4.check(address, "ipv4");

function webAddress(text: string, base?: string): URL {
  if (!URL.canParse(text, base)) throw new Error(`"${text}" is not a full web address. Start it with https://.`);
  const url = new URL(text, base);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only addresses that start with http:// or https:// can be captured.");
  }
  if (url.username || url.password) throw new Error(`The address at ${url.host} contains a login. Remove it and try again.`);
  return url;
}

/** Resolves the host and refuses it when any of its addresses is not on the public internet. */
async function resolve(url: URL, localServers: readonly string[]): Promise<LookupAddress[]> {
  const host = url.hostname.replace(/^\[|\]$|\.$/gu, "");
  const addresses = await lookup(host, { all: true }).catch(() => {
    throw new Error(`The site ${url.host} could not be found. Check the address and the internet connection.`);
  });
  if (!localServers.includes(url.host) && !addresses.every(isPublic)) {
    throw new Error(`${url.host} is a private or local address, so it was not fetched. Use a public page, or ask the owner for a saved copy.`);
  }
  return addresses;
}

// --- Fetching -------------------------------------------------------------

/**
 * A fetch that connects only to the addresses already checked.
 * The built-in one would look the name up again, and the second answer could be a private address.
 */
const fetchFrom = (addresses: readonly LookupAddress[]): typeof fetch => (input, init) =>
  new Promise((done, failed) => {
    const url = new URL(String(input));
    const send = url.protocol === "https:" ? httpsRequest : httpRequest;
    const request = send(url, {
      agent: false,
      headers: init?.headers as Record<string, string>,
      signal: init?.signal ?? undefined,
      lookup: (_host, options, answer) => {
        const [first] = addresses;
        if (options.all) answer(null, [...addresses]);
        else answer(null, first!.address, first!.family);
      },
    }, (message: IncomingMessage) => {
      const status = message.statusCode ?? 0;
      // `Response` accepts no other status, and some sites answer 999 to refuse automated readers.
      if (status < 200 || status > 599) {
        message.destroy();
        return failed(new Error(`${url.host} refused the request with status ${status}.`));
      }
      const headers = Object.entries(message.headers).flatMap(([name, value]) => (typeof value === "string" ? [[name, value] as [string, string]] : []));
      const empty = status === 204 || status === 205 || status === 304;
      if (empty) message.resume();
      done(new Response(empty ? null : (Readable.toWeb(message) as ReadableStream<Uint8Array>), { status, headers }));
    });
    request.on("error", failed).end();
  });

const DECODERS: Record<string, () => Transform> = { gzip: createGunzip, br: createBrotliDecompress, deflate: createInflate };

async function readBody(response: Response, decode: boolean): Promise<Buffer> {
  const tooLarge = (): Error => new Error("The page is larger than 10 MB. Ask the owner for a saved copy of the part that matters.");
  if (Number(response.headers.get("content-length")) > MAX_BYTES) throw tooLarge();
  const encoding = decode ? response.headers.get("content-encoding")?.toLowerCase() : undefined;
  let body: AsyncIterable<Uint8Array> = response.body ?? Readable.from([]);
  if (encoding && encoding !== "identity") {
    const decoder = DECODERS[encoding];
    if (!decoder) throw new Error(`The page is compressed as "${encoding}", which cannot be read here. Ask the owner for a saved copy.`);
    const raw = Readable.from(body);
    const plain = decoder();
    raw.once("error", (error) => plain.destroy(error));
    plain.once("close", () => raw.destroy());
    body = raw.pipe(plain);
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of body) {
    size += chunk.length;
    if (size > MAX_BYTES) throw tooLarge();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** `readable` expects UTF-8, so a page in another character set is saved as UTF-8. */
function asUtf8(bytes: Buffer, contentType: string): Buffer {
  const declared = /charset\s*=\s*["']?([\w-]+)/iu;
  const charset = (declared.exec(contentType) ?? declared.exec(bytes.subarray(0, 2048).toString("latin1")))?.[1] ?? "utf-8";
  if (/^utf-?8$/iu.test(charset)) return bytes;
  try {
    // In two steps, because Node 22 reads windows-1252 as latin1 in one, and that loses the euro sign.
    const decoder = new TextDecoder(charset);
    return Buffer.from(decoder.decode(bytes, { stream: true }) + decoder.decode());
  } catch {
    throw new Error(`The page uses the unknown character set "${charset}". Ask the owner for a saved copy.`);
  }
}

type Answer = { url: string; status: number; page: { extension: string; bytes: Buffer } | null };

async function follow(start: URL, deps: CaptureDeps, signal: AbortSignal): Promise<Answer> {
  let url = start;
  for (let redirects = 0; ; redirects += 1) {
    const addresses = await resolve(url, deps.localServers ?? []);
    const response = await (deps.fetch ?? fetchFrom(addresses))(url, { redirect: "manual", signal, headers: { "user-agent": USER_AGENT, accept: "*/*" } });
    const { status } = response;
    const location = response.headers.get("location");
    if ([301, 302, 303, 307, 308].includes(status) && location) {
      await response.body?.cancel();
      if (redirects === MAX_REDIRECTS) throw new Error(`${start.host} redirected more than ${MAX_REDIRECTS} times. Capture the final address instead.`);
      url = webAddress(location, url.href);
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      return { url: url.href, status, page: null };
    }
    const contentType = response.headers.get("content-type") ?? "";
    const type = contentType.split(";")[0]!.trim().toLowerCase();
    const extension = EXTENSIONS[type] ?? (type.endsWith("+json") ? "json" : type.endsWith("+xml") ? "xml" : undefined);
    if (!extension) {
      await response.body?.cancel();
      throw new Error(`The address returns ${type || "a file of unknown type"}. Only ${FORMATS} can be captured. Ask the owner for a copy saved as text.`);
    }
    // The built-in fetch has already undone any compression.
    const bytes = asUtf8(await readBody(response, deps.fetch === undefined), contentType);
    return { url: url.href, status, page: { extension, bytes } };
  }
}

async function visit(url: URL, deps: CaptureDeps): Promise<Answer> {
  const timeoutMs = deps.timeoutMs ?? TIMEOUT_MS;
  const signal = AbortSignal.timeout(timeoutMs);
  const late = new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
  try {
    return await Promise.race([follow(url, deps, signal), late]);
  } catch (error) {
    if (signal.aborted) throw new Error(`${url.host} took longer than ${timeoutMs / 1000} seconds. Try again later, or ask the owner for a saved copy.`);
    const code = (error as NodeJS.ErrnoException).code;
    throw code ? new Error(`${url.host} did not answer properly (${code}). Try again later, or ask the owner for a saved copy.`) : error;
  }
}

// --- Writing --------------------------------------------------------------

/** Saves under a name no earlier file has, and returns the path inside the package. */
function save(root: string, name: string, extension: string, bytes: Uint8Array): string {
  mkdirSync(join(root, "sources"), { recursive: true });
  for (let copy = 1; ; copy += 1) {
    const file = `sources/${name}${copy === 1 ? "" : `-${copy}`}.${extension}`;
    try {
      writeFileSync(join(root, file), bytes, { flag: "wx", flush: true });
      return file;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
}

/** Call this after the file it describes is on disk. A crash in between leaves a file that nothing can cite. */
function log(root: string, sealer: Sealer, entry: SourceLogEntry): void {
  appendFileSync(join(root, LOG), `${JSON.stringify(sealer.seal(entry))}\n`, { flush: true });
}

function checkTarget(root: string, name: string): void {
  if (!existsSync(root)) throw new Error(`There is no launch package at ${root}.`);
  if (check("id", name).length) throw new Error(`"${name}" cannot be used as a name. Use small letters, digits and hyphens.`);
}

export async function capture(root: string, url: string, name: string, deps: CaptureDeps): Promise<SourceRecord> {
  checkTarget(root, name);
  const start = webAddress(url);
  const answer = await visit(start, deps);
  if (!answer.page) throw new Error(`${start.host} answered with status ${answer.status}, so nothing was saved. Check the address in a browser.`);
  const { bytes, extension } = answer.page;
  if (readable(bytes).length < (extension === "html" ? MIN_READABLE : 1)) {
    throw new Error(`${start.host} sent almost no readable text, because the page needs a browser to fill it in. Ask the owner for a saved copy.`);
  }
  const file = save(root, name, extension, bytes);
  const record: SourceRecord = {
    kind: "source", origin: "captured", file, url: start.href, finalUrl: answer.url,
    status: answer.status, at: deps.now().toISOString(), sha256: sha256(bytes),
  };
  log(root, deps.sealer, record);
  return record;
}

/** Copies in a file the owner handed over. */
export function supply(root: string, file: string, name: string, note: string, deps: Pick<CaptureDeps, "sealer" | "now"> & { home: string }): SourceRecord {
  checkTarget(root, name);
  if (!note.trim()) throw new Error("Add a note that says what the file is and who gave it.");
  const real = locate(file);
  // First of all, so that no answer tells an agent which held-out tasks there are.
  if (isPrivate(locate(deps.home), real)) throw new Error(`${file} is in the owner's private folder, and nothing in it goes into a package. Ask the owner for a file from another place.`);
  if (!existsSync(real) || !statSync(real).isFile()) throw new Error(`There is no file at ${file}.`);
  if (below(locate(basename(root) === RESULTS_FOLDER ? dirname(root) : root), real) !== null) {
    throw new Error(`${file} is already inside the package. Only a file the owner gave you from outside can be added.`);
  }
  const extension = extname(real).toLowerCase();
  if (!SUPPLIED.has(extension)) throw new Error(`${file} cannot be read as text. Save it as ${FORMATS} first.`);
  if (statSync(real).size > MAX_BYTES) throw new Error(`${file} is larger than 10 MB. Save only the part that matters.`);
  const bytes = readFileSync(real);
  if (!isUtf8Text(bytes)) throw new Error(`${file} is not UTF-8 text. Save it again and choose UTF-8 as the encoding.`);
  const record: SourceRecord = {
    kind: "source", origin: "operator-supplied", file: save(root, name, extension.slice(1), bytes), note: note.trim(),
    at: deps.now().toISOString(), sha256: sha256(bytes),
  };
  log(root, deps.sealer, record);
  return record;
}

function isUtf8Text(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/** Fetches every captured page behind a measured claim again, and records which quotes are still there. */
export async function recheck(root: string, deps: CaptureDeps): Promise<RecheckRecord[]> {
  const { pkg, problems } = loadPackage(root);
  if (!pkg) throw new Error(`The package cannot be read: ${problems.map((p) => `${p.where}: ${p.message}`).join("; ")}`);
  const quotes = new Map<string, Set<string>>();
  for (const claim of pkg.claims.values()) {
    if (claim.class !== "measured") continue;
    quotes.set(claim.source.file, (quotes.get(claim.source.file) ?? new Set()).add(claim.source.quote));
  }
  const pages = [...quotes].flatMap(([file, wanted]) => {
    const source = pkg.sources.findLast((entry) => entry.kind === "source" && entry.file === file);
    if (!source) return [];
    // An unsealed line could point the check at a page someone wrote to pass it.
    if (!deps.sealer.valid(source)) throw new Error(`The log entry for ${file} was changed by hand. Capture the page again.`);
    return source.kind === "source" && source.origin === "captured" ? [{ file, url: source.url, wanted: [...wanted] }] : [];
  });
  return Promise.all(pages.map(async ({ file, url, wanted }) => {
    // Status 0 means no usable answer. It is recorded, so an older success cannot stand in for it.
    const { status, page } = await visit(webAddress(url), deps).catch(() => ({ status: 0, page: null }));
    const text = page ? readable(page.bytes) : "";
    const record: RecheckRecord = {
      kind: "recheck", file, at: deps.now().toISOString(), status,
      quotesFound: wanted.filter((quote) => contains(text, quote)),
      quotesMissing: wanted.filter((quote) => !contains(text, quote)),
    };
    log(root, deps.sealer, record);
    return record;
  }));
}
