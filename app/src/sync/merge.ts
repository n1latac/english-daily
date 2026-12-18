// Merging two copies of one row: this device's and the server's. Pure functions.
// Used when both sides changed the same row since the last sync, and for every row on the first
// sync of a device that already has data. Nothing done on either side is lost:
//   days    — the newer copy (updatedAt) is the base; done tasks are united, minutes take the larger, phrases are united;
//   cards   — the more advanced SRS state (more answers), then the newer edit; a live card beats a deletion;
//   profile — the newer change;
//   state   — awards keep the earliest date of each, «seen» dates the latest, the deck's deleted phrases are united.
import type { DayRecord } from "../types";
import type { Card } from "../srs";
import { DECK_ROW, type Row } from "./rows";

function unionLines(a = "", b = ""): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of [...a.split("\n"), ...b.split("\n")]) {
    const k = line.trim();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(line.trimEnd());
  }
  return out.join("\n");
}

export function mergeDays(a: DayRecord, b: DayRecord): DayRecord {
  const [older, newer] = (a.updatedAt ?? "") > (b.updatedAt ?? "") ? [b, a] : [a, b];
  const done: Record<string, boolean> = {};
  for (const [id, on] of [...Object.entries(older.done), ...Object.entries(newer.done)]) if (on) done[id] = true;
  const out: DayRecord = { ...older, ...newer, done, minutes: Math.max(a.minutes || 0, b.minutes || 0) };
  const phrases = unionLines(newer.phrases, older.phrases);
  if (phrases) out.phrases = phrases; else delete out.phrases;
  if (!newer.note && older.note) out.note = older.note;
  if (!newer.writing && older.writing) out.writing = older.writing;
  return out;
}

/** The card that has seen more practice; on a tie, the later edit. */
export function pickCard(a: Card, b: Card): Card {
  if (a.reps !== b.reps) return a.reps > b.reps ? a : b;
  return b.updatedAt > a.updatedAt ? b : a;
}

type Dates = Record<string, string>;
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

function earliest(a: unknown, b: unknown): Dates {
  const out: Dates = isObj(a) ? { ...(a as Dates) } : {};
  if (isObj(b)) for (const [k, v] of Object.entries(b as Dates)) if (typeof v === "string" && (!out[k] || v < out[k])) out[k] = v;
  return out;
}
const latest = (a: unknown, b: unknown) => (typeof a === "string" && typeof b === "string" ? (a > b ? a : b) : (a ?? b));

function mergeDeckMeta(local: Record<string, unknown>, remote: Record<string, unknown>, localNewer: boolean) {
  const removed = [...new Set([...(Array.isArray(local.removed) ? local.removed : []), ...(Array.isArray(remote.removed) ? remote.removed : [])])];
  const log: Record<string, { reviews: number; fresh: number }> = { ...(isObj(local.log) ? (local.log as never) : {}) };
  if (isObj(remote.log)) {
    for (const [k, v] of Object.entries(remote.log as typeof log)) {
      const x = log[k];
      log[k] = x ? { reviews: Math.max(x.reviews, v.reviews), fresh: Math.max(x.fresh, v.fresh) } : v;
    }
  }
  return { removed, log, prefs: localNewer ? local.prefs ?? remote.prefs : remote.prefs ?? local.prefs };
}

/**
 * Both sides have the row: the merged copy. `localAt` is when this device changed it
 * (for rows that carry no time of their own: profile, settings).
 */
export function mergeRow(local: Row, remote: Row, localAt = local.updatedAt): Row {
  const localNewer = (localAt || "") > (remote.updatedAt || "");
  switch (local.table) {
    case "days": {
      const data = mergeDays(local.data as unknown as DayRecord, remote.data as unknown as DayRecord);
      return { ...local, data: data as unknown as Record<string, unknown>, updatedAt: data.updatedAt ?? "" };
    }
    case "cards": {
      if (remote.deleted) return local.deleted ? remote : local;
      if (local.deleted) return remote;
      const c = pickCard(local.data as unknown as Card, remote.data as unknown as Card);
      return c === (local.data as unknown) ? local : remote;
    }
    case "profiles":
      return localNewer ? { ...local, updatedAt: localAt } : remote;
    case "app_state": {
      const at = localNewer ? localAt : remote.updatedAt;
      if (local.id === DECK_ROW) return { ...local, data: mergeDeckMeta(local.data, remote.data, localNewer), updatedAt: at };
      if (local.id === "awards") return { ...local, data: { v: earliest(local.data.v, remote.data.v) }, updatedAt: at };
      if (local.id === "week_seen" || local.id === "adapt_hint") return { ...local, data: { v: latest(local.data.v, remote.data.v) }, updatedAt: at };
      return localNewer ? { ...local, updatedAt: localAt } : remote;
    }
  }
}
