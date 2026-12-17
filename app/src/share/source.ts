// From the app's state to the plain facts a snapshot may use. Only `phrases` of a day record
// is ever read here: notes stay out by construction.
import type { DateKey, History } from "../types";
import type { AppState } from "../state/context";
import type { DayChar, ShareSource } from "./snapshot";

export function shareSource(s: Pick<AppState, "todayKey" | "profile" | "stats" | "status">): ShareSource {
  const { profile, stats, todayKey } = s;
  return {
    today: todayKey,
    lang: profile.uiLang,
    startDate: profile.startDate,
    level: profile.level,
    targetLevel: profile.targetLevel,
    streak: stats.streak,
    bestStreak: stats.bestStreak,
    totalMinutes: stats.totalMinutes,
    activeDays: stats.activeDays,
    day: (k: DateKey): DayChar => {
      if (k < profile.startDate) return "-";
      const st = s.status(k);
      if (st === "full") return "f";
      if (st === "part") return "p";
      if (st === "rest") return "r";
      return k === todayKey ? "n" : "m";
    },
  };
}

/** Phrases from the day records, newest day first, each once. */
export function recentPhrases(history: History, today: DateKey, limit = 40): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const k of Object.keys(history).filter((k) => k <= today).sort().reverse()) {
    for (const line of (history[k].phrases ?? "").split("\n")) {
      const p = line.trim();
      if (!p || seen.has(p.toLowerCase())) continue;
      seen.add(p.toLowerCase());
      out.push(p);
      if (out.length >= limit) return out;
    }
  }
  return out;
}
