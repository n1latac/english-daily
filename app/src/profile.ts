import { pathLang, storedLang } from "./landing/lang";
import type { DateKey, Profile, UiLang } from "./types";
import { RECOMMENDED } from "./options";
import { keyOf } from "./engine/date";

export const PROFILE_VERSION = 1 as const;

export function newId(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

/**
 * The interface language is already known: chosen on the landing, or the browser speaks one of
 * ours. Then the onboarding skips its language step (UX audit, proposal 1); the switch stays in its header.
 */
export function langKnown(): boolean {
  if (pathLang() ?? storedLang()) return true;
  const l = (globalThis.navigator?.language ?? "").slice(0, 2);
  return l === "ru" || l === "uk" || l === "en";
}

export function guessLang(): UiLang {
  // chosen on the landing (or its /en/, /uk/ address) before the onboarding
  const chosen = pathLang() ?? storedLang();
  if (chosen) return chosen;
  const l = (globalThis.navigator?.language ?? "ru").slice(0, 2);
  return l === "uk" ? "uk" : l === "en" ? "en" : "ru";
}

/** Recommended profile: what "Skip" in the onboarding gives, and the base for migrations. */
export function defaultProfile(today: Date | DateKey = new Date(), lang: UiLang = guessLang()): Profile {
  return {
    version: PROFILE_VERSION,
    id: newId(),
    uiLang: lang,
    ...RECOMMENDED,
    goals: [...RECOMMENDED.goals],
    interests: [...RECOMMENDED.interests],
    schedule: [...RECOMMENDED.schedule],
    tools: [...RECOMMENDED.tools],
    startDate: typeof today === "string" ? today : keyOf(today),
  };
}
