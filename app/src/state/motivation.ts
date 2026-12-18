// Motivation view models (P2-5): achievements with their dates, the week goal and the weekly report.
import { useEffect, useMemo, useState } from "react";
import type { DateKey } from "../types";
import {
  achievements, addDays, mondayOf, reportDue, weekGoal, weekProgress, weekReport, weeklyMinutes,
  type Achievement, type AchievementId, type WeekReport,
} from "../engine";
import { KEYS, readKey, writeKey } from "../storage";
import { useApp } from "./context";
import { addPending, loadPending, savePending } from "./sheets";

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
 * Achievements earned since the last look: stores their date at once and adds them to the list
 * waiting for a celebration (kept on the device: one sheet per open may put it off to the next
 * open, state/sheets.ts). An achievement that is lost (a mark undone) and earned again is not
 * celebrated twice. `added` tells which ones came during this open, for a quiet toast.
 */
export function useFreshAwards(list: Achievement[], todayKey: DateKey, placedAt?: DateKey) {
  const [fresh, setFresh] = useState<AchievementId[]>(loadPending);
  const [added, setAdded] = useState<AchievementId[]>([]);
  const key = list.filter((a) => a.earned).map((a) => a.id).join();
  useEffect(() => {
    const before = loadAwardDates();
    const { dates, fresh: add } = settleAwards(list, before, todayKey, placedAt);
    if (JSON.stringify(dates) === JSON.stringify(before)) return;
    writeKey(KEYS.awards, dates);
    if (!add.length) return;
    const next = addPending(loadPending(), add);
    savePending(next);
    setFresh(next);
    setAdded(add);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, todayKey, placedAt]);
  return { fresh, added, clear: () => { savePending([]); setFresh([]); } };
}

/**
 * The weekly report: `due` is the week whose report waits for this open (once a week; shown only
 * when the sheet queue lets it, state/sheets.ts), `open` shows a week's report (also «Last week»).
 * The week counts as seen only once its report was really shown.
 */
export function useWeekReport() {
  const { history, profile, content, todayKey } = useApp();
  // an empty week is not shown by itself: after a break the soft return speaks first, not a sheet of zeros
  const [due] = useState<DateKey | null>(() => {
    const w = reportDue(profile, todayKey, readKey<DateKey>(KEYS.weekSeen));
    return w && weekReport(history, profile, content, w).activeDays > 0 ? w : null;
  });
  const [week, setWeek] = useState<DateKey | null>(null);
  useEffect(() => { if (week) writeKey(KEYS.weekSeen, mondayOf(todayKey)); }, [week, todayKey]);
  const report: WeekReport | null = useMemo(() => (week ? weekReport(history, profile, content, week) : null), [week, history, profile, content]);
  const days = useMemo(() => (week ? weekProgress(history, profile, content, addDays(week, 6)).days : []), [week, history, profile, content]);
  return { due, report, days, open: (w: DateKey) => setWeek(w), close: () => setWeek(null) };
}

export function useWeekGoal() {
  const { history, profile, content, todayKey } = useApp();
  const w = useMemo(() => weekProgress(history, profile, content, todayKey), [history, profile, content, todayKey]);
  return { ...w, planGoal: weekGoal({ ...profile, weeklyGoal: undefined }), plan: weeklyMinutes(profile) };
}
