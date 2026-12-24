import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { serve, type Tools } from "../src/mcp.ts";

const tools: Tools = {
  gtm_echo: {
    description: "Says it back", readOnly: true,
    input: { type: "object", properties: { text: { type: "string" } }, required: ["text"], additionalProperties: false },
    run: ({ text }) => ({ said: text }),
  },
  gtm_refuse: {
    description: "Refuses", readOnly: false,
    input: { type: "object", properties: {}, required: [], additionalProperties: false },
    run: () => { throw new Error("The quote is not on the page. Copy it exactly."); },
  },
  gtm_slow: {
    description: "Finishes late", readOnly: false,
    input: { type: "object", properties: { ms: { type: "number" } }, required: ["ms"], additionalProperties: false },
    run: async ({ ms }) => {
      await new Promise((done) => setTimeout(done, Number(ms)));
      return "ok";
    },
  },
};

type Reply = { id: unknown; result?: Record<string, any>; error?: { code: number; message: string } };
async function talk(...lines: (object | string)[]): Promise<Reply[]> {
  const input = new PassThrough();
  const output = new PassThrough();
  input.end(lines.map((l) => `${typeof l === "string" ? l : JSON.stringify({ jsonrpc: "2.0", ...l })}\n`).join(""));
  await serve(tools, input, output);
  output.end();
  let text = "";
  for await (const chunk of output) text += String(chunk);
  return text.split("\n").filter(Boolean).map((line) => JSON.parse(line) as Reply);
}
const call = (id: number, name: string, args: object = {}): object => ({ id, method: "tools/call", params: { name, arguments: args } });

test("a client can connect, list the tools and call one", async () => {
  const [hello, list, said] = await talk(
    { id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } },
    { method: "notifications/initialized" },
    { id: 2, method: "tools/list" },
    call(3, "gtm_echo", { text: "hi" }),
  );
  assert.equal(hello!.result!["protocolVersion"], "2025-06-18");
  assert.deepEqual(list!.result!["tools"].map((t: { name: string }) => t.name), ["gtm_echo", "gtm_refuse", "gtm_slow"]);
  assert.deepEqual(JSON.parse(said!.result!["content"][0].text), { said: "hi" });
});

test("a client that asks for an unknown version is offered the newest one we speak", async () => {
  const [hello] = await talk({ id: 1, method: "initialize", params: { protocolVersion: "2099-01-01" } });
  assert.equal(hello!.result!["protocolVersion"], "2025-11-25");
});

test("a refusal reaches the agent as text it can act on", async () => {
  const [reply] = await talk(call(1, "gtm_refuse"));
  assert.equal(reply!.result!["isError"], true);
  assert.match(reply!.result!["content"][0].text, /not on the page/u);
});

test("a call with a missing or extra field is refused before the tool runs", async () => {
  const [missing, extra] = await talk(call(1, "gtm_echo"), call(2, "gtm_echo", { text: "hi", loud: true }));
  assert.match(missing!.result!["content"][0].text, /missing "text"/u);
  assert.match(extra!.result!["content"][0].text, /unexpected "loud"/u);
});

test("an unknown method, an unknown tool and broken JSON are errors, and the server goes on", async () => {
  const replies = await talk({ id: 1, method: "server/discover" }, call(2, "constructor"), "{oops", { id: 4, method: "ping" });
  assert.deepEqual(replies.map((r) => r.error?.code), [-32601, -32602, -32700, undefined]);
});

test("a slow call does not hold up a quick one, and both are answered before the server ends", async () => {
  const replies = await talk(call(1, "gtm_slow", { ms: 30 }), call(2, "gtm_slow", { ms: 0 }));
  assert.deepEqual(replies.map((r) => r.id), [2, 1]);
});
