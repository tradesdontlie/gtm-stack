import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { canonical } from "./canonical.ts";
import type { Sealed } from "./types.ts";

/**
 * Machine-local state that agents must not write: the seal key, the trusted-signer file, held-out tasks.
 * It is outside every repository on purpose.
 */
export const gtmHome = (): string => join(homedir(), ".gtm-stack");

/**
 * A seal shows that one of our programs wrote a record, not a hand typing JSON.
 * It is not proof against someone with a shell on this account, who can read the key.
 */
export type Sealer = { seal<T extends object>(record: T): Sealed<T>; valid(record: Sealed<object>): boolean };

export function sealer(key: Uint8Array): Sealer {
  const mac = (record: object): Buffer => createHmac("sha256", key).update(canonical(record)).digest();
  return {
    seal: (record) => ({ ...record, seal: mac(record).toString("hex") }),
    valid: ({ seal, ...record }) => {
      const given = Buffer.from(seal, "hex");
      const expected = mac(record);
      return given.length === expected.length && timingSafeEqual(given, expected);
    },
  };
}

export function localSealer(home = gtmHome()): Sealer {
  const file = join(home, "seal.key");
  if (!existsSync(file)) {
    mkdirSync(home, { recursive: true });
    writeFileSync(file, randomBytes(32), { flag: "wx", mode: 0o600 });
  }
  return sealer(readFileSync(file));
}
