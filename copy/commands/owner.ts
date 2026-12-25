import { spawn } from "node:child_process";
import { basename, dirname } from "node:path";
import { WINDOWS } from "../../src/paths.ts";
import type { Schema } from "../../src/schema.ts";
import { saveJson } from "../../src/workspace.ts";
import { serveDesk } from "../desk/server.ts";
import { compare, PAIRS, WINS } from "../playbooks/compare.ts";
import { proposalFolder } from "../playbooks/learn.ts";
import { describe, OWNER, ownerVoiceFile, type Voice } from "../voices/voice.ts";
import { need, readJson, type Command } from "./command.ts";

const PROFILE: Schema = { type: "object", required: ["id", "name", "family", "version", "summary", "humor", "moves", "never", "clashes", "limits", "samples", "prints"] };

function openBrowser(address: string): void {
  const [program, ...args] = WINDOWS ? ["rundll32", "url.dll,FileProtocolHandler", address] : [process.platform === "darwin" ? "open" : "xdg-open", address];
  // Without a browser the owner opens the printed address by hand.
  spawn(program!, args, { stdio: "ignore", detached: true }).on("error", () => undefined).unref();
}

/** Taste. Anybody may open the desk, and the person decides there. */
export const OWNER_COMMANDS: Record<string, Command> = {
  desk: {
    usage: "desk", about: "Open everything that waits for the person on one page: approve, change, turn down and copy. Runs until the desk is closed.",
    run: async (engine) => {
      const { address, closed } = await serveDesk(engine);
      openBrowser(address);
      console.log(`Your desk is open in your browser. If it is not, open this address. It works once:\n  ${address}\nThis program has to run until you close the desk.`);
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
