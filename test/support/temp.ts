import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";

const made: string[] = [];
after(() => made.forEach((folder) => rmSync(folder, { recursive: true, force: true, maxRetries: 5 })));

/** A new empty folder that is removed when this file's tests are done. */
export function tempFolder(name: string): string {
  const folder = mkdtempSync(join(tmpdir(), `gtm-${name}`));
  made.push(folder);
  return folder;
}
