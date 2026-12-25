import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { basename, dirname } from "node:path";
import { WINDOWS } from "../../src/paths.ts";
import type { Schema } from "../../src/schema.ts";
import { keyFile, signAtTerminal } from "../../src/signature.ts";
import { saveJson, type Host } from "../../src/workspace.ts";
import { serveDesk } from "../desk/server.ts";
import type { Engine } from "../engine.ts";
import { checksAreSigned, finish, prepare } from "../playbooks/approve.ts";
import { compare, PAIRS, WINS } from "../playbooks/compare.ts";
import { proposalFolder } from "../playbooks/learn.ts";
import { describe, OWNER, ownerVoiceFile, type Voice } from "../voices/voice.ts";
import { need, readJson, type Command } from "./command.ts";

const PROFILE: Schema = { type: "object", required: ["id", "name", "family", "version", "summary", "humor", "moves", "never", "clashes", "limits", "samples", "prints"] };

/** Why nothing can be signed yet. The owner can choose all the same, and sign another day. */
function whyNoSignature(host: Host): string | undefined {
  if (!existsSync(keyFile())) return "You have no key for signing yet. The skill setup-gtm makes one.";
  try {
    checksAreSigned(host);
    return undefined;
  } catch (error) {
    return (error as Error).message;
  }
}

/** One signature for everything that the owner took. They type the passphrase here, where no page and no agent can read it. */
export async function signSitting(engine: Engine, jobs: readonly string[], sign = signAtTerminal): Promise<string> {
  checksAreSigned(engine.host);
  const { file, content } = prepare(engine, jobs);
  console.log(`\nYou sign exactly the words on your desk, in ${jobs.length === 1 ? "one text" : `${jobs.length} texts`}. This file holds them:\n  ${file}`);
  if (!await sign(file, "gtm-copy", content)) return "Nothing was signed. Your choices are kept.";
  const { fingerprint, approved, left } = finish(engine, file);
  return `Approved: ${approved.length} of ${jobs.length}. The signature is from the key ${fingerprint}. Compare it with the one you wrote down.${left.length ? ` These changed in the meantime and stay on your desk: ${left.join(", ")}.` : ""}`;
}

function openBrowser(address: string): void {
  const [program, ...args] = WINDOWS ? ["rundll32", "url.dll,FileProtocolHandler", address] : [process.platform === "darwin" ? "open" : "xdg-open", address];
  // Without a browser the owner opens the printed address by hand.
  spawn(program!, args, { stdio: "ignore", detached: true }).on("error", () => undefined).unref();
}

/** Taste and approval. No agent gets here. */
export const OWNER_COMMANDS: Record<string, Command> = {
  desk: {
    usage: "desk", about: "Open everything that waits for you on one page: choose, change, turn down and sign once.", owner: true,
    run: async (engine) => {
      const problem = whyNoSignature(engine.host);
      const { address, closed } = await serveDesk(engine, { ...(problem !== undefined && { problem }), sign: async (jobs) => {
        const outcome = await signSitting(engine, jobs);
        console.log(outcome);
        return outcome;
      } });
      openBrowser(address);
      // Nothing here reads the keyboard, because ssh-keygen needs it for the passphrase.
      console.log(`Your desk is open in your browser. If it is not, open this address. It works once:\n  ${address}\nLeave this window open, because you sign here.`);
      await closed;
      return "The desk is closed. Everything that you decided is kept.";
    },
  },
  adopt: {
    usage: "adopt <profile.json>", about: "Put the profile of your own voice in. It outranks every other voice.", owner: true,
    run: async ({ host }, args, _, ask) => {
      const voice = readJson<Voice>(need(args, 0, "profile"), PROFILE);
      if (voice.id !== OWNER) throw new Error("Only your own voice is put in this way. A change to another voice needs a proposal and a comparison.");
      console.log(describe(voice));
      if (!/^y(?:es)?$/iu.test(await ask("\nIs this how you write? yes or no: "))) return "Nothing was changed.";
      const file = ownerVoiceFile(host.home);
      saveJson(dirname(file), basename(file), voice);
      return `Your voice is in use${voice.missing ? ` for practice only. ${voice.missing}` : "."}`;
    },
  },
  compare: {
    usage: "compare <proposal>", about: `Read ${PAIRS} pairs without knowing which one is new. ${WINS} wins let a change in.`, owner: true,
    run: async ({ host }, args, _, ask) => {
      const { wins, of, passed } = await compare(host, proposalFolder(host, need(args, 0, "proposal")), ask);
      return `The new version won ${wins} of ${of}. ${passed ? "It passes. Put the change in yourself, and sign the protected list again." : `It needed ${WINS}, so the old version stays.`}`;
    },
  },
};
