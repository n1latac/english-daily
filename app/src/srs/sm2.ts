// SM-2 as Anki uses it, on whole days. Pure: same card, grade and day → same result.
import type { DateKey } from "../types";
import { addDays } from "../engine/date";
import type { Card, Grade } from "./types";

export const START_EASE = 2.5;
export const MIN_EASE = 1.3;
export const MAX_INTERVAL = 730;
/** First interval after "easy" on a new card. */
export const EASY_FIRST = 4;
export const EASY_BONUS = 1.3;
export const HARD_FACTOR = 1.2;
/** «Hard» on a relearned card: this share of the interval it comes back with. */
export const RELEARN_HARD = 0.8;
/** A forgotten card comes back with this share of its old interval. */
export const LAPSE_FACTOR = 0.5;

const clampIvl = (n: number) => Math.min(MAX_INTERVAL, Math.max(1, Math.round(n)));
const clampEase = (e: number) => Math.max(MIN_EASE, Math.round(e * 100) / 100);

/**
 * Days until the card is due again after `grade`. 0 = it stays in today's session
 * (answered "again"): the screen shows it again a few cards later.
 */
export function nextInterval(card: Card, grade: Grade): number {
  const day = "2000-01-01";
  const next = schedule(card, grade, day);
  return next.due === day ? 0 : next.interval;
}

/** Answer a card on `today`. */
export function schedule(card: Card, grade: Grade, today: DateKey): Card {
  const c: Card = { ...card, reps: card.reps + 1, last: today };

  if (card.state !== "review") {
    // new or learning: "again" keeps it in today's session, anything else puts it on a schedule
    if (grade === 1) return { ...c, state: "learning", due: today, interval: card.interval || 1 };
    const base = Math.max(1, card.interval || 1);
    // a new card: hard 1 day, good 2, easy 4. A relearned one (after a lapse) keeps the halved interval for "good",
    // "hard" is a bit shorter and "easy" longer, so the three buttons never promise the same day.
    let ivl: number;
    if (card.state === "new") ivl = grade === 2 ? 1 : grade === 3 ? 2 : EASY_FIRST;
    else {
      const hard = Math.min(base, clampIvl(base * RELEARN_HARD));
      const good = Math.max(base, hard + 1);
      ivl = grade === 2 ? hard : grade === 3 ? good : clampIvl(Math.max(EASY_FIRST, good + 1, base * EASY_BONUS));
    }
    ivl = clampIvl(ivl);
    const ease = grade === 4 ? clampEase(card.ease + 0.15) : grade === 2 ? clampEase(card.ease - 0.15) : card.ease;
    return { ...c, state: "review", interval: ivl, due: addDays(today, ivl), ease };
  }

  const I = Math.max(1, card.interval);
  switch (grade) {
    case 1: {
      // lapse: relearn today, then come back at half the interval
      return {
        ...c, state: "learning", due: today, lapses: card.lapses + 1,
        ease: clampEase(card.ease - 0.2), interval: clampIvl(I * LAPSE_FACTOR),
      };
    }
    case 2: {
      const ivl = clampIvl(Math.max(I + 1, I * HARD_FACTOR));
      return { ...c, interval: ivl, due: addDays(today, ivl), ease: clampEase(card.ease - 0.15) };
    }
    case 3: {
      const ivl = clampIvl(Math.max(I + 1, I * card.ease));
      return { ...c, interval: ivl, due: addDays(today, ivl) };
    }
    case 4: {
      const ivl = clampIvl(Math.max(I + 2, I * card.ease * EASY_BONUS));
      return { ...c, interval: ivl, due: addDays(today, ivl), ease: clampEase(card.ease + 0.15) };
    }
  }
}
