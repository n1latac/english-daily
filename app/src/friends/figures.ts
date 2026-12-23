// What the learner's browser sends to the server about their study: the streak and until when it holds,
// the days with any practice within the last 45, and the clock's offset. Nothing else is read here.
import type { Content, DateKey, History, Profile } from "../types";
import { addDays, stats } from "../engine";
import { hasDone } from "../engine/streak";

export const WINDOW = 45;
const HORIZON = 60;

export interface Figures { streak: number; until: DateKey | null; offset: number; days: DateKey[] }
export interface Source { profile: Profile; history: History; content: Content; todayKey: DateKey; stats: { streak: number } }

/**
 * The last day the streak still stands if nothing more is done: rest days, free weekends and freezes
 * are the engine's to count. So a friend who stopped opening the app doesn't keep an old number for ever.
 */
export function streakUntil(s: Source): DateKey | null {
  if (s.stats.streak <= 0) return null;
  const alive = (n: number) => stats(s.history, s.profile, s.content, addDays(s.todayKey, n)).streak > 0;
  let lo = 0, hi = HORIZON;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (alive(mid)) lo = mid; else hi = mid - 1;
  }
  return addDays(s.todayKey, lo);
}

export function figures(s: Source, offset = -new Date().getTimezoneOffset()): Figures {
  const from = addDays(s.todayKey, 1 - WINDOW);
  const days = Object.keys(s.history).filter((k) => k >= from && k <= s.todayKey && hasDone(s.history[k])).sort();
  return { streak: Math.min(5000, s.stats.streak), until: streakUntil(s), offset, days };
}
