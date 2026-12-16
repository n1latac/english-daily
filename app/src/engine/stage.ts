import { LEVELS, type Content, type DateKey, type Level, type Profile, type Stage } from "../types";
import { addDays, daysBetween, toKey } from "./date";
import { budgetFor, kindOfWeekday } from "./schedule";

/** weeksTypical in content assumes about this many minutes of practice a week. */
export const BASELINE_WEEKLY_MINUTES = 300;

export interface StageSpan {
  stage: Stage;
  /** Inclusive day indexes from profile.startDate. */
  startDay: number;
  endDay: number;
  startDate: DateKey;
  endDate: DateKey;
}

export interface StageInfo {
  stages: StageSpan[];
  /** Index into stages; -1 before start, stages.length when the target is reached. */
  index: number;
  current: StageSpan | null;
  /** Level the learner is working at on this date. */
  level: Level;
  /** Days since startDate (0 = first day). */
  dayIndex: number;
  /** 0…1, share of the planned way to targetLevel. */
  progress: number;
  totalDays: number;
  etaDate: DateKey | null;
  weeklyMinutes: number;
}

const levelIdx = (l: Level) => LEVELS.indexOf(l);

export function weeklyMinutes(profile: Profile): number {
  let sum = 0;
  for (let dow = 0; dow < 7; dow++) sum += budgetFor(profile, kindOfWeekday(profile, dow));
  return sum;
}

function chain(profile: Profile, content: Content): Stage[] {
  const out: Stage[] = [];
  for (let i = levelIdx(profile.level); i < levelIdx(profile.targetLevel); i++) {
    const from = LEVELS[i], to = LEVELS[i + 1];
    out.push(
      content.stages.find((s) => s.from === from && s.to === to) ?? {
        from, to,
        title: { ru: `${from} → ${to}`, uk: `${from} → ${to}`, en: `${from} → ${to}` },
        weeksTypical: 12, skills: [],
        milestone: { ru: `Уровень ${to}`, uk: `Рівень ${to}`, en: `Level ${to}` },
      },
    );
  }
  return out;
}

const memo = new WeakMap<Content, Map<string, StageSpan[]>>();

/** Stage timeline for a profile; durations scale with the weekly minutes the profile plans. */
export function stageTimeline(profile: Profile, content: Content): StageSpan[] {
  const start = profile.stageStart ?? profile.startDate;
  const key = [profile.level, profile.targetLevel, start, profile.minutesPerDay, profile.schedule.join(), profile.weekendStyle].join("|");
  let m = memo.get(content);
  if (!m) memo.set(content, (m = new Map()));
  const hit = m.get(key);
  if (hit) return hit;
  const scale = Math.min(4, Math.max(0.5, BASELINE_WEEKLY_MINUTES / Math.max(1, weeklyMinutes(profile))));
  let day = 0;
  const spans = chain(profile, content).map((stage) => {
    const len = Math.max(7, Math.round(stage.weeksTypical * 7 * scale));
    const span: StageSpan = {
      stage, startDay: day, endDay: day + len - 1,
      startDate: addDays(start, day), endDate: addDays(start, day + len - 1),
    };
    day += len;
    return span;
  });
  m.set(key, spans);
  return spans;
}

export function stageFor(profile: Profile, date: Date | DateKey, content: Content): StageInfo {
  const k = toKey(date);
  const stages = stageTimeline(profile, content);
  const start = profile.stageStart ?? profile.startDate;
  const dayIndex = daysBetween(start, k);
  const totalDays = stages.length ? stages[stages.length - 1].endDay + 1 : 0;
  let index: number;
  if (dayIndex < 0) index = -1;
  else {
    index = stages.findIndex((s) => dayIndex <= s.endDay);
    if (index < 0) index = stages.length;
  }
  const current = index >= 0 && index < stages.length ? stages[index] : null;
  const level: Level = current ? current.stage.from : index < 0 || !stages.length ? profile.level : profile.targetLevel;
  return {
    stages, index, current, level, dayIndex, totalDays,
    progress: totalDays ? Math.min(1, Math.max(0, (dayIndex + 1) / totalDays)) : 1,
    etaDate: totalDays ? addDays(start, totalDays - 1) : null,
    weeklyMinutes: weeklyMinutes(profile),
  };
}

