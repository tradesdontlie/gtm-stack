import { resolve } from "node:path";
import { gtmHome, localSealer } from "./seal.ts";
import type { Host } from "./workspace.ts";

export const PLUGIN_ROOT = resolve(import.meta.dirname, "..");

export const localHost = (project: string): Host =>
  ({ project: resolve(project), plugin: PLUGIN_ROOT, home: gtmHome(), now: () => new Date(), sealer: localSealer() });
