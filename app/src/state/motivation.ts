// Motivation view models (P2-5): achievements with their dates, the week goal and the weekly report.
import { useEffect, useMemo, useState } from "react";
import type { DateKey } from "../types";
import {
  achievements, addDays, mondayOf, reportDue, weekGoal, weekProgress, weekReport, weeklyMinutes,
  type Achievement, type AchievementId, type WeekReport,
} from "../engine";
import { KEYS, readKey, writeKey } from "../storage";
import { useApp } from "./context";

export type AwardDates = Partial<Record<AchievementId, DateKey>>;
export interface AwardRow extends Achievement { title: string; desc: string; date?: DateKey; dateLabel: string; progressLabel: string }

export const loadAwardDates = (): AwardDates => readKey<AwardDates>(KEYS.awards) ?? {};

/** All achievements for the screen: earned first in the order they came, then the closest locked ones. */
export function useAwards(dates: AwardDates = loadAwardDates()) {
  const { history, profile, content, stats, todayKey, t, deck } = useApp();
  const cards = deck.cards.length;
  const list = useMemo(() => achievements(history, profile, content, stats, todayKey, cards), [history, profile, content, stats, todayKey, cards]);
  const rows: AwardRow[] = list.map((a) => {
    const date = a.earned ? dates[a.id] ?? todayKey : undefined;
    const [now, target] = a.progress;
    return {
      ...a, date,
      title: t.any(`aw.${a.id}`), desc: t.any(`aw.${a.id}.d`),
      dateLabel: date ? t.t("mo.earnedOn", { d: t.short(date) }) : "",
      progressLabel: target > 1 ? `${now} / ${target}` : "",
    };
  });
  const earned = rows.filter((r) => r.earned).sort((a, b) => (a.date! < b.date! ? -1 : a.date! > b.date! ? 1 : 0));
  const locked = rows.filter((r) => !r.earned).sort((a, b) => b.progress[0] / b.progress[1] - a.progress[0] / a.progress[1]);
  return { list, rows: [...earned, ...locked], earned: earned.length, total: rows.length };
}

/**
 * Dates the newly earned achievements and says which of them to celebrate. The «starting point»
 * station of a learner who took the level test before it existed (placedAt in the past) gets the
 * test day and no celebration. Pure: no storage, no state.
 */
export function settleAwards(list: Achievement[], dates: AwardDates, todayKey: DateKey, placedAt?: DateKey) {
  const next: AwardDates = { ...dates };
  const fresh: AchievementId[] = [];
  for (const a of list) {
    if (!a.earned || next[a.id]) continue;
    if (a.id === "placement" && placedAt && placedAt < todayKey) {
      next[a.id] = placedAt;
      continue;
    }
    next[a.id] = todayKey;
    fresh.push(a.id);
  }
  return { dates: next, fresh };
}

/**
 * Achievements earned since the last look: stores their date and returns them once
 * for the celebration. An achievement that is lost (a mark undone) and earned again is not celebrated twice.
 */
export function useFreshAwards(list: Achievement[], todayKey: DateKey, placedAt?: DateKey) {
  const [fresh, setFresh] = useState<AchievementId[]>([]);
  const key = list.filter((a) => a.earned).map((a) => a.id).join();
  useEffect(() => {
    const before = loadAwardDates();
    const { dates, fresh: add } = settleAwards(list, before, todayKey, placedAt);
    if (JSON.stringify(dates) === JSON.stringify(before)) return;
    writeKey(KEYS.awards, dates);
    if (add.length) setFresh((f) => [...f, ...add.filter((id) => !f.includes(id))]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, todayKey, placedAt]);
  return { fresh, clear: () => setFresh([]) };
}

/** The weekly report due on this open (once a week), plus a way to open last week's again. */
export function useWeekReport() {
  const { history, profile, content, todayKey } = useApp();
  // an empty week is not shown by itself: after a break the soft return speaks first, not a sheet of zeros
  const [week, setWeek] = useState<DateKey | null>(() => {
    const due = reportDue(profile, todayKey, readKey<DateKey>(KEYS.weekSeen));
    return due && weekReport(history, profile, content, due).activeDays > 0 ? due : null;
  });
  useEffect(() => { if (week) writeKey(KEYS.weekSeen, mondayOf(todayKey)); }, [week, todayKey]);
  const report: WeekReport | null = useMemo(() => (week ? weekReport(history, profile, content, week) : null), [week, history, profile, content]);
  const days = useMemo(() => (week ? weekProgress(history, profile, content, addDays(week, 6)).days : []), [week, history, profile, content]);
  return { report, days, open: (w: DateKey) => setWeek(w), close: () => setWeek(null) };
}

export function useWeekGoal() {
  const { history, profile, content, todayKey } = useApp();
  const w = useMemo(() => weekProgress(history, profile, content, todayKey), [history, profile, content, todayKey]);
  return { ...w, planGoal: weekGoal({ ...profile, weeklyGoal: undefined }), plan: weeklyMinutes(profile) };
}
