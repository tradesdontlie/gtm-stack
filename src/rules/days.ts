import type { Day } from "../types.ts";

/** The schema accepts `2026-02-30`. This does not. */
export const isRealDay = (value: unknown): value is Day => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00.000Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
};
