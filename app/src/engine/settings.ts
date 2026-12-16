import { PLAN_FIELDS, type DateKey, type PlanFields, type Profile } from "../types";
import { toKey } from "./date";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function planFields(p: Profile): PlanFields {
  const out = {} as Record<string, unknown>;
  for (const f of PLAN_FIELDS) if (p[f] !== undefined) out[f] = p[f];
  return out as unknown as PlanFields;
}

/**
 * The profile as it was on a date: the settings snapshot in force that day,
 * or the current profile. Overrides, id and language always come from `profile`.
 */
export function profileOn(profile: Profile, date: Date | DateKey): Profile {
  const past = profile.past;
  if (!past?.length) return profile;
  const k = toKey(date);
  const snap = past.find((s) => k < s.until);
  if (!snap) return profile;
  // fields missing in a snapshot (e.g. stageStart) were unset then
  const base: Profile = { ...profile };
  for (const f of PLAN_FIELDS) delete (base as Partial<Profile>)[f];
  return { ...base, ...snap.settings } as Profile;
}

/**
 * Applies a profile change from `today` on. Plan fields that change are snapshotted,
 * so every day before today keeps the plan it had (marks stay valid); today and
 * later days follow the new settings. Several changes on one day keep the first
 * snapshot. A new level or target starts the stage timeline anew from today.
 */
export function applySettings(profile: Profile, patch: Partial<Profile>, today: Date | DateKey): Profile {
  const k = toKey(today);
  const next: Profile = { ...profile, ...patch };
  const changed = PLAN_FIELDS.some((f) => f in patch && !same(profile[f], next[f]));
  if (!changed) return next;
  if (("level" in patch && patch.level !== profile.level) || ("targetLevel" in patch && patch.targetLevel !== profile.targetLevel)) {
    next.stageStart = k > next.startDate ? k : undefined;
    if (!next.stageStart) delete next.stageStart;
  }
  // nothing in the past to protect: the plan has not started yet
  if (k <= profile.startDate && k <= next.startDate) return next;
  const past = profile.past ?? [];
  const last = past[past.length - 1];
  if (!last || last.until < k) next.past = [...past, { until: k, settings: planFields(profile) }];
  return next;
}
