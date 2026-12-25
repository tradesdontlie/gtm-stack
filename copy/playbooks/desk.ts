import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { digest } from "../../src/canonical.ts";
import type { Host } from "../../src/workspace.ts";
import { mustBeComplete, planFor, room, type Engine, type Room } from "../engine.ts";
import type { Request } from "../kernel/job.ts";
import { JOBS_FOLDER } from "../kernel/store.ts";

/** A folder for work that ends in a report and not in a text. The same question finds its old answers there. */
export function workFolder(host: Pick<Host, "project">, kind: string, about: unknown): string {
  const folder = join(host.project, JOBS_FOLDER, ".work", `${kind}-${digest(about).slice(0, 8)}`);
  mkdirSync(join(folder, "calls"), { recursive: true });
  return folder;
}

/** The brief, voice and gates for a request without starting a job. It costs two calls. */
export async function deskFor(engine: Engine, request: Request, folder: string): Promise<Room> {
  mustBeComplete(engine, request);
  return room(engine, { id: "work", request, plan: await planFor(engine, request, folder), drafts: [], seconds: 0 });
}
