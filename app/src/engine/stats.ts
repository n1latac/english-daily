import type { Content, DateKey, DayPlan, DayRecord, History, Profile } from "../types";
import { addDays, daysBetween, dowOf, keyOf, mondayOf } from "./date";
import { counts, MAX_FREEZES } from "./streak";
import { buildDay, planMinutes } from "./day";

export type DayStatus = "full" | "part" | "none" | "rest";

/** Status of a day: rest days stay "rest" unless something was done on them. */
export function dayStatus(plan: DayPlan, rec: DayRecord | undefined): DayStatus {
  const ids = plan.items.map((i) => i.activityId);
  const done = rec ? Object.keys(rec.done).filter((id) => rec.done[id]) : [];
  if (!done.length) return plan.kind === "rest" ? "rest" : "none";
  if (!ids.length) return "full";
  const n = ids.filter((id) => rec!.done[id]).length;
  if (n === ids.length) return "full";
  return "part";
}

/** Minutes of a record: the planned minutes of the items marked done. */
export function doneMinutes(plan: DayPlan, rec: DayRecord | undefined): number {
  if (!rec) return 0;
  return plan.items.reduce((s, i) => s + (rec.done[i.activityId] ? i.minutes : 0), 0);
}

export interface WeekStat {
  weekStart: DateKey;
  plannedDays: number;
  activeDays: number;
  fullDays: number;
  minutes: number;
  plannedMinutes: number;
  /** 0…1: done minutes / planned minutes (capped). */
  completion: number;
}

export interface Stats {
  /** 1-based day of the plan, 0 before the start. */
  planDay: number;
  streak: number;
  bestStreak: number;
  activeDays: number;
  fullDays: number;
  totalMinutes: number;
  phrases: number;
  weeks: WeekStat[];
  /** Freezes ready to cover a missed study day (0…MAX_FREEZES). */
  freezes: number;
  /** Missed study days a freeze covered: the streak went on through them. */
  frozen: DateKey[];
  /** Days a soft return was planned and practised: the learner came back. */
  comebacks: number;
}

/**
 * Streak counts days in a row with something done. It is gentle (P2-5):
 * - planned rest days, sick and vacation days neither break nor extend it;
 * - Saturday and Sunday never break it when the plan has weekdays (practice on them still counts);
 * - today not yet marked does not break it;
 * - a missed study day eats a freeze if there is one, and the streak goes on.
 *   A freeze comes every week (the first one with the first week), at most MAX_FREEZES;
 *   none is spent while there is no streak to save.
 * `content` and `today` extend the contract's stats(history, profile): plans,
 * and so full/part, depend on content.
 */
export function stats(history: History, profile: Profile, content: Content, today: Date | DateKey = new Date()): Stats {
  const todayKey = typeof today === "string" ? today : keyOf(today);
  // a moved startDate (settings) must not drop the days planned under older settings
  const start = (profile.past ?? []).reduce((m, p) => (p.settings.startDate < m ? p.settings.startDate : m), profile.startDate);
  const span = daysBetween(start, todayKey);
  let activeDays = 0, fullDays = 0, totalMinutes = 0, phrases = 0, comebacks = 0;
  let run = 0, bestStreak = 0, streak = 0, freezes = 0;
  const frozen: DateKey[] = [];
  const weeks = new Map<DateKey, WeekStat>();

  // Records before startDate still count toward totals.
  for (const [k, rec] of Object.entries(history)) {
    if (k > todayKey) continue;
    phrases += (rec.phrases ?? "").split("\n").filter((s) => s.trim()).length;
    if (k < start && Object.values(rec.done).some(Boolean)) { activeDays++; totalMinutes += rec.minutes || 0; }
  }

  for (let i = 0; i <= span; i++) {
    const k = addDays(start, i);
    if (i === 0 || dowOf(k) === 1) freezes = Math.min(MAX_FREEZES, freezes + 1);
    const plan = buildDay(profile, k, content, history);
    const rec = history[k];
    const st = dayStatus(plan, rec);
    const wk = mondayOf(k);
    let w = weeks.get(wk);
    if (!w) weeks.set(wk, (w = { weekStart: wk, plannedDays: 0, activeDays: 0, fullDays: 0, minutes: 0, plannedMinutes: 0, completion: 0 }));
    if (plan.kind !== "rest") { w.plannedDays++; w.plannedMinutes += planMinutes(plan); }
    if (st === "full" || st === "part") {
      const m = rec?.minutes || doneMinutes(plan, rec);
      activeDays++; totalMinutes += m; w.activeDays++; w.minutes += m;
      if (st === "full") { fullDays++; w.fullDays++; }
      if (plan.soft) comebacks++;
      run++;
    } else if (st === "none" && k !== todayKey && counts(profile, k)) {
      if (run > 0 && freezes > 0) { freezes--; frozen.push(k); }
      else run = 0;
    }
    bestStreak = Math.max(bestStreak, run);
  }
  streak = span >= 0 ? run : 0;
  for (const w of weeks.values()) w.completion = w.plannedMinutes ? Math.min(1, w.minutes / w.plannedMinutes) : 0;

  return {
    planDay: Math.max(0, daysBetween(profile.startDate, todayKey) + 1),
    streak, bestStreak, activeDays, fullDays, totalMinutes, phrases,
    weeks: [...weeks.values()],
    freezes: span >= 0 ? freezes : 0, frozen, comebacks,
  };
}
