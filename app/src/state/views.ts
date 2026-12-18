// View models: everything a screen shows, computed from AppState. Components only render these.
import { useState } from "react";
import type { Activity, ActivityKind, AdaptTag, DateKey, DayKind, ExcuseReason, Resource, Topic } from "../types";
import {
  addActivity, addDays, addItem, customItem, daysBetween, libraryFor, mondayOf, parseKey, planMinutes, profileOn, removeItem,
  replaceItem, stageFor, topicFor, weekIndex, type DayStatus, type StageInfo, type WeekStat,
} from "../engine";
import { useApp } from "./context";
import { queueInfo, SRS_ACTIVITIES } from "../srs";


export interface DayTask {
  activityId: string;
  activity?: Activity;
  /** The learner's own task (title and link typed by hand). */
  custom: boolean;
  title: string;
  desc: string;
  note?: string;
  /** Got more time than usual because of a weak skill or a long phrase queue (P3-2). */
  adapt?: AdaptTag;
  minutes: number;
  done: boolean;
  resources: Resource[];
  /** «Review your phrases» task on today: link to the Phrases screen with how many cards wait (P2-3). */
  srs?: { waiting: number; cards: number; label: string };
  /** An in-app task on today (the starter phrases): opens its session at #starter instead of a site. */
  inApp?: boolean;
}

export interface DayView {
  k: DateKey;
  isToday: boolean;
  editable: boolean;
  dayIndex: number;
  kind: DayKind;
  eyebrow: string;
  title: string;
  status: DayStatus;
  pill: string;
  topic?: Topic;
  topicTitle: string;
  topicHint: string;
  tasks: DayTask[];
  totalMinutes: number;
  doneMinutes: number;
  phrasesText: string;
  phrases: string[];
  note: string;
  toggle(activityId: string, on: boolean): void;
  setPhrases(v: string): void;
  setNote(v: string): void;
  // ---- manual edits (P1-5) ----
  /** The day can be edited: on or after the plan start. */
  canEdit: boolean;
  /** The plan was changed by hand (profile.overrides has this day). */
  edited: boolean;
  excused?: ExcuseReason;
  /** Library activities that fit this day and are not in it yet. */
  library: Activity[];
  replace(activityId: string, withId: string): void;
  remove(activityId: string): void;
  add(activityId: string): void;
  addCustom(title: string, minutes: number, url?: string): void;
  excuse(reason: ExcuseReason | null): void;
  resetEdits(): void;
}

export function useDayView(k: DateKey): DayView {
  const { plan, history, content, profile, todayKey, t, status, toggle, setText, editDay, resetDay, setExcused, deck } = useApp();
  const waiting = k === todayKey ? queueInfo(deck, todayKey).total : 0;
  const srsFor = (id: string): DayTask["srs"] => {
    if (k !== todayKey || !SRS_ACTIVITIES.includes(id)) return undefined;
    const label = !deck.cards.length ? t.t("ph.waitingEmpty") : waiting ? t.t("ph.waiting", { n: waiting }) : t.t("ph.waitingNone");
    return { waiting, cards: deck.cards.length, label };
  };
  const p = plan(k);
  const rec = history[k];
  const st = status(k);
  const topic = content.topics.find((x) => x.id === p.topicId);
  const level = profileOn(profile, k).level;
  const tasks: DayTask[] = p.items.map((it) => {
    const a = content.activities.find((x) => x.id === it.activityId);
    const own: Resource[] = it.url ? [{ title: hostOf(it.url), url: it.url, levels: [], free: true }] : [];
    return {
      activityId: it.activityId, activity: a, custom: !a,
      title: it.title || (a ? t.l(a.title) : it.activityId),
      desc: a ? t.l(a.desc) : it.url ? hostOf(it.url) : "",
      note: it.note, adapt: it.adapt, minutes: it.minutes,
      done: !!rec?.done[it.activityId],
      resources: [...own, ...(a?.resources ?? []).filter((r) => !r.levels.length || r.levels.includes(level))],
      srs: srsFor(it.activityId),
      inApp: k === todayKey && !!a?.inApp,
    };
  });
  const totalMinutes = tasks.reduce((s, x) => s + x.minutes, 0);
  const doneMin = tasks.reduce((s, x) => s + (x.done ? x.minutes : 0), 0);
  const idx = k >= profile.startDate ? daysBetween(profile.startDate, k) + 1 : 0;
  const isToday = k === todayKey;
  const pill =
    p.excused && st === "rest" ? t.any(`pill.${p.excused}`)
    : st === "full" ? t.t("pill.full", { n: doneMin })
    : st === "part" ? `${doneMin} / ${t.t("min", { n: totalMinutes })}`
    : st === "rest" ? t.t("pill.rest")
    : k < profile.startDate ? t.t("pill.before")
    : isToday ? t.t("pill.none") : t.t("pill.miss");
  const phrasesText = rec?.phrases ?? "";
  return {
    k, isToday, editable: k <= todayKey, dayIndex: idx, kind: p.kind,
    eyebrow: `${isToday ? `${t.t("today")} · ` : ""}${t.kind(p.kind)}${totalMinutes ? ` · ${t.t("min", { n: totalMinutes })}` : ""}`,
    title: `${t.dayTitle(k)}${idx > 0 ? ` · ${t.t("dayN", { n: idx })}` : ""}`,
    status: st, pill, topic,
    topicTitle: topic ? t.l(topic.title) : "",
    topicHint: topic ? t.l(topic.hint) : "",
    tasks, totalMinutes, doneMinutes: doneMin,
    phrasesText,
    phrases: phrasesText.split("\n").map((s) => s.trim()).filter(Boolean),
    note: rec?.note ?? "",
    toggle: (id, on) => toggle(k, id, on),
    setPhrases: (v) => setText(k, "phrases", v),
    setNote: (v) => setText(k, "note", v),
    canEdit: k >= profile.startDate,
    edited: !!profile.overrides?.[k],
    excused: p.excused,
    library: libraryFor(profile, p, content, level),
    replace: (id, withId) => { const a = byId(withId); if (a) editDay(k, (x) => replaceItem(x, id, a)); },
    remove: (id) => editDay(k, (x) => removeItem(x, id)),
    add: (id) => { const a = byId(id); if (a) editDay(k, (x) => addActivity(x, a)); },
    addCustom: (title, minutes, url) => editDay(k, (x) => addItem(x, customItem(title, minutes, url))),
    excuse: (reason) => setExcused(k, reason),
    resetEdits: () => resetDay(k),
  };
  function byId(id: string) { return content.activities.find((a) => a.id === id); }
}

function hostOf(url: string) {
  try { return new URL(url).host.replace(/^www\./, ""); } catch { return url; }
}

/** Visual status of a day in the week strip, month and year: what the circle/dot shows. */
export type DayCls = "full" | "part" | "miss" | "frozen" | "rest" | "off" | "none" | "future" | "before";
export const isActive = (c: string) => c === "full" || c === "part";

function useDayCls() {
  const { todayKey, status, profile, plan, stats } = useApp();
  return (k: DateKey): DayCls => {
    const st = status(k);
    if (st === "full" || st === "part") return k > todayKey ? "future" : st;
    if (st === "rest" && plan(k).excused) return "off";
    if (k > todayKey) return "future";
    if (k < profile.startDate) return "before";
    if (st === "rest") return "rest";
    if (k === todayKey) return "none";
    // a missed day a freeze covered: the streak went on through it (P2-5)
    return stats.frozen.includes(k) ? "frozen" : "miss";
  };
}

/** ", whole plan" / ", part of the plan" / ", day off" after a day's name, for screen readers. */
function statusWords(t: ReturnType<typeof useApp>["t"], c: DayCls | "empty"): string {
  return c === "full" ? `, ${t.t("lg.full")}` : c === "part" ? `, ${t.t("lg.part")}` : c === "off" ? `, ${t.t("lg.off")}` : c === "frozen" ? `, ${t.t("mo.frozenDay")}` : "";
}

export interface StripDay { k: DateKey; dow: string; day: number; cls: DayCls; isToday: boolean; disabled: boolean; label: string }

/** Mon…Sun of the week that contains `anchor` (today by default). */
export function useWeekStrip(anchor?: DateKey): StripDay[] {
  const { todayKey, t, profile } = useApp();
  const cls = useDayCls();
  const mon = mondayOf(anchor ?? todayKey);
  return Array.from({ length: 7 }, (_, i) => {
    const k = addDays(mon, i), c = cls(k);
    return {
      k, dow: t.weekdayShort(k), day: parseKey(k).getDate(), cls: c, isToday: k === todayKey,
      disabled: k < profile.startDate, label: `${t.dayTitle(k)}${statusWords(t, c)}`,
    };
  });
}

export interface MonthCell { k: DateKey | null; day: number; cls: DayCls | "empty"; isToday: boolean; label: string }

export function useMonth(initial: DateKey) {
  const { t, todayKey, profile } = useApp();
  const cls = useDayCls();
  const first = (k: DateKey) => { const d = parseKey(k); return new Date(d.getFullYear(), d.getMonth(), 1); };
  const [month, setMonth] = useState(() => first(initial));
  const [dir, setDir] = useState(0);
  const off = (month.getDay() + 6) % 7;
  const dim = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells: MonthCell[] = Array.from({ length: off }, () => ({ k: null, day: 0, cls: "empty", isToday: false, label: "" }));
  for (let day = 1; day <= dim; day++) {
    const d = new Date(month.getFullYear(), month.getMonth(), day);
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const c = cls(k);
    cells.push({ k, day, cls: c, isToday: k === todayKey, label: `${t.dayTitle(k)}${statusWords(t, c)}` });
  }
  const startMonth = first(profile.startDate < todayKey ? profile.startDate : todayKey);
  const todayMonth = first(todayKey);
  const go = (to: Date) => { setDir(to > month ? 1 : to < month ? -1 : 0); setMonth(to); };
  return {
    title: t.monthLong(month.getMonth()), year: month.getFullYear(), monthIndex: month.getMonth(), key: `${month.getFullYear()}-${month.getMonth()}`,
    dows: t.dows(), cells, dir, color: month.getMonth() + 1,
    // two months ahead: enough to mark a vacation or edit a coming day
    canPrev: month > startMonth, canNext: month < new Date(todayMonth.getFullYear(), todayMonth.getMonth() + 2, 1),
    prev: () => go(new Date(month.getFullYear(), month.getMonth() - 1, 1)),
    next: () => go(new Date(month.getFullYear(), month.getMonth() + 1, 1)),
    goTo: (y: number, m: number) => go(new Date(y, m, 1)),
  };
}

export interface MiniMonth { key: string; y: number; m: number; title: string; lead: number; days: { k: DateKey; cls: DayCls; isToday: boolean }[]; active: number }

/** Months from the plan start (at most the last 12) to the current one, oldest first. */
export function useYear() {
  const { t, todayKey, profile } = useApp();
  const cls = useDayCls();
  const today = parseKey(todayKey);
  let s = parseKey(profile.startDate < todayKey ? profile.startDate : todayKey);
  const minStart = new Date(today.getFullYear(), today.getMonth() - 11, 1);
  if (s < minStart) s = minStart;
  const months: MiniMonth[] = [];
  let total = 0;
  for (let d = new Date(s.getFullYear(), s.getMonth(), 1); d <= today; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    const y = d.getFullYear(), m = d.getMonth(), dim = new Date(y, m + 1, 0).getDate();
    const days = Array.from({ length: dim }, (_, i) => {
      const k = `${y}-${String(m + 1).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`;
      return { k, cls: cls(k), isToday: k === todayKey };
    });
    const active = days.filter((x) => isActive(x.cls)).length;
    total += active;
    months.push({ key: `${y}-${m}`, y, m, title: t.monthLong(m), lead: (d.getDay() + 6) % 7, days, active });
  }
  return { months, caption: t.t("yearCaption", { n: total, days: t.days(total) }) };
}

export interface WeekRow extends WeekStat { label: string; minutesLabel: string }
export interface KindRow { kind: ActivityKind | "custom"; title: string; minutes: number; share: number; label: string }

export function useStatsView() {
  const { stats, t, history, plan, content, todayKey } = useApp();
  const byKind = new Map<ActivityKind | "custom", number>();
  for (const [k, rec] of Object.entries(history)) {
    if (k > todayKey) continue;
    for (const it of plan(k).items) {
      if (!rec.done[it.activityId]) continue;
      const a = content.activities.find((x) => x.id === it.activityId);
      const kind = a ? a.kind : "custom";
      byKind.set(kind, (byKind.get(kind) ?? 0) + it.minutes);
    }
  }
  const max = Math.max(1, ...byKind.values());
  const kinds: KindRow[] = [...byKind.entries()].sort((a, b) => b[1] - a[1]).map(([kind, minutes]) => {
    return { kind, minutes, share: minutes / max, title: kind === "custom" ? t.t("de.custom") : t.any(`ak.${kind}`), label: t.t("min", { n: minutes }) };
  });
  const weeks: WeekRow[] = stats.weeks.slice(-12).reverse().map((w) => ({
    ...w,
    label: t.t("weekOf", { d: t.short(w.weekStart) }),
    minutesLabel: `${w.minutes} / ${t.t("min", { n: w.plannedMinutes })} · ${w.activeDays}/${w.plannedDays}`,
  }));
  return { stats, weeks, kinds, hours: t.hours(stats.totalMinutes) };
}

export function usePlanView() {
  const { profile, content, todayKey, t, plan } = useApp();
  const info: StageInfo = stageFor(profile, todayKey, content);
  const mon = mondayOf(todayKey);
  const dowNames = t.dows("long");
  const actTitle = (id: string) => {
    const a = content.activities.find((x) => x.id === id);
    return a ? t.l(a.title) : id;
  };
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = plan(addDays(mon, i));
    return {
      k: d.date, isToday: d.date === todayKey,
      head: `${dowNames[i]} · ${d.items.length ? t.t("min", { n: planMinutes(d) }) : d.date < profile.startDate ? t.t("pill.before") : t.kind("rest")}`,
      body: d.items.map((it) => `${actTitle(it.activityId)} ${it.minutes}`).join(" · ") || "—",
    };
  });
  const started = todayKey >= profile.startDate;
  const curW = weekIndex(profile, todayKey);
  const topics = Array.from({ length: 8 }, (_, i) => {
    const w = (started ? curW : 0) + i;
    const tp = topicFor(profile, addDays(profile.startDate, w * 7), content);
    const now = started && w === curW;
    return { w, now, head: `${t.t("weekN", { n: w + 1 })}${now ? ` · ${t.t("stageNow")}` : ""}`, title: tp ? t.l(tp.title) : "—" };
  });
  const stages = info.stages.map((s, i) => ({
    key: s.stage.from, now: i === info.index,
    range: `${t.t("stageRange", { from: s.stage.from, to: s.stage.to, w: Math.round((s.endDay - s.startDay + 1) / 7) })}${i === info.index ? ` · ${t.t("stageNow")}` : ""}`,
    title: t.l(s.stage.title),
    dates: `${t.short(s.startDate)} — ${t.short(s.endDate)}`,
    skills: s.stage.skills.map((x) => t.l(x)),
    milestone: t.l(s.stage.milestone),
  }));
  const progressLabel = info.current
    ? t.t("planProgress", { n: Math.max(1, info.dayIndex + 1), total: info.totalDays, eta: info.etaDate ? t.short(info.etaDate) : "" })
    : info.stages.length && info.index >= info.stages.length ? t.t("targetReached") : "";
  const profileRows: [string, string][] = [
    [t.t("p.level"), `${profile.level} → ${profile.targetLevel}`],
    [t.t("p.minutes"), t.t("min", { n: profile.minutesPerDay })],
    [t.t("p.schedule"), [1, 2, 3, 4, 5, 6, 0].filter((d) => profile.schedule.includes(d)).map((d) => t.dows()[(d + 6) % 7]).join(", ")],
    [t.t("p.weekend"), t.ws(profile.weekendStyle)],
    [t.t("p.goals"), profile.goals.map((g) => t.any(`goal.${g}`)).join(", ")],
    [t.t("p.start"), t.short(profile.startDate)],
  ];
  return { title: t.t("stagesTitle", { target: profile.targetLevel }), progress: info.progress, progressLabel, stages, week, topics, profileRows };
}
