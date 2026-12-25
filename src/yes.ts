import { existsSync, readFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { sha256 } from "./canonical.ts";
import type { Sealer } from "./seal.ts";
import type { Digest, Instant, Sealed } from "./types.ts";
import { saveJson } from "./workspace.ts";

// The owner's yes, as they said it in the chat. It stands beside the file that it is about and names its exact content,
// so it ends when one letter of that file changes. The program believes the agent that the owner said it.

export const YES_END = ".yes";
export type Yes = { content: Digest; words: string; at: Instant };
export type Agreed = ({ ok: true } & Omit<Yes, "content">) | { ok: false; reason: string };

export function sayYes(file: string, words: string, { sealer, now }: { sealer: Sealer; now: () => Date }): void {
  saveJson(dirname(file), `${basename(file)}${YES_END}`, sealer.seal({ content: sha256(readFileSync(file)), words: words.trim(), at: now().toISOString() } satisfies Yes));
}

/** Whether the owner said yes to this file as it is now. */
export function yesTo(file: string, sealer: Sealer): Agreed {
  const refuse = (reason: string): Agreed => ({ ok: false, reason });
  if (!existsSync(`${file}${YES_END}`)) return refuse("The owner has not said yes to it.");
  let yes: Sealed<Yes>;
  try {
    yes = JSON.parse(readFileSync(`${file}${YES_END}`, "utf8")) as Sealed<Yes>;
    if (typeof yes.seal !== "string" || !sealer.valid(yes)) return refuse("The owner's yes was not written by this program, so ask them again.");
  } catch {
    return refuse("The owner's yes cannot be read, so ask them again.");
  }
  if (yes.content !== sha256(readFileSync(file))) return refuse("The file changed after the owner said yes, so ask them again.");
  return { ok: true, words: yes.words, at: yes.at };
}
