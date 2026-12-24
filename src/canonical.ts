import { createHash } from "node:crypto";

/** JSON with sorted keys, so equal data always gives an equal digest. */
export function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const entries = Object.entries(value)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
}

export const sha256 = (data: string | Uint8Array): string => createHash("sha256").update(data).digest("hex");
/** Half of a SHA-256. Finding a second text for it is still far out of reach. */
export const shortDigest = (data: string | Uint8Array): string => sha256(data).slice(0, 32);
/** The digest of a file's content. Windows line endings in a text file are no difference. */
export function fileDigest(content: string | Uint8Array): string {
  const bytes = Buffer.from(content);
  return sha256(bytes.includes(0) ? bytes : Buffer.from(bytes.toString("latin1").replaceAll("\r\n", "\n"), "latin1"));
}
export const digest = (value: unknown): string => sha256(canonical(value));
