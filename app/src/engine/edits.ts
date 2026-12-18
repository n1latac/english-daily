// Manual edits of one day (P1-5). Pure: each takes a plan and returns a new one;
// editDay stores the result in profile.overrides.
import type { Activity, Content, DateKey, DayItem, DayPlan, ExcuseReason, History, Profile } from "../types";
import { buildDay } from "./day";

/** The plan of a day as the engine would build it without an override. */
export function autoDay(profile: Profile, k: DateKey, content: Content, history?: History): DayPlan {
  const rest = { ...(profile.overrides ?? {}) };
  delete rest[k];
  return buildDay({ ...profile, overrides: rest }, k, content, history);
}

/** `history` makes the edit start from the plan the learner sees (a soft-return day stays soft). */
export function editDay(profile: Profile, k: DateKey, content: Content, fn: (p: DayPlan) => DayPlan, history?: History): Profile {
  const cur = buildDay(profile, k, content, history);
  const next = { ...fn(cur), date: k };
  return { ...profile, overrides: { ...(profile.overrides ?? {}), [k]: next } };
}

/** Drops the override: the day follows the engine again. */
export function resetDay(profile: Profile, k: DateKey): Profile {
  if (!profile.overrides?.[k]) return profile;
  const o = { ...profile.overrides };
  delete o[k];
  const { overrides: _o, ...rest } = profile;
  return Object.keys(o).length ? { ...rest, overrides: o } : rest;
}

const clamp = (a: Activity, m: number) => Math.min(a.minutes.max, Math.max(a.minutes.min, Math.round(m / 5) * 5));

export function replaceItem(plan: DayPlan, activityId: string, a: Activity): DayPlan {
  return {
    ...plan,
    items: plan.items.map((it) => (it.activityId === activityId ? { activityId: a.id, minutes: clamp(a, it.minutes) } : it)),
  };
}

export function removeItem(plan: DayPlan, activityId: string): DayPlan {
  return { ...plan, items: plan.items.filter((it) => it.activityId !== activityId) };
}

export function addItem(plan: DayPlan, item: DayItem): DayPlan {
  // a rest day with a task becomes a light day, so it counts as planned
  return { ...plan, kind: plan.kind === "rest" ? "light" : plan.kind, items: [...plan.items, item] };
}

export function addActivity(plan: DayPlan, a: Activity): DayPlan {
  return addItem(plan, { activityId: a.id, minutes: a.minutes.default });
}

export function customItem(title: string, minutes: number, url?: string, id = `custom-${Date.now().toString(36)}`): DayItem {
  const u = url?.trim();
  return {
    activityId: id, title: title.trim(), minutes: Math.max(1, Math.round(minutes)),
    ...(u ? { url: /^https?:\/\//i.test(u) ? u : `https://${u}` } : {}),
  };
}

/** Sick or vacation: a rest day, the streak goes on. `null` brings the plan back. */
export function excuse(plan: DayPlan, reason: ExcuseReason | null): DayPlan {
  if (reason === null) return plan.before ? { ...plan.before } : plan;
  const before = plan.excused ? plan.before : (({ before: _b, ...p }) => p)(plan);
  return { date: plan.date, kind: "rest", topicId: plan.topicId, items: [], excused: reason, ...(before ? { before } : {}) };
}

/** Activities that could take a slot in this plan: right level, not in the day yet. */
export function libraryFor(profile: Profile, plan: DayPlan, content: Content, level = profile.level): Activity[] {
  const used = new Set(plan.items.map((i) => i.activityId));
  return content.activities.filter((a) => !a.inApp && !used.has(a.id) && a.levels.includes(level) && (!a.needsTool || profile.tools.includes(a.needsTool)));
}
