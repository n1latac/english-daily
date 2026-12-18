// One sheet per open (UX audit, proposal 6). Sheets that open by themselves wait in a queue: at
// most one of them is shown each time the app is opened, the rest wait for the next open (or come
// as a quiet toast). What a sheet celebrates is stored at once; only the showing waits.
import type { AchievementId } from "../engine";
import { KEYS, readKey, writeKey } from "../storage";

/** Sheets the app opens by itself. Sheets the learner opens (a day, the goal, «Last week») are not queued. */
export type AutoSheet = "report" | "award";

/**
 * Priority, first wins:
 * 1. report — the weekly report belongs to the first days of a week; if it waits too long, the
 *    week it talks about is gone, so it may not be pushed back behind an award;
 * 2. award — new stations keep: the date is stored when earned, the celebration can come next
 *    time, and right away the learner gets a quiet toast.
 * The level going up is not here: the monthly re-check shows it on its own screen, which the
 * learner opens.
 */
export const SHEET_ORDER: readonly AutoSheet[] = ["report", "award"];

/** The sheet to show now: the first due one by priority, or none when this open already had one. */
export function nextSheet(due: readonly AutoSheet[], shownThisOpen: boolean): AutoSheet | null {
  if (shownThisOpen) return null;
  return SHEET_ORDER.find((k) => due.includes(k)) ?? null;
}

// ---- this open ----
// A module variable lives exactly as long as the page: a reload or a new start of the app is a new open.
let shown: AutoSheet | null = null;
export const sheetOpen = {
  /** The auto sheet this open has shown (or is showing). */
  get: () => shown,
  take(k: AutoSheet) { shown = k; },
  /** For tests: a fresh open. */
  reset() { shown = null; },
};

// ---- awards waiting for their celebration ----
// Kept on this device so a celebration put off to the next open survives closing the app.

export const loadPending = (): AchievementId[] => readKey<AchievementId[]>(KEYS.awardsPending) ?? [];

/** Adds new ids to the waiting list (each once, oldest first). */
export function addPending(list: readonly AchievementId[], add: readonly AchievementId[]): AchievementId[] {
  const out = [...list];
  for (const id of add) if (!out.includes(id)) out.push(id);
  return out;
}

export function savePending(ids: readonly AchievementId[]) {
  writeKey(KEYS.awardsPending, ids.length ? ids : null);
}
