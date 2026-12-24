import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { check, type Schema } from "./schema.ts";

/** A tool the agents may call. `run` returns plain data or throws an error whose message says what to fix. */
export type Tool = {
  description: string;
  input: { type: "object"; properties: Record<string, Schema>; required: string[]; additionalProperties: false };
  readOnly: boolean;
  run(input: Record<string, unknown>): unknown | Promise<unknown>;
};
export type Tools = Readonly<Record<string, Tool>>;

type Request = { jsonrpc: "2.0"; id?: string | number; method: string; params?: Record<string, unknown> };

const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const PARSE_ERROR = -32700;

class RpcError extends Error {
  readonly code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

async function answer(tools: Tools, { method, params = {} }: Request): Promise<unknown> {
  switch (method) {
    case "initialize": {
      const wanted = String(params["protocolVersion"]);
      return {
        protocolVersion: VERSIONS.includes(wanted) ? wanted : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: "gtm", version: "0.1.0" },
      };
    }
    case "ping":
      return {};
    case "tools/list":
      return {
        tools: Object.entries(tools).map(([name, tool]) => ({
          name, description: tool.description, inputSchema: tool.input, annotations: { readOnlyHint: tool.readOnly },
        })),
      };
    case "tools/call": {
      const name = String(params["name"]);
      const tool = Object.hasOwn(tools, name) ? tools[name] : undefined;
      if (!tool) throw new RpcError(INVALID_PARAMS, `There is no tool named ${name}.`);
      try {
        const input = (params["arguments"] ?? {}) as Record<string, unknown>;
        const mistakes = check(tool.input, input);
        if (mistakes.length) throw new Error(`${name} was called with a mistake:\n${mistakes.join("\n")}`);
        const result = await tool.run(input);
        return { content: [{ type: "text", text: typeof result === "string" ? result : JSON.stringify(result, null, 1) }] };
      } catch (error) {
        // The agent must see why a tool refused, so a refusal is a result and not a protocol error.
        return { isError: true, content: [{ type: "text", text: (error as Error).message }] };
      }
    }
    default:
      throw new RpcError(METHOD_NOT_FOUND, `Method not found: ${method}`);
  }
}

/**
 * Serves the tools over newline-delimited JSON-RPC, the MCP stdio transport. A slow call does not hold up the others.
 * So a tool that waits must do its reading and writing of the package in one go after its last `await`.
 */
export async function serve(tools: Tools, input: Readable, output: Writable): Promise<void> {
  const send = (message: object): void => void output.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  const running = new Set<Promise<void>>();
  const handle = async (request: Request): Promise<void> => {
    try {
      send({ id: request.id, result: await answer(tools, request) });
    } catch (error) {
      send({ id: request.id, error: { code: error instanceof RpcError ? error.code : INVALID_PARAMS, message: (error as Error).message } });
    }
  };
  for await (const line of createInterface({ input })) {
    if (!line.trim()) continue;
    let request: Request;
    try {
      request = JSON.parse(line) as Request;
    } catch {
      send({ id: null, error: { code: PARSE_ERROR, message: "Not valid JSON" } });
      continue;
    }
    if (request.id === undefined) continue;
    const task = handle(request).finally(() => running.delete(task));
    running.add(task);
  }
  await Promise.all(running);
}
