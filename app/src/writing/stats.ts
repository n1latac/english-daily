// What the checked texts say about the learner's mistakes: input of the adaptive plan.
import type { DateKey, History } from "../types";
import { addDays } from "../engine/date";
import { wordCount } from "./text";
import type { IssueCategory } from "./types";

export interface WritingStats {
  /** Texts that were checked and conversations that were reviewed in the period. */
  texts: number;
  words: number;
  /** Issues per category. */
  counts: Record<IssueCategory, number>;
}

/** Checked texts of the `days` days that end the day before `before`. */
export function writingStats(history: History, before: DateKey, days: number): WritingStats {
  const out: WritingStats = { texts: 0, words: 0, counts: { grammar: 0, spelling: 0, style: 0, punctuation: 0 } };
  for (let i = days; i >= 1; i--) {
    const rec = history[addDays(before, -i)];
    // conversations with the AI partner (P3-1): already counted, by its review
    if (rec?.talk) {
      out.texts += rec.talk.texts;
      out.words += rec.talk.words;
      for (const c of Object.keys(out.counts) as IssueCategory[]) out.counts[c] += rec.talk.counts[c];
    }
    const w = rec?.writing;
    if (!w?.result || !w.checkedText) continue;
    out.texts++;
    out.words += wordCount(w.checkedText);
    for (const it of w.result.issues) out.counts[it.category]++;
  }
  return out;
}

/** Grammar mistakes per 100 words. */
export const grammarRate = (s: WritingStats) => (s.words ? (s.counts.grammar / s.words) * 100 : 0);
