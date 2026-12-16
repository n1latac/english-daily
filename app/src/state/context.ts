import { createContext, useContext } from "react";
import type { Content, DateKey, DayPlan, History, Profile } from "../types";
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
  reset(): void;
}

export const AppContext = createContext<AppState | null>(null);

export function useApp(): AppState {
  const v = useContext(AppContext);
  if (!v) throw new Error("useApp outside AppContext");
  return v;
}
