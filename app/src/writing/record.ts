// The writing of a day as it is stored in History (DayRecord.writing): clean on the way in and out.
import type { WritingRecord } from "../types";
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
