import assert from "node:assert/strict";
import { request as ask } from "node:http";
import { test } from "node:test";
import type { Desk, Item } from "../../copy/desk/queue.ts";
import { serveDesk, type Served } from "../../copy/desk/server.ts";
import type { Engine } from "../../copy/engine.ts";
import { chosenIn, draftOf, latest, stage } from "../../copy/kernel/job.ts";
import { openJob, record } from "../../copy/kernel/store.ts";
import { outbox } from "../../copy/outbox.ts";
import { ASK, bench, GOOD, run, type Said } from "./bench.ts";
import { plan } from "./support.ts";
import { voice } from "./voices.ts";

type Answer = { status: number; headers: Record<string, string | string[] | undefined>; body: any };
/** Plain requests, because `fetch` does not let a test pretend to be another site. */
const send = (address: string, path: string, headers: Record<string, string> = {}, body?: string): Promise<Answer> => new Promise((done, fail) => {
  const { hostname, port } = new URL(address);
  const call = ask({ hostname, port, path, method: body === undefined ? "GET" : "POST", headers }, (response) => {
    let text = "";
    response.setEncoding("utf8").on("data", (part: string) => { text += part; }).on("end", () => done({ status: response.statusCode!, headers: response.headers, body: /json/u.test(response.headers["content-type"] ?? "") ? JSON.parse(text) : text }));
  });
  call.on("error", fail).end(body);
});

type Visit = { served: Served; origin: string; cookie: string; get: (path: string) => Promise<Answer>; post: (name: string, body: object, more?: Record<string, string>) => Promise<Answer>; item: (id: string) => Promise<Item & { trouble?: string }> };
async function visit(engine: Engine): Promise<Visit> {
  const served = await serveDesk(engine);
  const { origin, pathname, search } = new URL(served.address);
  const entered = await send(served.address, pathname + search);
  assert.equal(entered.status, 303);
  const cookie = String(entered.headers["set-cookie"]).split(";")[0]!;
  const get = (path: string): Promise<Answer> => send(origin, path, { cookie });
  return {
    served, origin, cookie, get, post: (name, body, more = {}) => send(origin, `/${name}`, { cookie, origin, "content-type": "application/json", ...more }, JSON.stringify(body)),
    item: async (id) => ((await get("/desk")).body as Desk).items.find(({ job }) => job === id)!,
  };
}
const settled = async ({ item }: Visit, id: string): Promise<Item & { trouble?: string }> => {
  for (let i = 0; i < 100; i++) {
    const now = await item(id);
    if (!now.checking || now.trouble) return now;
    await new Promise((go) => setTimeout(go, 20));
  }
  throw new Error("The check never ended.");
};

const { practice: _, ...REAL } = ASK;
const COMPLETE = new Map([["peer-note", voice({ samples: Array(5).fill({ excerpt: "Hi" }) })]]);
async function waiting(said: Said = {}): Promise<{ engine: Engine; id: string }> {
  const { engine } = bench(said, { voices: COMPLETE });
  return { engine, id: (await run(engine, REAL)).id };
}

test("only the browser that opened the address once can use the desk, and no other site can", async () => {
  const { engine, id } = await waiting();
  const desk = await visit(engine);
  try {
    const { pathname, search, host } = new URL(desk.served.address);
    assert.equal((await send(desk.origin, pathname + search)).status, 403, "the address worked twice");
    assert.equal((await send(desk.origin, "/desk")).status, 403, "no cookie was needed");
    assert.equal((await send(desk.origin, "/desk", { cookie: "desk=wrong" })).status, 403);
    assert.equal((await send(desk.origin, "/desk", { cookie: desk.cookie, host: `evil.example:${host.split(":")[1]}` })).status, 403, "a name that points here was let in");
    const take = { job: id, draft: "d1", seconds: 1 };
    assert.equal((await desk.post("take", take, { origin: "https://evil.example" })).status, 403);
    assert.equal((await desk.post("take", take, { "content-type": "text/plain" })).status, 403);
    assert.equal((await desk.post("sign", take)).status, 404);
    assert.equal((await desk.post("take", { ...take, more: 1 })).status, 400);
    assert.equal(chosenIn(openJob(engine.host, id).job), undefined, "a request that was refused changed something");
    const page = await desk.get("/");
    const policy = String(page.headers["content-security-policy"]);
    const mark = /script-src 'nonce-([^']+)'/u.exec(policy)![1]!;
    assert.ok(page.body.includes(`<script nonce="${mark}">`) && !/script-src[^;]*unsafe/u.test(policy));
    assert.match(String((await send(desk.served.address, "/", { cookie: "" })).status), /403/u);
  } finally {
    await desk.served.close();
  }
  await desk.served.closed;
});

test("the page builds every text as text, and never as markup", async () => {
  const { engine } = await waiting();
  const desk = await visit(engine);
  try {
    assert.doesNotMatch((await desk.get("/")).body, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(/u);
  } finally {
    await desk.served.close();
  }
});

test("the desk shows the versions in order with what each sentence rests on", async () => {
  const { engine, id } = await waiting();
  const desk = await visit(engine);
  try {
    const [item] = ((await desk.get("/desk")).body as Desk).items;
    assert.deepEqual(item!.versions.map(({ draft }) => draft), openJob(engine.host, id).job.ranking!.order);
    assert.ok(item!.versions[0]!.sentences.some(({ text, facts }) => /splits the pooled tips/u.test(text) && facts.includes("F2")));
    assert.equal(item!.voiceConfirmed, false);
  } finally {
    await desk.served.close();
  }
});

test("the desk keeps its order while the owner decides, and somebody who waits for an answer comes first", async () => {
  const { engine, id } = await waiting();
  const on = (date: string, answer?: true) => ({ occasion: { text: "How do you split tips?", source: `https://forum.example/${date}`, date, why: "They ask.", ...(answer && { answer }) } });
  const ids = [];
  for (const more of [on("2026-12-20"), on("2026-12-21", true), on("2026-12-19", true)]) ids.push((await run(engine, { ...REAL, ...more })).id);
  const wanted = [ids[2], ids[1], id, ids[0]];
  const desk = await visit(engine);
  const order = async (): Promise<string[]> => ((await desk.get("/desk")).body as Desk).items.map(({ job }) => job);
  try {
    assert.deepEqual(await order(), wanted);
    await desk.post("take", { job: ids[1], draft: "d1", seconds: 1 });
    assert.deepEqual(await order(), wanted);
  } finally {
    await desk.served.close();
  }
});

test("the owner takes one version, takes another, and turns a job down", async () => {
  const { engine, id } = await waiting();
  const { id: other } = await run(engine, { ...REAL, note: "The second mail" });
  const desk = await visit(engine);
  try {
    assert.equal((await desk.post("take", { job: id, draft: "d2", seconds: 8 })).body.chosen, "d2");
    assert.equal((await desk.post("take", { job: id, draft: "d1", seconds: 4 })).body.chosen, "d1");
    assert.equal((await desk.post("reject", { job: other, why: "Not worth saying", seconds: 3 })).status, 200);
    assert.match((await desk.post("reject", { job: other, why: "Again", seconds: 3 })).body.error, /rejected already/u);
    assert.equal(await desk.item(other), undefined);
  } finally {
    await desk.served.close();
  }
  const { job } = openJob(engine.host, id);
  assert.deepEqual([chosenIn(job)!.id, job.seconds], ["d1", 12]);
  assert.equal(openJob(engine.host, other).job.rejected, "Not worth saying");
});

test("a changed text is checked in the background, and what it claims without a fact waits for a source", async () => {
  const { engine, id } = await waiting();
  const desk = await visit(engine);
  try {
    const { body } = await desk.post("edit", { job: id, draft: "d1", text: `${GOOD} It cuts errors by 90%.\r\n`, seconds: 20 });
    assert.deepEqual([body.checking, body.chosen, body.blocked], [true, "d1", undefined], "a text that is being checked counts as decided");

    const checked = await settled(desk, id);
    const mine = checked.versions.find(({ draft }) => draft === "d1")!;
    assert.deepEqual([checked.chosen, mine.edited, mine.text], ["d1", true, `${GOOD} It cuts errors by 90%.`]);
    assert.deepEqual(mine.answer.map(({ quote }) => quote), ["90%"]);
    assert.match(checked.blocked!, /needs a reason or a source/u);
    const vouched = (await desk.post("vouch", { job: id, quote: "90%", reason: "Error log, October 2026." })).body as Item;
    assert.equal(vouched.blocked, undefined);
    assert.match((await desk.post("edit", { job: id, draft: "d1", text: "  ", seconds: 1 })).body.error, /empty/u);
  } finally {
    await desk.served.close();
  }
});

test("a check that failed is named, and the next desk takes it up again", async () => {
  let broken = false;
  const { engine, id } = await waiting({ review: () => (broken ? "" : "[]") });
  broken = true;
  const first = await visit(engine);
  try {
    await first.post("edit", { job: id, draft: "d1", text: `${GOOD} It takes no card.`, seconds: 1 });
    const { trouble, checking } = await settled(first, id);
    assert.ok(checking);
    assert.match(trouble!, /gave no answer/u);
  } finally {
    await first.served.close();
  }
  broken = false;
  const second = await visit(engine);
  try {
    assert.equal((await settled(second, id)).chosen, "d1");
    assert.equal(latest(draftOf(openJob(engine.host, id).job, "d1")), `${GOOD} It takes no card.`);
  } finally {
    await second.served.close();
  }
});

test("a check that failed can be tried again on the same desk, and its text can be turned down", async () => {
  let broken = false;
  const { engine, id } = await waiting({ review: () => (broken ? "" : "[]") });
  broken = true;
  const desk = await visit(engine);
  try {
    await desk.post("edit", { job: id, draft: "d1", text: `${GOOD} It takes no card.`, seconds: 1 });
    assert.ok((await settled(desk, id)).trouble);
    broken = false;
    await desk.post("again", { job: id });
    const now = await settled(desk, id);
    assert.deepEqual([now.trouble, now.chosen], [undefined, "d1"]);
    broken = true;
    await desk.post("edit", { job: id, draft: "d1", text: `${GOOD} No card is asked for.`, seconds: 1 });
    assert.ok((await settled(desk, id)).trouble);
    assert.equal((await desk.post("reject", { job: id, why: "Too long", seconds: 1 })).status, 200);
  } finally {
    await desk.served.close();
  }
});

test("a text whose voice changed after the review is checked again by itself, and stays the engine's own", async () => {
  const { engine, id } = await waiting();
  const changed: Engine = { ...engine, voices: new Map([["peer-note", voice({ version: "2.0.0", samples: Array(5).fill({ excerpt: "Hi" }) })]]) };
  const desk = await visit(changed);
  try {
    assert.equal((await desk.post("take", { job: id, draft: "d1", seconds: 1 })).body.checking, true);
    const now = await settled(desk, id);
    assert.deepEqual([now.chosen, now.stale, now.blocked, now.versions.find(({ draft }) => draft === "d1")!.edited], ["d1", false, undefined, false]);
  } finally {
    await desk.served.close();
  }
  const back = await visit(engine);
  try {
    await back.get("/desk");
    assert.deepEqual([(await settled(back, id)).blocked, draftOf(openJob(engine.host, id).job, "d1").verdicts.length], [undefined, 3], "a text that was taken before is checked again when the desk opens");
  } finally {
    await back.served.close();
  }
});

test("one job that cannot be shown keeps nobody from the others", async () => {
  const { engine, id } = await waiting({ plan: (prompt) => JSON.stringify({ ...plan({ voice: prompt.includes("The other mail") ? "gone" : "peer-note" }), proof: ["F1"] }) });
  const both = new Map([...COMPLETE, ["gone", voice({ id: "gone", samples: Array(5).fill({ excerpt: "Hi" }) })]]);
  const { id: lost } = await run({ ...engine, voices: both }, { ...REAL, voice: "gone", note: "The other mail" });
  const desk = await visit(engine);
  try {
    const { items, broken } = (await desk.get("/desk")).body as Desk;
    assert.deepEqual([items.map(({ job }) => job), broken.map(({ job }) => job)], [[id], [lost]]);
  } finally {
    await desk.served.close();
  }
});

test("the desk names the places that are still empty, and a button is no such place", async () => {
  const { engine, id } = await waiting({ draft: () => `${GOOD}\n\n[Start the free trial]\n\n[Sender name]` });
  const desk = await visit(engine);
  try {
    assert.deepEqual((await desk.item(id)).versions[0]!.blanks, ["[Sender name]"]);
  } finally {
    await desk.served.close();
  }
});

test("a text may be signed with the name that the request gives, and with no other", async () => {
  const { engine, id } = await waiting();
  const { id: named } = await run(engine, { ...REAL, sender: "Sam" });
  const desk = await visit(engine);
  try {
    for (const job of [id, named]) await desk.post("edit", { job, draft: "d1", text: `${GOOD}\n\nSam`, seconds: 1 });
    assert.match((await settled(desk, id)).blocked!, /repaired first: "Sam"/u);
    assert.equal((await settled(desk, named)).blocked, undefined);
  } finally {
    await desk.served.close();
  }
});

test("time without a decision counts, and so does the number of versions that were open", async () => {
  const { engine, id } = await waiting();
  const desk = await visit(engine);
  try {
    assert.equal((await desk.post("looked", { job: id, seconds: 40 })).status, 200);
    await desk.post("take", { job: id, draft: "d1", seconds: 5, seen: 2 });
  } finally {
    await desk.served.close();
  }
  const { seconds, seen } = openJob(engine.host, id).job;
  assert.deepEqual([seconds, seen], [45, 2]);
});

test("a desk that closes waits for the text that is still being checked", async () => {
  const { engine, id } = await waiting();
  const slow: Engine = { ...engine, start: async (...given) => (await new Promise((go) => setTimeout(go, 200)), engine.start!(...given)) };
  const desk = await visit(slow);
  await desk.post("edit", { job: id, draft: "d1", text: `${GOOD} It takes no card.`, seconds: 1 });
  assert.match((await desk.post("reject", { job: id, why: "No", seconds: 1 })).body.error, /still being checked/u);
  assert.equal((await desk.post("close", {})).status, 200);
  await desk.served.closed;
  assert.equal(stage(openJob(engine.host, id).job), "yours");
});

test("one click approves: the text is ready to paste, and leaves the desk once it is posted", async () => {
  const { engine, id } = await waiting();
  const desk = await visit(engine);
  try {
    assert.match((await desk.post("posted", { job: id, where: "email" })).body.error, /Choose a version first/u);
    assert.deepEqual(outbox(engine), { ready: [], held: [] });
    const { chosen, blocked, picked } = (await desk.post("take", { job: id, draft: "d1", seconds: 1 })).body as Item;
    assert.deepEqual([chosen, blocked, picked], ["d1", undefined, false]);
    assert.deepEqual(outbox(engine), { ready: [{ job: id, channel: "email", text: `${GOOD}\n\n${REAL.footer}`, by: "owner" }], held: [] });
    assert.equal((await desk.post("posted", { job: id, where: "email" })).status, 200);
    assert.deepEqual(outbox(engine), { ready: [], held: [] });
    assert.equal(await desk.item(id), undefined);
  } finally {
    await desk.served.close();
  }
  assert.equal(stage(openJob(engine.host, id).job), "posted");
});

test("the reviewer picks the rest, leaves the owner's choice alone, and the owner can still take another version", async () => {
  const { engine, id } = await waiting();
  const { id: other } = await run(engine, { ...REAL, note: "The second mail" });
  const desk = await visit(engine);
  try {
    await desk.post("take", { job: id, draft: "d2", seconds: 1 });
    assert.equal((await desk.post("pick", {})).body.picked, 1);
    const [mine, theirs] = [await desk.item(id), await desk.item(other)];
    assert.deepEqual([mine.chosen, mine.picked, theirs.chosen, theirs.picked], ["d2", false, theirs.versions[0]!.draft, true]);
    assert.deepEqual(outbox(engine).ready.map(({ job, by }) => [job, by]).sort(), [[id, "owner"], [other, "judge"]].sort());
    const [, second] = theirs.versions;
    const now = (await desk.post("take", { job: other, draft: second!.draft, seconds: 1 })).body as Item;
    assert.deepEqual([now.chosen, now.picked], [second!.draft, false]);
  } finally {
    await desk.served.close();
  }
});

test("a text with a claim that nothing proves is held back, whoever took it", async () => {
  const { engine, id } = await waiting();
  const desk = await visit(engine);
  try {
    await desk.post("edit", { job: id, draft: "d1", text: `${GOOD} It cuts errors by 90%.`, seconds: 1 });
    await settled(desk, id);
    const { ready, held } = outbox(engine);
    assert.deepEqual([ready, held.map(({ job }) => job)], [[], [id]]);
    assert.match(held[0]!.why, /needs a reason or a source: "90%"/u);
    assert.match((await desk.post("posted", { job: id, where: "email" })).body.error, /needs a reason or a source/u);
    await desk.post("vouch", { job: id, quote: "90%", reason: "Error log, October 2026." });
    assert.equal(outbox(engine).ready.length, 1);
  } finally {
    await desk.served.close();
  }
});

test("a job without a version that passed comes last, and an answer to a message first", async () => {
  const { engine, id } = await waiting({ review: (prompt) => (prompt.includes("Mail that fails") && prompt.includes("- density:") ? JSON.stringify(["T1", "T2", "T3"].map((text) => ({ text, gate: "density", quote: "press one button", defect: "Adds nothing", severity: "major" }))) : "[]"), judge: () => "[]" });
  const { id: failed } = await run(engine, { ...REAL, note: "Mail that fails" });
  const { id: answer } = await run(engine, { ...REAL, occasion: { text: "Who splits tips?", source: "https://forum.example/t/1", date: "2026-12-20", why: "They ask.", answer: true } });
  const desk = await visit(engine);
  try {
    const { items } = (await desk.get("/desk")).body as Desk;
    assert.deepEqual(items.map(({ job, failed: isFailed }) => [job, isFailed]), [[answer, false], [id, false], [failed, true]]);
    assert.equal(items[2]!.versions.length, 1);
  } finally {
    await desk.served.close();
  }
});

test("a desk that nobody opened leaves no choice behind", async () => {
  const { engine, id } = await waiting();
  const served = await serveDesk(engine);
  await served.close();
  assert.equal(openJob(engine.host, id).entries.at(-1)!.event.kind, "ranked");
  record(engine.host, id, { kind: "chosen", draft: "d1" });
});
