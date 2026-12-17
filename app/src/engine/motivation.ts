// Motivation without pressure (P2-5): week goal, weekly report and achievements.
// Everything is computed from profile + history; only the date an achievement was first seen is stored (by the app).
import type { ActivityKind, Content, DateKey, History, Profile } from "../types";
import { addDays, mondayOf } from "./date";
import { buildDay, eligible } from "./day";
import { stageFor, weeklyMinutes } from "./stage";
import { dayStatus, type Stats } from "./stats";
import { hasDone } from "./streak";
import { topicFor } from "./topic";

// ---------- week goal ----------

/** Minutes a week the learner aims for: their own number, or what the plan asks for a week. */
export function weekGoal(profile: Profile): number {
  if (profile.weeklyGoal && profile.weeklyGoal > 0) return Math.round(profile.weeklyGoal);
  return Math.max(15, Math.round(weeklyMinutes(profile) / 5) * 5);
}

export interface WeekProgress {
  weekStart: DateKey;
  goal: number;
  minutes: number;
  /** 0…1 */
  share: number;
  /** Minutes practised on each day Mon…Sun. */
  days: number[];
  reached: boolean;
}

const recMinutes = (history: History, k: DateKey, profile: Profile, content: Content) => {
  const rec = history[k];
  if (!hasDone(rec)) return 0;
  if (rec!.minutes) return rec!.minutes;
  const plan = buildDay(profile, k, content, history);
  return plan.items.reduce((s, i) => s + (rec!.done[i.activityId] ? i.minutes : 0), 0);
};

export function weekProgress(history: History, profile: Profile, content: Content, today: DateKey): WeekProgress {
  const weekStart = mondayOf(today);
  const goal = weekGoal(profile);
  const days = Array.from({ length: 7 }, (_, i) => {
    const k = addDays(weekStart, i);
    return k > today ? 0 : recMinutes(history, k, profile, content);
  });
  const minutes = days.reduce((a, b) => a + b, 0);
  return { weekStart, goal, minutes, days, share: Math.min(1, minutes / goal), reached: minutes >= goal };
}

// ---------- weekly report ----------

export type TipId = "restart" | "anchor" | "grow" | "speak" | "phrases" | "steady";

export interface WeekReport {
  weekStart: DateKey;
  minutes: number;
  prevMinutes: number;
  activeDays: number;
  plannedDays: number;
  goal: number;
  /** Activity kind with the most minutes, or "custom" for own tasks. */
  bestKind?: ActivityKind | "custom";
  bestKindMinutes: number;
  topicId?: string;
  phrases: number;
  tip: TipId;
}

function weekNumbers(history: History, profile: Profile, content: Content, weekStart: DateKey) {
  let minutes = 0, activeDays = 0, plannedDays = 0, phrases = 0;
  const byKind = new Map<ActivityKind | "custom", number>();
  for (let i = 0; i < 7; i++) {
    const k = addDays(weekStart, i);
    const plan = buildDay(profile, k, content, history);
    const rec = history[k];
    if (plan.kind !== "rest") plannedDays++;
    phrases += (rec?.phrases ?? "").split("\n").filter((s) => s.trim()).length;
    const st = dayStatus(plan, rec);
    if (st !== "full" && st !== "part") continue;
    activeDays++;
    minutes += recMinutes(history, k, profile, content);
    for (const it of plan.items) {
      if (!rec!.done[it.activityId]) continue;
      const kind = content.activities.find((a) => a.id === it.activityId)?.kind ?? "custom";
      byKind.set(kind, (byKind.get(kind) ?? 0) + it.minutes);
    }
  }
  return { minutes, activeDays, plannedDays, phrases, byKind };
}

/** What a week looked like, with one gentle tip for the next one. */
export function weekReport(history: History, profile: Profile, content: Content, weekStart: DateKey): WeekReport {
  const w = weekNumbers(history, profile, content, weekStart);
  const prev = weekNumbers(history, profile, content, addDays(weekStart, -7));
  const best = [...w.byKind.entries()].sort((a, b) => b[1] - a[1])[0];
  const goal = weekGoal(profile);
  const level = stageFor(profile, weekStart, content).level;
  const canSpeak = eligible(profile, content, level).some((a) => a.kind === "speak");
  let tip: TipId;
  if (!w.activeDays) tip = "restart";
  else if (w.plannedDays && w.activeDays * 2 < w.plannedDays) tip = "anchor";
  else if (w.minutes >= goal && w.activeDays >= w.plannedDays) tip = "grow";
  else if (canSpeak && !w.byKind.has("speak")) tip = "speak";
  else if (!w.phrases) tip = "phrases";
  else tip = "steady";
  return {
    weekStart, minutes: w.minutes, prevMinutes: prev.minutes, activeDays: w.activeDays, plannedDays: w.plannedDays, goal,
    bestKind: best?.[0], bestKindMinutes: best?.[1] ?? 0,
    topicId: topicFor(profile, weekStart, content)?.id,
    phrases: w.phrases, tip,
  };
}

/**
 * The week a report is due for on `today`, or null: the first open of a new week shows
 * the week before, once (`seen` is the Monday it was last shown on), and only if the plan
 * had already started by then.
 */
export function reportDue(profile: Profile, today: DateKey, seen: DateKey | null): DateKey | null {
  const mon = mondayOf(today);
  if (seen && seen >= mon) return null;
  const prev = addDays(mon, -7);
  if (profile.startDate > addDays(prev, 6)) return null;
  return prev;
}

// ---------- achievements ----------

export const ACHIEVEMENTS = [
  "first-day", "full-day", "streak-3", "streak-7", "streak-30", "streak-100", "clean-week", "goal-week",
  "hour-1", "hours-10", "hours-50", "days-30", "days-100", "phrases-10", "phrases-100",
  "placement", "comeback", "freeze", "explorer", "own-task", "next-station",
] as const;
export type AchievementId = (typeof ACHIEVEMENTS)[number];

export interface Achievement {
  id: AchievementId;
  earned: boolean;
  /** Progress toward it: [now, target]. */
  progress: [number, number];
}

const EXPLORER_KINDS = 6;

/**
 * All achievements, earned or not, straight from the history.
 * `cards`: phrase cards in the deck (P2-3); phrases count by whichever is larger, lines or cards.
 */
export function achievements(history: History, profile: Profile, content: Content, st: Stats, today: DateKey, cards = 0): Achievement[] {
  const phrases = Math.max(st.phrases, cards);
  const kinds = new Set<ActivityKind>();
  let ownDone = false;
  for (const [k, rec] of Object.entries(history)) {
    if (k > today || !hasDone(rec)) continue;
    for (const it of buildDay(profile, k, content, history).items) {
      if (!rec.done[it.activityId]) continue;
      const a = content.activities.find((x) => x.id === it.activityId);
      if (a) kinds.add(a.kind); else ownDone = true;
    }
  }
  const goal = weekGoal(profile);
  const ended = st.weeks.filter((w) => addDays(w.weekStart, 6) <= today);
  const cleanWeek = ended.some((w) => w.plannedDays >= 3 && w.activeDays >= w.plannedDays);
  const bestWeek = Math.max(0, ...st.weeks.map((w) => w.minutes));
  const streak = Math.max(st.streak, st.bestStreak);
  const n = (id: AchievementId, now: number, target: number): Achievement => ({ id, earned: now >= target, progress: [Math.min(now, target), target] });
  const flag = (id: AchievementId, on: boolean) => n(id, on ? 1 : 0, 1);
  return [
    n("first-day", st.activeDays, 1),
    n("full-day", st.fullDays, 1),
    n("streak-3", streak, 3),
    n("streak-7", streak, 7),
    n("streak-30", streak, 30),
    n("streak-100", streak, 100),
    flag("clean-week", cleanWeek),
    n("goal-week", bestWeek, goal),
    n("hour-1", st.totalMinutes, 60),
    n("hours-10", st.totalMinutes, 600),
    n("hours-50", st.totalMinutes, 3000),
    n("days-30", st.activeDays, 30),
    n("days-100", st.activeDays, 100),
    n("phrases-10", phrases, 10),
    n("phrases-100", phrases, 100),
    flag("placement", !!profile.placedAt),
    flag("comeback", st.comebacks > 0),
    flag("freeze", st.frozen.length > 0),
    n("explorer", kinds.size, EXPLORER_KINDS),
    flag("own-task", ownDone),
    flag("next-station", (profile.recheck?.ups ?? 0) > 0),
  ];
}
