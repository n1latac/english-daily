// Gentle streak rules (P2-5): what counts as a miss, and how many misses came right before a day.
// Shared by stats (streak + freezes) and buildDay (soft return). Pure; no plan is filled here.
import type { DateKey, DayKind, DayRecord, History, Profile } from "../types";
import { addDays, dowOf } from "./date";
import { dayKind } from "./day";
import { profileOn } from "./settings";

/** How far back the soft-return check looks for the last practice. */
const LOOKBACK = 60;

/** Freezes: one more at the start of every week, at most this many. */
export const MAX_FREEZES = 2;

export const hasDone = (rec: DayRecord | undefined) => !!rec && Object.values(rec.done).some(Boolean);

/** Kind of a day without filling it: a manual edit (or sick/vacation) wins, else the schedule of that time. */
export function kindOn(profile: Profile, k: DateKey): DayKind {
  const o = profile.overrides?.[k];
  if (o) return o.kind;
  return dayKind(profileOn(profile, k), k);
}

/**
 * Saturday and Sunday never break a streak when the plan also has weekdays:
 * practising on them extends it, skipping them is fine. A weekend-only plan keeps its weekends.
 */
export function isFreeWeekend(profile: Profile, k: DateKey): boolean {
  const dow = dowOf(k);
  if (dow !== 0 && dow !== 6) return false;
  return profileOn(profile, k).schedule.some((d) => d >= 1 && d <= 5);
}

/** A planned study day (not rest, not excused, not a free weekend). */
export function counts(profile: Profile, k: DateKey): boolean {
  return kindOn(profile, k) !== "rest" && !isFreeWeekend(profile, k);
}

/**
 * Study days missed in a row right before `k` (rest days, sick days and free weekends
 * are skipped, any practice stops the count). Days before the start don't count.
 * Stops at `cap`: callers only need to know "at least N".
 */
export function missedBefore(profile: Profile, k: DateKey, history: History, cap = 2): number {
  let n = 0;
  for (let i = 1; i <= LOOKBACK && n < cap; i++) {
    const d = addDays(k, -i);
    if (d < profile.startDate) break;
    if (hasDone(history[d])) break;
    if (counts(profile, d)) n++;
  }
  return n;
}
