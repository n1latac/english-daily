import type { DayKind, Profile } from "../types";

/**
 * Kind of a weekday for a profile, before overrides and startDate.
 * A day outside `schedule` is a rest day. Saturday and Sunday inside `schedule`
 * follow `weekendStyle`: same → normal study, light → shorter day,
 * review → review and writing, off → rest.
 */
export function kindOfWeekday(profile: Profile, dow: number): DayKind {
  if (!profile.schedule.includes(dow)) return "rest";
  if (dow !== 0 && dow !== 6) return "study";
  switch (profile.weekendStyle) {
    case "light": return "light";
    case "review": return "review";
    case "off": return "rest";
    default: return "study";
  }
}

/** Minutes the engine aims to fill for a day kind. */
export function budgetFor(profile: Profile, kind: DayKind): number {
  const m = Math.max(5, Math.round(profile.minutesPerDay));
  if (kind === "rest") return 0;
  if (kind === "light") return Math.max(10, Math.round(m / 2 / 5) * 5);
  return m;
}
