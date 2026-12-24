import assert from "node:assert/strict";
import { test } from "node:test";
import { passages } from "../src/text.ts";

test("passages show each place with the text around it, and join neighbours", () => {
  const text = `${"a ".repeat(200)}It costs $29 a month, and $29 again.${" b".repeat(400)} Now $29.`;
  const found = passages(text, "$29", 20);
  assert.equal(found.length, 2);
  assert.ok(found[0]!.includes("costs $29 a month, and $29 again"));
  assert.deepEqual(passages(text, "$31"), []);
  assert.deepEqual(passages(text, " "), []);
});
