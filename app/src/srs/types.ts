import type { DateKey } from "../types";

/** 1 = again, 2 = hard, 3 = good, 4 = easy (Anki's buttons). */
export type Grade = 1 | 2 | 3 | 4;
export const GRADES: Grade[] = [1, 2, 3, 4];

/** new: never answered; learning: answered "again" and waits to be seen again; review: on a schedule. */
export type CardState = "new" | "learning" | "review";

export interface Card {
  /** Stable id from the phrase text, so the same phrase gets the same id on every device. */
  id: string;
  /** The English phrase. */
  front: string;
  /** Translation or a note; may be empty. */
  back: string;
  tags: string[];
  /** Day whose «New phrases» line made the card; absent for cards added on the Phrases screen. */
  source?: DateKey;
  createdAt: string; // ISO
  updatedAt: string; // ISO
  /** Changed by hand on the Phrases screen: the day's text no longer rewrites or removes it. */
  edited?: boolean;
  state: CardState;
  /** Next day to show it (for new cards: the day it was made). */
  due: DateKey;
  /** Current interval in days; for a learning card, the interval it gets when it is answered right. */
  interval: number;
  /** SM-2 ease factor. */
  ease: number;
  reps: number;
  lapses: number;
  /** Last day it was answered. */
  last?: DateKey;
}

export type Voice = "en-US" | "en-GB";
/** read: phrase first, translation on the back. say: translation first, the learner says the phrase aloud. */
export type ReviewMode = "read" | "say";

export interface DeckPrefs {
  newPerDay: number;
  voice: Voice;
  slow: boolean;
  mode: ReviewMode;
  /** Say-aloud mode: speak the phrase by itself when the card is flipped. Off unless the learner turns it on. */
  autoSpeak: boolean;
}

export interface DayLog {
  /** Answers given that day (every press counts). */
  reviews: number;
  /** New cards seen for the first time that day. */
  fresh: number;
}

export interface Deck {
  version: 1;
  cards: Card[];
  /** Normalised fronts the learner deleted: the day's text does not bring them back. */
  removed: string[];
  log: Record<DateKey, DayLog>;
  prefs: DeckPrefs;
}

export const DECK_VERSION = 1 as const;
export const DEFAULT_PREFS: DeckPrefs = { newPerDay: 10, voice: "en-US", slow: false, mode: "read", autoSpeak: false };

export function emptyDeck(): Deck {
  return { version: DECK_VERSION, cards: [], removed: [], log: {}, prefs: { ...DEFAULT_PREFS } };
}
