// The writing of a day as it is stored in History (DayRecord.writing): clean on the way in and out.
import type { TalkStats, WritingRecord } from "../types";
import { cleanResult } from "./text";

export const MAX_TEXT = 20_000;

/** A stored writing from anything: undefined when there is no text. Never throws; a result that has no text to belong to is dropped. */
export function cleanWriting(raw: unknown): WritingRecord | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const o = raw as Record<string, unknown>;
  if (typeof o.text !== "string" || !o.text.trim()) return undefined;
  const out: WritingRecord = { text: o.text.slice(0, MAX_TEXT) };
  if (typeof o.checkedText === "string" && o.result && typeof o.result === "object") {
    const checked = o.checkedText.slice(0, MAX_TEXT);
    out.checkedText = checked;
    out.result = cleanResult(o.result, checked);
    if (typeof o.checkedAt === "string") out.checkedAt = o.checkedAt.slice(0, 40);
    if (o.provider === "languagetool" || o.provider === "claude" || o.provider === "proxy") out.provider = o.provider;
  }
  return out;
}

const num = (x: unknown) => (typeof x === "number" && x > 0 ? Math.min(100_000, Math.floor(x)) : 0);
/** Numbers of the day's AI conversations; undefined when there were none. Nothing but numbers gets through. */
export function cleanTalkStats(raw: unknown): TalkStats | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const o = raw as { texts?: unknown; words?: unknown; counts?: Record<string, unknown> };
  if (!num(o.texts)) return undefined;
  const c = o.counts ?? {};
  return { texts: num(o.texts), words: num(o.words), counts: { grammar: num(c.grammar), spelling: num(c.spelling), style: num(c.style), punctuation: num(c.punctuation) } };
}

/** One more conversation on the same day. */
export function addTalkStats(a: TalkStats | undefined, b: TalkStats): TalkStats {
  if (!a) return b;
  const counts = { ...a.counts };
  for (const k of Object.keys(counts) as (keyof typeof counts)[]) counts[k] += b.counts[k];
  return { texts: a.texts + b.texts, words: a.words + b.words, counts };
}
