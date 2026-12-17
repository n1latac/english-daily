// Starter sets of phrases (content/phrases.json): cards for a level, without duplicates. All pure.
import type { Level, UiLang } from "../types";
import { norm } from "./deck";
import type { Deck } from "./types";

/** A phrase of the starter set as it is stored in content/phrases.json. */
export interface StarterPhrase { en: string; ru: string; uk: string; example: string }
export type StarterSets = { levels: Record<string, StarterPhrase[]> };

/** What becomes a card: the phrase, what is on its back and the tags. */
export interface StarterEntry { front: string; back: string; tags: string[] }

export const STARTER_TAG = "starter";

/**
 * The set for `level` as card entries. The back is the translation into the interface language;
 * with an English interface there is no translation to show, so the back is the example sentence.
 */
export function starterEntries(sets: StarterSets, level: Level, lang: UiLang): StarterEntry[] {
  return (sets.levels[level] ?? []).map((p) => ({
    front: p.en,
    back: lang === "en" ? p.example : p[lang],
    tags: [STARTER_TAG, level.toLowerCase()],
  }));
}

/** How the set meets the deck: phrases already there (any card, any case) are skipped. */
export function splitStarter(deck: Deck, entries: StarterEntry[]): { fresh: StarterEntry[]; have: number } {
  const have = new Set(deck.cards.map((c) => norm(c.front)));
  const fresh: StarterEntry[] = [];
  for (const e of entries) {
    const k = norm(e.front);
    if (!k || have.has(k)) continue;
    have.add(k);
    fresh.push(e);
  }
  return { fresh, have: entries.length - fresh.length };
}
