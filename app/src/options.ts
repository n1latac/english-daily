// Choices the onboarding and settings offer. Mirrors content/schema/common.schema.json.
import type { GoalId, Level, Profile, UiLang, WeekendStyle } from "./types";

export const UI_LANGS: UiLang[] = ["ru", "uk", "en"];
export const GOALS: GoalId[] = ["speaking", "work-it", "work-general", "travel", "exam", "relocation", "study", "fun"];
export const TOPIC_TAGS = [
  "daily", "personal", "social", "work-it", "work-general", "travel", "relocation", "culture",
  "tech", "health", "food", "money", "study", "exam", "fun", "nature", "news",
] as const;
export const TOOLS = ["anki", "ai-chat", "tutor", "podcasts", "series"] as const;
export const MINUTES = [15, 30, 45, 60, 90];
export const WEEKEND_STYLES: WeekendStyle[] = ["same", "light", "review", "off"];
/** Monday-first order of Profile.schedule values (0 = Sunday). */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

/** Interests that fit each goal: preselected in the onboarding. */
export const GOAL_TAGS: Record<GoalId, string[]> = {
  speaking: ["daily", "social"],
  "work-it": ["work-it", "tech"],
  "work-general": ["work-general", "money"],
  travel: ["travel", "food", "culture"],
  exam: ["exam", "study"],
  relocation: ["relocation", "daily", "money"],
  study: ["study", "news"],
  fun: ["fun", "culture"],
};

export const nextLevel = (l: Level): Level => (l === "A1" ? "A2" : l === "A2" ? "B1" : l === "B1" ? "B2" : "C1");

/** What "Skip" gives: a gentle everyday plan that anyone can follow. */
export const RECOMMENDED: Pick<Profile, "level" | "targetLevel" | "goals" | "interests" | "minutesPerDay" | "schedule" | "weekendStyle" | "tools"> = {
  level: "A2", targetLevel: "B1", goals: ["speaking"], interests: ["daily", "travel", "fun"],
  minutesPerDay: 30, schedule: [0, 1, 2, 3, 4, 5, 6], weekendStyle: "light", tools: [],
};
