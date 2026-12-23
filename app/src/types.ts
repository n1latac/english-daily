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
  /** Manual edits of single days (P1-5): returned by buildDay as they are. */
  overrides?: Record<DateKey, DayPlan>;
  /**
   * Where the stage timeline (stageFor) starts counting. Set when level or target
   * change after the start, so a new route begins that day. Default: startDate.
   */
  stageStart?: DateKey;
  /**
   * Plan settings that were in force before a change, oldest first (P1-5).
   * `past[i]` applies to days before `past[i].until` (and on or after `past[i-1].until`),
   * so changing the profile rebuilds the plan from today and keeps past days as they were.
   */
  past?: PastSettings[];
  /** Minutes a week the learner aims for (P2-5). Default: the plan's own week (weeklyMinutes). */
  weeklyGoal?: number;
  /** Day the placement test was last accepted: the «first test» achievement. */
  placedAt?: DateKey;
  /** Adaptive plan (P3-2): off when false. Default on. Part of the plan settings: past days keep their value. */
  adapt?: boolean;
  /** Adaptation only touches days from this date on; set once for profiles that already had history. */
  adaptSince?: DateKey;
  /**
   * Last day of the «first phrases» window (P4, UX audit proposal 2): set once when the profile is
   * created with an empty or tiny phrase deck. Study days from startDate through this day open with
   * the in-app task «5 phrases from the starter set». Not a plan setting: it never changes later.
   */
  starterUntil?: DateKey;
  /** Skills from the last level test and the phrase queue; the plan leans on them (engine/adapt.ts). */
  skills?: SkillSnapshot;
  /** Monthly level re-check (P3-2): last test date, snooze, and how many times the level went up. */
  recheck?: { last: DateKey; snooze?: DateKey; ups?: number; /** ids of the questions asked in earlier re-checks, oldest first */ seen?: string[] };
}

export type SkillId = "grammar" | "vocab" | "reading" | "listening";

/** What the plan knows about the learner's skills; stored as a snapshot, so past days keep theirs. */
export interface SkillSnapshot {
  at: DateKey;
  /** Skills clearly below the overall level, weakest first. */
  weak: SkillId[];
  strong: SkillId[];
  /** The phrase queue has been long for a while: more time for review. */
  backlog?: boolean;
}

/** Profile fields that shape the plan. A settings change snapshots them into Profile.past. */
export const PLAN_FIELDS = [
  "level", "targetLevel", "goals", "interests", "minutesPerDay", "schedule", "weekendStyle", "startDate", "tools", "stageStart", "adapt", "skills",
] as const;
export type PlanFields = Pick<Profile, (typeof PLAN_FIELDS)[number]>;
export interface PastSettings {
  /** First day the next settings apply to (exclusive end of this snapshot). */
  until: DateKey;
  settings: PlanFields;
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
  /** Done inside the app (no external site). Never picked at random: the engine places it by its own rule. */
  inApp?: "starter";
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
  /** Activity id from the library, or "custom-…" for the learner's own task. */
  activityId: string;
  minutes: number;
  note?: string;
  /** Why this item got more time than usual (P3-2). */
  adapt?: AdaptTag;
  /** Own task (P1-5): its title and an optional link. */
  title?: string;
  url?: string;
}

/** Why a day is off: it does not break the streak. */
export type ExcuseReason = "sick" | "vacation";

export interface DayPlan {
  date: DateKey;
  kind: DayKind;
  topicId: string;
  items: DayItem[];
  /** Day marked "sick" or "vacation": kind is "rest" and items are empty. */
  excused?: ExcuseReason;
  /** Soft return (P2-5): a shorter, lighter plan after 2+ missed study days. */
  soft?: boolean;
  /** The plan before it was marked excused, to bring it back. */
  before?: Omit<DayPlan, "before">;
}

/** The plan leans towards this item because of a weak skill or a long phrase queue. */
export type AdaptTag = { why: "weak"; skill: SkillId } | { why: "backlog" } | { why: "writing" };

// ---------- history ----------

export interface DayRecord {
  done: Record<string, boolean>;
  minutes: number;
  note?: string;
  /** New phrases of the day, one per line (same as the old tracker). */
  phrases?: string;
  /** Text written for the writing check and its result (P3-3). Travels with the day in backups; never in a share link. */
  writing?: WritingRecord;
  /** Mistakes in the conversations with the AI partner (P3-1): numbers only, the text stays out of the history. */
  talk?: TalkStats;
  /** ISO time of the last change; lets a merge pick the newer copy of a day (P1-6). */
  updatedAt?: string;
}

export interface TalkStats {
  /** Conversations with a review. */
  texts: number;
  /** Words the learner wrote or said in them. */
  words: number;
  counts: Record<"grammar" | "spelling" | "style" | "punctuation", number>;
}

export interface WritingRecord {
  text: string;
  /** ISO time of the last check; the result belongs to this exact text only while `checkedText` equals it. */
  checkedAt?: string;
  provider?: "languagetool" | "claude" | "proxy";
  /** The text that was checked (the issues' offsets refer to it). */
  checkedText?: string;
  result?: {
    issues: { offset: number; length: number; message: string; replacements: string[]; category: "grammar" | "spelling" | "style" | "punctuation" }[];
    corrected?: string; explanation?: string; levelEstimate?: Level; phrases?: string[];
  };
}

export type History = Record<DateKey, DayRecord>;
