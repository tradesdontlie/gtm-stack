import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runCli } from "../../src/cli.ts";
import { LAYER_IDS } from "../../src/layers.ts";
import { lockFile, type Host } from "../../src/workspace.ts";
import { goodDraft } from "./package.ts";
import { ownerKey, waiting, workshop } from "./workshop.ts";

/** A package with one asset that went through every tool and carries the owner's signature. */
export async function signedPackage(channel = "reddit"): Promise<{ host: Host; root: string }> {
  const { host, call, close, factsFile, pageUrl } = await workshop();
  const draft = goodDraft();
  const post = { ...draft.assets[0]!, channel };
  const rules = join(host.plugin, "channels");
  writeFileSync(join(rules, `${channel}.json`), readFileSync(join(rules, "studio-forum.json"), "utf8").replace("studio-forum", channel));
  try {
    await call("gtm_start", { title: "Glaze Log", goal: "Ten paying studios by August", niche: "none" });
    await call("gtm_capture", { url: pageUrl, name: "rival" });
    await call("gtm_supply", { file: factsFile, name: "facts", note: "The owner's fact sheet" });
    await call("gtm_claim", { claims: draft.claims });
    for (const layer of LAYER_IDS) {
      await call("gtm_layer", { layer, fields: draft.fields[layer] });
      await call("gtm_review", { targets: [`layer:${layer}`] });
    }
    await call("gtm_metrics", draft.metrics as never);
    await call("gtm_asset", { id: post.id, channel: post.channel, text: post.text });
    await call("gtm_bets", { bets: draft.bets });
    await call("gtm_review", { targets: [`asset:${post.id}`] });
    await call("gtm_propose", {
      kind: "launch", spendCapUsd: 0, expires: "2026-07-01T00:00:00Z",
      actions: [{ id: "act-post", type: "publish", channel: post.channel, what: "Post on Friday morning", undo: "Delete the post", asset: post.id }],
      why: { reason: "Studios already lose paper cards. {claim:c-paper}", objection: "A rival has a head start. {claim:c-rival-price}", rejected: "Paid ads, because we have no baseline." },
      questions: [{ ask: "Does the forum still allow vendor posts?", by: "2026-06-18", why: "The post would be removed.", otherwise: "Do not post." }],
      steps: [{ on: "2026-06-19", what: "Post on Friday morning.", hours: 1 }],
    });
  } finally {
    close();
  }
  const root = join(host.project, "launch/glaze-log");
  const { sign } = ownerKey(host);
  sign(waiting(root), "gtm-approval");
  await runCli(["lock", "--in", host.project], () => host);
  sign(lockFile(host), "gtm-protected");
  return { host, root };
}
