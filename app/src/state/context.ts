import { createContext, useContext } from "react";
import type { TalkStats, WritingRecord, Content, DateKey, DayPlan, ExcuseReason, History, Profile } from "../types";
import type { DayStatus, Stats } from "../engine";
import type { T } from "../i18n";
import type { Card, Deck, DeckPrefs, Grade, StarterEntry } from "../srs";

/** Phrase cards (P2-3): the deck and its actions. */
export interface CardActions {
  answer(id: string, grade: Grade): void;
  add(front: string, back: string, tags?: string[]): void;
  /** Several cards at once (a starter set); phrases already in the deck are left alone. */
  addMany(entries: StarterEntry[]): void;
  edit(id: string, patch: Partial<Pick<Card, "front" | "back" | "tags">>): void;
  remove(id: string): void;
  /** Undo of remove. */
  restore(card: Card): void;
  prefs(patch: Partial<DeckPrefs>): void;
}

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
  /** «New phrases» also become cards (srs/reconcileDay). */
  setText(k: DateKey, field: "phrases" | "note", value: string): void;
  /** Text of the writing check and its result for a day (P3-3); null removes it. */
  setWriting(k: DateKey, w: WritingRecord | null): void;
  /** Mistake counts of a reviewed AI conversation, added to the day's (P3-1). */
  addTalk(k: DateKey, s: TalkStats): void;
  deck: Deck;
  cards: CardActions;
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
