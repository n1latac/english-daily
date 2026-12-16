import type { DateKey } from "../types";

// All engine date math runs on UTC midnights of calendar keys, so DST never shifts a day.
const DAY = 86_400_000;
const pad = (n: number) => (n < 10 ? "0" : "") + n;

/** Local calendar day of a Date → "YYYY-MM-DD". */
export function keyOf(d: Date): DateKey {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function toKey(d: Date | DateKey): DateKey {
  return typeof d === "string" ? d : keyOf(d);
}

/** Days since the Unix epoch for a key. */
export function dayNumber(k: DateKey): number {
  const [y, m, d] = k.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY);
}

export function fromDayNumber(n: number): DateKey {
  const d = new Date(n * DAY);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export const addDays = (k: DateKey, n: number): DateKey => fromDayNumber(dayNumber(k) + n);
export const daysBetween = (a: DateKey, b: DateKey): number => dayNumber(b) - dayNumber(a);

/** 0 = Sunday … 6 = Saturday. */
export function dowOf(k: DateKey): number {
  return (dayNumber(k) + 4) % 7; // 1970-01-01 was a Thursday
}

/** Monday of the key's week. */
export function mondayOf(k: DateKey): DateKey {
  return addDays(k, -((dowOf(k) + 6) % 7));
}

/** Local Date for UI formatting. */
export function parseKey(k: DateKey): Date {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d);
}
