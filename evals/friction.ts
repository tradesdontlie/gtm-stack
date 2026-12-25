import { readFileSync } from "node:fs";

// What did a recorded session read before it did anything useful, and how often did it wait for a person?
// Run: node evals/friction.ts <session.jsonl>... It reads logs only and calls no model.

type Block = { type: string; name?: string; id?: string; input?: Record<string, unknown>; tool_use_id?: string; content?: unknown; text?: string };
type Line = { type: string; timestamp?: string; parent_tool_use_id?: string | null; isSynthetic?: boolean; message?: { content: string | Block[]; usage?: Record<string, number> } };

/** The first of these is the first useful action: a fact or a record is saved, the web is searched, or a file of the owner's project is written. */
const USEFUL = /gtm_(?:supply|capture|claim|metrics|layer|asset|terms|bets|review|propose|outcome)$|^(?:WebSearch|WebFetch|Write|Task|Agent)$/u;
const size = (value: unknown): number => (typeof value === "string" ? value : JSON.stringify(value) ?? "").length;

for (const file of process.argv.slice(2)) {
  const lines = readFileSync(file, "utf8").split("\n").flatMap((line): Line[] => {
    try {
      return line ? [JSON.parse(line) as Line] : [];
    } catch {
      return [];
    }
  });
  let [first, last, useful, chars, reads, calls, questions] = [0, 0, 0, 0, 0, 0, 0];
  let action = "none";
  for (const { type, timestamp, message, parent_tool_use_id: inside, isSynthetic } of lines) {
    const at = timestamp ? Date.parse(timestamp) : 0;
    if (at) [first, last] = [first || at, at];
    if (inside || !message?.content) continue;
    const blocks = typeof message.content === "string" ? [{ type: "text", text: message.content }] : message.content;
    for (const block of blocks) {
      if (block.type === "tool_use") {
        if (block.name === "AskUserQuestion") questions++;
        if (!useful && USEFUL.test(block.name!)) [useful, action] = [at, block.name!.replace(/^.*__/u, "")];
        if (!useful) [calls, reads] = [calls + 1, reads + Number(["Read", "Skill"].includes(block.name!))];
      } else if (!useful && type === "user" && (block.type === "tool_result" || isSynthetic)) chars += size(block.content ?? block.text);
    }
  }
  const seconds = (from: number, to: number): number => Math.round((to - from) / 1000);
  console.log(`${file}\n  before the first useful action (${action}): ${useful ? seconds(first, useful) : seconds(first, last)} s, ${calls} calls, ${reads} reads, ${chars} characters, about ${Math.round(chars / 4)} tokens\n  questions asked in the middle: ${questions}. Whole session: ${(seconds(first, last) / 60).toFixed(0)} min`);
}
