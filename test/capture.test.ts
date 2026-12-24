import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type RequestListener, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { gzipSync } from "node:zlib";
import { sha256 } from "../src/canonical.ts";
import { capture, recheck, supply, type CaptureDeps } from "../src/capture.ts";
import { check } from "../src/schema.ts";
import { loadPackage } from "../src/store.ts";
import { contains, readable } from "../src/text.ts";
import type { Sealed, SourceLogEntry } from "../src/types.ts";
import { goodDraft, NOW, TEST_SEALER, writePackage } from "./support/package.ts";
import { tempFolder } from "./support/temp.ts";

const PRICE = "PotLedger costs $29 per month for one studio.";
const FILLER = "Potters use it to keep glaze recipes, kiln schedules and class lists in one place, from any phone in the studio.";
const page = (body: string): string => `<!doctype html><html><body><p>${body}</p><p>${FILLER}</p></body></html>`;

async function serve(t: TestContext, listener: RequestListener): Promise<{ url: string; host: string }> {
  const server = createServer(listener);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url: `http://${host}`, host };
}
const html = (response: ServerResponse, body: string): void => void response.setHeader("content-type", "text/html; charset=utf-8").end(body);
const emptyPackage = (): string => tempFolder("capture-");
const home = join(tempFolder("home-"), ".gtm-stack");
const deps = (more: Partial<CaptureDeps> = {}): CaptureDeps & { home: string } => ({ sealer: TEST_SEALER, now: () => NOW, home, ...more });
const log = (root: string): Sealed<SourceLogEntry>[] =>
  existsSync(join(root, "sources/log.jsonl"))
    ? readFileSync(join(root, "sources/log.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line))
    : [];
const savedNothing = (root: string): void => assert.deepEqual(existsSync(join(root, "sources")) ? readdirSync(join(root, "sources")) : [], []);

test("a captured page is saved, logged with a valid seal, and can be quoted", async (t) => {
  let seen: IncomingMessage["headers"] = {};
  const { url, host } = await serve(t, (request, response) => {
    seen = request.headers;
    html(response, page(PRICE));
  });
  const root = emptyPackage();
  const record = await capture(root, `${url}/pricing`, "rival", deps({ localServers: [host] }));
  const bytes = readFileSync(join(root, record.file));
  assert.deepEqual(record, {
    kind: "source", origin: "captured", file: "sources/rival.html", url: `${url}/pricing`, finalUrl: `${url}/pricing`,
    status: 200, at: NOW.toISOString(), sha256: sha256(bytes),
  });
  assert.ok(contains(readable(bytes), "costs $29 per month"));
  const [line, ...more] = log(root);
  assert.equal(more.length, 0);
  assert.deepEqual(check("sourceLogEntry", line), []);
  assert.equal(TEST_SEALER.valid(line!), true);
  assert.match(seen["user-agent"] ?? "", /^Mozilla\/5\.0 \(compatible; [a-z-]+\/1\.0\)$/u);
  assert.equal(seen.referer ?? seen.from ?? seen.cookie, undefined);
});

test("a log line edited by hand fails its seal, and recheck refuses to follow it", async (t) => {
  let asked = 0;
  const { url, host } = await serve(t, (_, response) => {
    asked += 1;
    html(response, page(PRICE));
  });
  const root = writePackage(goodDraft());
  const file = join(root, "sources/log.jsonl");
  writeFileSync(file, readFileSync(file, "utf8").replaceAll("https://potledger.example/pricing", `${url}/planted`));
  assert.equal(TEST_SEALER.valid(log(root)[0]!), false);
  await assert.rejects(recheck(root, deps({ localServers: [host] })), /sources\/rival\.html.*changed by hand.*Capture the page again/u);
  assert.equal(asked, 0);
});

test("a second capture of the same name keeps the first file", async (t) => {
  let price = "$29";
  const { url, host } = await serve(t, (_, response) => html(response, page(`Costs ${price} per month.`)));
  const root = emptyPackage();
  const first = await capture(root, url, "rival", deps({ localServers: [host] }));
  price = "$39";
  const second = await capture(root, url, "rival", deps({ localServers: [host] }));
  assert.deepEqual([first.file, second.file], ["sources/rival.html", "sources/rival-2.html"]);
  assert.match(readFileSync(join(root, first.file), "utf8"), /\$29/u);
  assert.match(readFileSync(join(root, second.file), "utf8"), /\$39/u);
  assert.equal(log(root).length, 2);
});

test("private, loopback and link-local addresses are refused, however they are written", async () => {
  const root = emptyPackage();
  for (const address of [
    "http://127.0.0.1/", "http://localhost/", "http://localhost./", "http://2130706433/", "http://0x7f.1/", "http://0.0.0.0/",
    "http://10.1.2.3/", "http://172.16.0.1/", "http://192.168.1.1/", "http://169.254.169.254/latest/meta-data", "http://100.64.0.1/",
    "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://[fe80::1]/", "http://[fd00::1]/", "http://[64:ff9b::7f00:1]/",
  ]) await assert.rejects(capture(root, address, "x", deps()), /private or local address/u, address);
  savedNothing(root);
});

test("the address check does not depend on who does the fetching", async () => {
  const root = emptyPackage();
  let asked = 0;
  const fake = async (): Promise<Response> => {
    asked += 1;
    return new Response(page(PRICE), { headers: { "content-type": "text/html" } });
  };
  await assert.rejects(capture(root, "http://localhost/", "x", deps({ fetch: fake })), /private or local address/u);
  assert.equal(asked, 0);
});

test("only plain web addresses without a login are accepted", async () => {
  const root = emptyPackage();
  await assert.rejects(capture(root, "file:///C:/secret.txt", "x", deps()), /http:\/\/ or https:\/\//u);
  await assert.rejects(capture(root, "potledger.example", "x", deps()), /not a full web address/u);
  await assert.rejects(capture(root, "https://ana:secret@potledger.example/", "x", deps()), (error: Error) =>
    /contains a login/u.test(error.message) && !error.message.includes("secret"));
  await assert.rejects(capture(root, "https://potledger.example/", "../x", deps()), /name/u);
  savedNothing(root);
});

test("a redirect is followed and recorded, but not to a private address", async (t) => {
  const inside = await serve(t, (_, response) => html(response, page("internal admin page")));
  const { url, host } = await serve(t, (request, response) => {
    if (request.url === "/new") return html(response, page(PRICE));
    response.writeHead(302, { location: request.url === "/old" ? "/new" : `${inside.url}/admin` }).end();
  });
  const root = emptyPackage();
  await assert.rejects(capture(root, `${url}/trap`, "rival", deps({ localServers: [host] })), /private or local address/u);
  savedNothing(root);
  const record = await capture(root, `${url}/old`, "rival", deps({ localServers: [host] }));
  assert.equal(record.origin === "captured" && record.finalUrl, `${url}/new`);
});

test("a redirect loop stops after five", async (t) => {
  let asked = 0;
  const { url, host } = await serve(t, (_, response) => {
    asked += 1;
    response.writeHead(302, { location: `/${asked}` }).end();
  });
  await assert.rejects(capture(emptyPackage(), url, "x", deps({ localServers: [host] })), /more than 5 times/u);
  assert.equal(asked, 6);
});

test("an oversized body is stopped early, with or without a stated length", async (t) => {
  let sent = 0;
  const { url, host } = await serve(t, (request, response) => {
    response.setHeader("content-type", "text/plain");
    if (request.url === "/stated") response.setHeader("content-length", 50_000_000);
    const chunk = Buffer.alloc(1_000_000, "a");
    const send = (): void => {
      while (!response.destroyed && sent < 50_000_000) {
        sent += chunk.length;
        if (!response.write(chunk)) return void response.once("drain", send);
      }
    };
    send();
  });
  const root = emptyPackage();
  for (const path of ["/stated", "/endless"]) {
    sent = 0;
    await assert.rejects(capture(root, url + path, "x", deps({ localServers: [host] })), /larger than 10 MB/u);
    assert.ok(sent < 40_000_000, `${path} sent ${sent}`);
  }
  savedNothing(root);
});

test("a compressed body is limited by its real size", async (t) => {
  const { url, host } = await serve(t, (request, response) => {
    const body = request.url === "/bomb" ? "a".repeat(30_000_000) : page(PRICE);
    response.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" }).end(gzipSync(body));
  });
  const root = emptyPackage();
  await assert.rejects(capture(root, `${url}/bomb`, "x", deps({ localServers: [host] })), /larger than 10 MB/u);
  savedNothing(root);
  const record = await capture(root, url, "rival", deps({ localServers: [host] }));
  assert.ok(contains(readable(readFileSync(join(root, record.file))), PRICE));
});

test("a slow body is stopped", async (t) => {
  const { url, host } = await serve(t, (_, response) => {
    response.setHeader("content-type", "text/html").write("<html><body>");
    const drip = setInterval(() => response.write("<p>still loading</p>"), 20);
    response.once("close", () => clearInterval(drip));
  });
  const root = emptyPackage();
  await assert.rejects(capture(root, url, "x", deps({ localServers: [host], timeoutMs: 200 })), /took longer than/u);
  savedNothing(root);
});

test("an error page, a file that is not text, and a page that needs a browser save nothing", async (t) => {
  const { url, host } = await serve(t, (request, response) => {
    if (request.url === "/gone") return void response.writeHead(404, { "content-type": "text/html" }).end(page(PRICE));
    if (request.url === "/pdf") return void response.writeHead(200, { "content-type": "application/pdf" }).end("%PDF");
    html(response, `<!doctype html><html><head><title>PotLedger</title></head><body><div id="root"></div><script>${"x();".repeat(500)}</script></body></html>`);
  });
  const root = emptyPackage();
  const attempt = (path: string): Promise<unknown> => capture(root, url + path, "x", deps({ localServers: [host] }));
  await assert.rejects(attempt("/gone"), /status 404/u);
  await assert.rejects(attempt("/pdf"), /application\/pdf.*text, HTML, JSON, CSV or XML/u);
  await assert.rejects(attempt("/app"), /needs a browser.*[Aa]sk the owner for a saved copy/u);
  savedNothing(root);
});

test("a page in an older character set is saved so that its prices can be quoted", async (t) => {
  const { url, host } = await serve(t, (_, response) =>
    void response.setHeader("content-type", "text/html; charset=windows-1252").end(Buffer.from(page("From £25 or €29 a month").replace("€", "\x80"), "latin1")));
  const root = emptyPackage();
  const record = await capture(root, url, "rival", deps({ localServers: [host] }));
  assert.ok(contains(readable(readFileSync(join(root, record.file))), "From £25 or €29 a month"));
});

test("a file from the owner is copied in and labelled as theirs", () => {
  const root = emptyPackage();
  const outside = join(tempFolder("owner-"), "Sales Export.CSV");
  writeFileSync(outside, "plan,price\nstudio,$19\n");
  const record = supply(root, outside, "sales", "Sales export from the owner", deps());
  assert.deepEqual(record, {
    kind: "source", origin: "operator-supplied", file: "sources/sales.csv", note: "Sales export from the owner",
    at: NOW.toISOString(), sha256: sha256(readFileSync(outside)),
  });
  assert.deepEqual(readFileSync(join(root, "sources/sales.csv")), readFileSync(outside));
  assert.equal(TEST_SEALER.valid(log(root)[0]!), true);
});

test("a file from inside the package, a missing file, an unreadable format and an empty note are refused", () => {
  const root = emptyPackage();
  const outside = tempFolder("owner-");
  const put = (folder: string, name: string, data: string | Uint8Array): string => {
    writeFileSync(join(folder, name), data);
    return join(folder, name);
  };
  assert.throws(() => supply(root, put(root, "notes.txt", "I wrote this"), "x", "n", deps()), /already inside the package/u);
  if (process.platform === "win32") {
    const file = join(root, "notes.txt");
    for (const same of [file[0]!.toLowerCase() + file.slice(1), file.toUpperCase()]) assert.throws(() => supply(root, same, "x", "n", deps()), /already inside the package/u);
  }
  mkdirSync(join(root, "results"));
  assert.throws(() => supply(join(root, "results"), join(root, "notes.txt"), "x", "n", deps()), /already inside the package/u, "also for results");
  assert.throws(() => supply(root, join(outside, "none.csv"), "x", "n", deps()), /no file at/u);
  assert.throws(() => supply(root, put(outside, "deck.pdf", "%PDF"), "x", "n", deps()), /Save it as/u);
  assert.throws(() => supply(root, put(outside, "wide.csv", Buffer.from("a,b", "utf16le")), "x", "n", deps()), /UTF-8/u);
  assert.throws(() => supply(root, put(outside, "ok.csv", "a,b"), "x", " ", deps()), /note/u);
  savedNothing(root);
});

test("nothing in the owner's private folder can be supplied, and the refusal does not say what is there", () => {
  const root = emptyPackage();
  const folder = join(home, "heldout");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "task-1.json"), '{"must":["Names the trap"]}');
  writeFileSync(join(folder, "task-2.pdf"), "%PDF");
  const link = join(tempFolder("link-"), "exports");
  symlinkSync(folder, link, "junction");
  const task = join(folder, "task-1.json");
  const windows = [`\\\\?\\${task}`, `//?/${task.replaceAll("\\", "/")}`, `\\\\localhost\\${task[0]}$${task.slice(2)}`, `${task}::$DATA`, task.toUpperCase()];
  const said = [task, join(link, "task-1.json"), join(folder, "../heldout/task-1.json"), join(folder, "task-2.pdf"), join(folder, "no-such-task.json"), folder, ...(process.platform === "win32" ? windows : [])]
    .map((file) => {
      try {
        return JSON.stringify(supply(root, file, "x", "n", deps()));
      } catch (error) {
        return (error as Error).message.replace(file, "FILE");
      }
    });
  assert.deepEqual([...new Set(said)], ["FILE is in the owner's private folder, and nothing in it goes into a package. Ask the owner for a file from another place."]);
  savedNothing(root);

  mkdirSync(`${home}-exports`);
  writeFileSync(join(`${home}-exports`, "june.csv"), "plan,price\nstudio,$19\n");
  assert.equal(supply(root, join(`${home}-exports`, "june.csv"), "june", "June export from the owner", deps()).file, "sources/june.csv");
});

/** The good package, with its captured page moved to a local server. */
function packageAt(url: string): string {
  const draft = goodDraft();
  const [source] = draft.sources;
  if (source?.kind === "source" && source.origin === "captured") Object.assign(source, { url, finalUrl: url });
  return writePackage(draft);
}

test("recheck records which quotes are still on the page", async (t) => {
  let asked = 0;
  const { url, host } = await serve(t, (_, response) => {
    asked += 1;
    html(response, page("PotLedger now costs $35 per month. We still track glazes on paper cards."));
  });
  const root = packageAt(`${url}/pricing`);
  const records = await recheck(root, deps({ localServers: [host] }));
  assert.deepEqual(records, [{
    kind: "recheck", file: "sources/rival.html", at: NOW.toISOString(), status: 200,
    quotesFound: ["We still track glazes on paper cards"], quotesMissing: ["PotLedger costs $29 per month"],
  }]);
  assert.equal(asked, 1, "one page behind two claims is fetched once, and the owner's file is not fetched");
  const { pkg, problems } = loadPackage(root);
  assert.deepEqual(problems, []);
  assert.equal(TEST_SEALER.valid(pkg!.sources.at(-1)!), true);
});

test("a page that is gone or does not answer is recorded with every quote missing", async (t) => {
  const { url, host } = await serve(t, (request, response) =>
    request.url === "/gone" ? void response.writeHead(410).end() : void request.socket.destroy());
  for (const [path, status] of [["/gone", 410], ["/dead", 0]] as const) {
    const [record] = await recheck(packageAt(url + path), deps({ localServers: [host] }));
    assert.equal(record?.status, status);
    assert.deepEqual(record?.quotesFound, []);
    assert.equal(record?.quotesMissing.length, 2);
  }
});
