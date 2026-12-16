import type { Profile, UiLang } from "./types";
import { keyOf } from "./engine/date";

export const PROFILE_VERSION = 1 as const;

export function newId(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

export function guessLang(): UiLang {
  const l = (globalThis.navigator?.language ?? "ru").slice(0, 2);
  return l === "uk" ? "uk" : l === "en" ? "en" : "ru";
}

/** Temporary profile until onboarding (P1-4) exists. */
export function defaultProfile(today: Date = new Date()): Profile {
  return {
    version: PROFILE_VERSION,
    id: newId(),
    uiLang: guessLang(),
    level: "A2",
    targetLevel: "B2",
    goals: ["speaking", "work-it"],
    interests: ["it", "work", "tech"],
    minutesPerDay: 60,
    schedule: [0, 1, 2, 3, 4, 5, 6],
    weekendStyle: "review",
    startDate: keyOf(today),
    tools: ["ai-chat", "anki"],
  };
}
