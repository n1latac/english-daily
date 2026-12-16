import { createContext, useContext } from "react";
import type { Content, DateKey, DayPlan, ExcuseReason, History, Profile } from "../types";
import type { DayStatus, Stats } from "../engine";
import type { T } from "../i18n";

export interface AppState {
  profile: Profile;
  history: History;
  content: Content;
  todayKey: DateKey;
  t: T;
  stats: Stats;
  plan(k: DateKey): DayPlan;
  status(k: DateKey): DayStatus;
  toggle(k: DateKey, activityId: string, on: boolean): void;
  setText(k: DateKey, field: "phrases" | "note", value: string): void;
  /** Settings change: the plan follows it from today, past days keep theirs. */
  updateProfile(patch: Partial<Profile>): void;
  /** Manual edit of one day (stored in profile.overrides). */
  editDay(k: DateKey, fn: (p: DayPlan) => DayPlan): void;
  /** Back to the engine's plan for that day. */
  resetDay(k: DateKey): void;
  setExcused(k: DateKey, reason: ExcuseReason | null): void;
  toast: { id: number; text: string } | null;
  notify(text: string): void;
  /** Deletes profile and history: the onboarding starts again. */
  reset(): void;
}

export const AppContext = createContext<AppState | null>(null);

export function useApp(): AppState {
  const v = useContext(AppContext);
  if (!v) throw new Error("useApp outside AppContext");
  return v;
}
