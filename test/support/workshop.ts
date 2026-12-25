import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { basename, join } from "node:path";
import type { ReviewerConfig } from "../../src/reviewers.ts";
import { check } from "../../src/schema.ts";
import { tools } from "../../src/tools.ts";
import type { Host } from "../../src/workspace.ts";
import { goodDraft, NOW, TEST_SEALER } from "./package.ts";
import { tempFolder } from "./temp.ts";

/** A reviewer that is a small program: it prints `answer`, whatever it is sent. */
export const saying = (answer: string, family = "other"): ReviewerConfig =>
  ({ family, model: `${family}-1`, command: [process.execPath, "-e", `process.stdin.resume().on("end", () => console.log(${JSON.stringify(answer)}))`] });

export type Workshop = {
  host: Host;
  call: (tool: string, input?: Record<string, unknown>) => Promise<any>;
  pageUrl: string;
  factsFile: string;
  /** Replaces what the website serves from now on. */
  serve: (html: string) => void;
  close: () => void;
};

/** A temporary project with its own plugin folder, private folder, website and reviewers. */
export async function workshop(): Promise<Workshop> {
  const base = tempFolder("workshop-");
  const at = (path: string): string => join(base, path);
  for (const folder of ["project", "plugin/channels", "home", "owner"]) mkdirSync(at(folder), { recursive: true });
  const { files } = goodDraft();
  writeFileSync(at("plugin/protected.json"), JSON.stringify(["protected.json", "channels/"]));
  writeFileSync(at("plugin/channels/studio-forum.json"), JSON.stringify({
    channel: "studio-forum", checkedOn: "2026-06-01", expires: "2026-08-30", source: "https://forum.example/rules",
    rules: [{ kind: "max-chars", max: 2000, why: "The forum cuts longer posts." }],
  }));
  writeFileSync(at("owner/facts.csv"), files["sources/facts.csv"]!);

  let page = files["sources/rival.html"]!;
  const server: Server = createServer((_request, response) => response.writeHead(200, { "content-type": "text/html" }).end(page));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const site = `127.0.0.1:${(server.address() as AddressInfo).port}`;

  const host: Host = {
    project: at("project"), plugin: at("plugin"), home: at("home"), now: () => NOW, sealer: TEST_SEALER,
    capture: { localServers: [site] },
    reviewers: { gemini: saying('{"findings":[]}'), claude: saying('{"findings":[]}', "claude") },
  };
  return {
    host, pageUrl: `http://${site}/pricing`, factsFile: at("owner/facts.csv"),
    call: async (name, given = {}) => {
      const tool = tools(host)[name]!;
      const input = { ...(name !== "gtm_doctor" && { product: "glaze-log" }), ...given };
      assert.deepEqual(check(tool.input, input), [], `the server would refuse this call of ${name}`);
      return tool.run(input);
    },
    serve: (html) => { page = html; },
    close: () => void server.close(),
  };
}

/** The name of the approval that waits for the owner's yes. */
export function waiting(root: string): string {
  const folder = join(root, "approvals");
  const files = existsSync(folder) ? readdirSync(folder) : [];
  const open = files.filter((name) => name.endsWith(".json") && !files.includes(`${name}.yes`));
  if (open.length !== 1) throw new Error(`${open.length} approvals wait for a yes.`);
  return basename(open[0]!, ".json");
}
