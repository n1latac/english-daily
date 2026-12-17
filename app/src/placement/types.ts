// Types for the placement test (P1-3). The bank's shape is content/schema/placement.schema.json.
import type { L10n, Level } from "../types";

export const SKILLS = ["grammar", "vocab", "reading", "listening"] as const;
export type Skill = (typeof SKILLS)[number];

/** How a question is shown. `listening` → speak `audio` with TTS, don't show it. */
export type QuestionFormat = "choice" | "error" | "reading" | "listening";

export interface PlacementQuestion {
  id: string;
  level: Level;
  skill: Skill;
  format: QuestionFormat;
  /** Grammar point or vocabulary area, e.g. "present-perfect". */
  tags?: string[];
  /** Text to read (format "reading"). */
  passage?: string;
  /** Text for speechSynthesis, lang en-US (format "listening"). */
  audio?: string;
  /** In English; "___" marks a gap. For "error" it is the whole sentence. */
  prompt: string;
  /** For "error": the parts of `prompt`, one of them wrong. */
  options: string[];
  /** Index of the correct option. */
  answer: number;
  explanation: L10n;
}

export interface PlacementBank {
  version: 1;
  /** Instruction above a question, by format. */
  instructions: Record<QuestionFormat, L10n>;
  questions: PlacementQuestion[];
}

export interface PlacementOptions {
  /** Never stop before this many answers. Default 25. */
  minQuestions: number;
  /** Always stop at this many answers. Default 35. */
  maxQuestions: number;
  /** Stop once the chosen level's probability reaches this (after minQuestions). Default 0.85. */
  stopConfidence: number;
  /** Level of the first question. Default B1; a re-check starts at the learner's own level. */
  startLevel?: Level;
  /** Ids asked in earlier tests, oldest first: the picker prefers questions that were not asked, then the longest ago. */
  seen?: string[];
}

/** `choice: null` means "I don't know": counted as wrong, removes guessing. */
export interface PlacementAnswer {
  id: string;
  choice: number | null;
  correct: boolean;
}

/** Plain data: save `seed` and `answers` to resume later with `resumePlacement`. */
export interface PlacementState {
  bank: PlacementBank;
  seed: string;
  options: PlacementOptions;
  answers: PlacementAnswer[];
}

export interface SkillResult {
  asked: number;
  correct: number;
  /** null when no question of this skill was asked. */
  level: Level | null;
  /** Ability on the internal scale (B1 band = −0.5…0.5), shrunk towards the overall ability. */
  theta: number;
}

export interface PlacementResult {
  /** Goes to profile.level. */
  level: Level;
  /** Probability (0…1) that `level` is right. */
  confidence: number;
  /** Overall ability on the internal scale. */
  theta: number;
  asked: number;
  correct: number;
  /** True when the test has stopped (nextQuestion returns null). */
  done: boolean;
  bySkill: Record<Skill, SkillResult>;
  /** Skills clearly below the overall level, weakest first. */
  weakSpots: Skill[];
  /** Skills clearly above the overall level, strongest first. */
  strongSpots: Skill[];
  /** Tags of missed questions at or below `level`, most missed first. */
  missedTags: string[];
}
