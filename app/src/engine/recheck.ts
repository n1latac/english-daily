// Monthly level re-check (P3-2): when to offer it, what its result means, what it changes.
// Pure. The level itself never changes by itself: a result only proposes.
import { LEVELS, type DateKey, type Level, type Profile, type SkillId, type SkillSnapshot } from "../types";
import { daysBetween } from "./date";

/** Days between re-checks. */
export const RECHECK_DAYS = 30;
/** Snooze after "later". */
export const SNOOZE_DAYS = 7;
/** A short test: this many questions, never fewer or more. */
export const RECHECK_QUESTIONS = { minQuestions: 10, maxQuestions: 12, stopConfidence: 0.85 } as const;
/** Below this confidence a different level is not proposed. */
const SURE = 0.5;

/** Day of the last level check: the re-check, the placement test, or the start of the plan. */
export const lastChecked = (p: Profile): DateKey => p.recheck?.last ?? p.placedAt ?? p.startDate;

/** The offer is due ~30 days after the last check, once the plan has started, unless snoozed. */
export function recheckDue(p: Profile, today: DateKey): boolean {
  if (today < p.startDate) return false;
  if (p.recheck?.snooze && today < p.recheck.snooze) return false;
  return daysBetween(lastChecked(p), today) >= RECHECK_DAYS;
}

export type Verdict = "up" | "same" | "down";

/** What a result says about the current level. Unsure results and the top/bottom of the scale say "same". */
export function verdict(current: Level, r: { level: Level; confidence: number }): Verdict {
  if (r.confidence < SURE) return "same";
  const d = LEVELS.indexOf(r.level) - LEVELS.indexOf(current);
  return d > 0 ? "up" : d < 0 ? "down" : "same";
}

/** The level a result proposes: one step from the current level at most. */
export function proposed(current: Level, r: { level: Level; confidence: number }): Level {
  const v = verdict(current, r);
  const i = LEVELS.indexOf(current);
  return v === "up" ? LEVELS[Math.min(LEVELS.length - 1, i + 1)] : v === "down" ? LEVELS[Math.max(0, i - 1)] : current;
}

/** Skills for the plan from a test result; the phrase-queue flag stays as it was. */
export function skillsFrom(r: { weakSpots: SkillId[]; strongSpots: SkillId[] }, today: DateKey, prev?: SkillSnapshot): SkillSnapshot {
  return { at: today, weak: [...r.weakSpots], strong: [...r.strongSpots], ...(prev?.backlog ? { backlog: true } : {}) };
}
