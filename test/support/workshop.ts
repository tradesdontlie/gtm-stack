import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { shortDigest } from "../../src/canonical.ts";
import { runCli } from "../../src/cli.ts";
import type { ReviewerConfig } from "../../src/reviewers.ts";
import { check } from "../../src/schema.ts";
import { tools } from "../../src/tools.ts";
import { lockFile, type Host } from "../../src/workspace.ts";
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

/** The approval that waits for a signature. */
export function waiting(root: string): string {
  const folder = join(root, "approvals");
  const files = existsSync(folder) ? readdirSync(folder) : [];
  const open = files.filter((name) => name.endsWith(".json") && !files.includes(`${name}.sig`));
  if (open.length !== 1) throw new Error(`${open.length} approvals wait for a signature.`);
  return join(folder, open[0]!);
}

/** The owner seals the plugin as it is now and signs it. */
export async function signedLock(host: Host, { sign }: Pick<ReturnType<typeof ownerKey>, "sign">): Promise<void> {
  await runCli(["lock", "--in", host.project], () => host);
  sign(lockFile(host), "gtm-protected");
}

/** Signs as the owner would, with a key made for this test. Returns the key's fingerprint. */
export function ownerKey(host: Pick<Host, "home">): { fingerprint: string; sign: (file: string, purpose: string, content?: string) => void } {
  const key = join(host.home, "test_key");
  const run = (...args: string[]): string => {
    const { status, stdout, stderr } = spawnSync("ssh-keygen", args, { encoding: "utf8" });
    if (status !== 0) throw new Error(stderr);
    return stdout;
  };
  run("-q", "-t", "ed25519", "-N", "", "-f", key);
  const [type, blob] = run("-y", "-f", key).split(" ");
  writeFileSync(join(host.home, "allowed_signers"), `approver ${type} ${blob}\n`);
  return { fingerprint: run("-lf", key).split(" ")[1]!, sign: (file, purpose, content = shortDigest(readFileSync(file))) =>
    void run("-Y", "sign", "-q", "-f", key, "-n", `${purpose}-${content}`, file) };
}
