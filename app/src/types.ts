// Data contract between engine, content and storage. Mirrors ROADMAP.md → «Общий формат данных».

export type UiLang = "ru" | "uk" | "en";
export type L10n = Record<UiLang, string>;

export const LEVELS = ["A1", "A2", "B1", "B2", "C1"] as const;
export type Level = (typeof LEVELS)[number];

export type GoalId =
  | "speaking"
  | "work-it"
  | "work-general"
  | "travel"
  | "exam"
  | "relocation"
  | "study"
  | "fun";

export type TopicTag = string;

/** "YYYY-MM-DD" in the user's local calendar. */
export type DateKey = string;

export type WeekendStyle = "same" | "light" | "review" | "off";

export interface Profile {
  version: 1;
  /** Stable random id: part of the seed, so two users with equal settings still get different days. */
  id: string;
  uiLang: UiLang;
  name?: string;
  level: Level;
  targetLevel: Level;
  goals: GoalId[];
  interests: TopicTag[];
  minutesPerDay: number;
  /** Days of the week with lessons, 0 = Sunday … 6 = Saturday. */
  schedule: number[];
  weekendStyle: WeekendStyle;
  startDate: DateKey;
  tools: string[];
  overrides?: Record<DateKey, DayPlan>;
}

// ---------- content ----------

export interface Topic {
  id: string;
  title: L10n;
  hint: L10n;
  levels: Level[];
  tags: TopicTag[];
  /** Conversation questions, in English. */
  prompts: string[];
}

export type ActivityKind =
  | "vocab"
  | "listen"
  | "shadow"
  | "speak"
  | "read"
  | "write"
  | "grammar"
  | "review"
  | "watch"
  | "test";

export interface Resource {
  title: string;
  url: string;
  levels: Level[];
  free: boolean;
}

export interface Activity {
  id: string;
  kind: ActivityKind;
  title: L10n;
  desc: L10n;
  minutes: { min: number; default: number; max: number };
  levels: Level[];
  goals: GoalId[] | ["*"];
  weight: number;
  needsTool?: string;
  resources?: Resource[];
}

export interface Stage {
  from: Level;
  to: Level;
  title: L10n;
  weeksTypical: number;
  skills: L10n[];
  milestone: L10n;
}

export interface Content {
  topics: Topic[];
  activities: Activity[];
  stages: Stage[];
}

// ---------- plan ----------

export type DayKind = "study" | "light" | "review" | "rest";

export interface DayItem {
  activityId: string;
  minutes: number;
  note?: string;
}

export interface DayPlan {
  date: DateKey;
  kind: DayKind;
  topicId: string;
  items: DayItem[];
}

// ---------- history ----------

export interface DayRecord {
  done: Record<string, boolean>;
  minutes: number;
  note?: string;
  /** New phrases of the day, one per line (same as the old tracker). */
  phrases?: string;
  /** ISO time of the last change; lets a merge pick the newer copy of a day (P1-6). */
  updatedAt?: string;
}

export type History = Record<DateKey, DayRecord>;
