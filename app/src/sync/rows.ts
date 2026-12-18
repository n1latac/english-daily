// What is synced and how it maps to rows of the Supabase tables (supabase/migrations/0001_accounts.sql).
// Pure: reads and writes go through a KeyValue, so tests pass a Map-backed one.
//
// Only the keys listed here leave the device. The learner's Claude key (KEYS.claudeKey) is not
// among them on purpose, and `assertNoSecrets` stops a push if it ever shows up in a row.
import type { History, Profile } from "../types";
import { KEYS, migrateHistory, migrateProfile, type KeyValue } from "../storage";
import { emptyDeck, migrateDeck, type Card, type Deck } from "../srs";

export type Table = "profiles" | "days" | "cards" | "app_state";

export interface Row {
  table: Table;
  /** day "2026-12-16", card id, app_state key, or "me" for the profile */
  id: string;
  data: Record<string, unknown>;
  /** device time of the last change (ISO); "" when unknown */
  updatedAt: string;
  /** cards only: the card was deleted (a tombstone) */
  deleted?: boolean;
  /** server time of the write, on rows that came from the server */
  serverAt?: string;
}

/** app_state rows ↔ localStorage keys. Device-only things (theme, reminders, the Claude key) are not here. */
export const STATE_KEYS = {
  awards: KEYS.awards,
  week_seen: KEYS.weekSeen,
  adapt_hint: KEYS.adaptHint,
  writing_prefs: KEYS.writingPrefs,
} as const;
export type StateKey = keyof typeof STATE_KEYS;
/** Deck settings, deleted phrases and the review log travel as app_state "deck"; the cards as rows. */
export const DECK_ROW = "deck";

export interface Local {
  profile: Profile | null;
  history: History;
  /** null: the deck on this device is from a newer app version; cards are then left alone */
  deck: Deck | null;
  state: Partial<Record<StateKey, unknown>>;
}

export const rowKey = (r: Pick<Row, "table" | "id">) => `${r.table}/${r.id}`;
const CARD_ID = /^[A-Za-z0-9_:.-]{1,80}$/;
const DAY_ID = /^\d{4}-\d{2}-\d{2}$/;

function parse(kv: KeyValue, key: string): unknown {
  try { const s = kv.getItem(key); return s ? JSON.parse(s) : null; } catch { return null; }
}

export function readLocal(kv: KeyValue, today: string): Local {
  const state: Local["state"] = {};
  for (const [k, lsKey] of Object.entries(STATE_KEYS) as [StateKey, string][]) {
    const v = parse(kv, lsKey);
    if (v !== null) state[k] = v;
  }
  return {
    profile: migrateProfile(parse(kv, KEYS.profile)),
    history: migrateHistory(parse(kv, KEYS.history)),
    deck: migrateDeck(parse(kv, KEYS.phrases), today),
    state,
  };
}

/** Writes back the parts that changed (by reference). */
export function writeLocal(kv: KeyValue, next: Local, prev: Local) {
  const put = (k: string, v: unknown) => { try { kv.setItem(k, JSON.stringify(v)); } catch (e) { console.warn("english-daily: sync could not save", k, e); } };
  if (next.profile && next.profile !== prev.profile) put(KEYS.profile, next.profile);
  if (next.history !== prev.history) put(KEYS.history, next.history);
  if (next.deck && next.deck !== prev.deck) put(KEYS.phrases, next.deck);
  for (const [k, lsKey] of Object.entries(STATE_KEYS) as [StateKey, string][]) {
    if (next.state[k] !== prev.state[k] && next.state[k] !== undefined) put(lsKey, next.state[k]);
  }
}

export function toRows(local: Local): Row[] {
  const rows: Row[] = [];
  if (local.profile) rows.push({ table: "profiles", id: "me", data: local.profile as unknown as Record<string, unknown>, updatedAt: "" });
  for (const [day, rec] of Object.entries(local.history)) {
    if (DAY_ID.test(day)) rows.push({ table: "days", id: day, data: rec as unknown as Record<string, unknown>, updatedAt: rec.updatedAt ?? "" });
  }
  if (local.deck) {
    for (const c of local.deck.cards) {
      if (CARD_ID.test(c.id)) rows.push({ table: "cards", id: c.id, data: c as unknown as Record<string, unknown>, updatedAt: c.updatedAt });
    }
    const { removed, log, prefs } = local.deck;
    rows.push({ table: "app_state", id: DECK_ROW, data: { removed, log, prefs }, updatedAt: "" });
  }
  for (const [k, v] of Object.entries(local.state)) {
    if (v !== undefined) rows.push({ table: "app_state", id: k, data: { v }, updatedAt: "" });
  }
  return rows;
}

/** Puts rows (from the server, or merged) back into a Local. Rows of unknown shape are skipped. */
export function applyRows(local: Local, rows: Row[], today: string): Local {
  if (!rows.length) return local;
  let { profile, history, deck } = local;
  const state = { ...local.state };
  let cards: Map<string, Card> | null = null;
  let meta: Record<string, unknown> | null = null;
  for (const r of rows) {
    if (r.table === "profiles") {
      const p = migrateProfile(r.data);
      if (p) profile = p;
    } else if (r.table === "days") {
      const rec = migrateHistory({ [r.id]: r.data })[r.id];
      if (rec) history = { ...history, [r.id]: rec };
    } else if (r.table === "cards") {
      if (!deck) continue;
      cards ??= new Map(deck.cards.map((c) => [c.id, c]));
      if (r.deleted) cards.delete(r.id);
      else if (typeof r.data.front === "string") cards.set(r.id, r.data as unknown as Card);
    } else if (r.id === DECK_ROW) {
      meta = r.data;
    } else if (r.id in STATE_KEYS) {
      state[r.id as StateKey] = r.data.v;
    }
  }
  if (deck && (cards || meta)) {
    const d = migrateDeck({ ...deck, ...(meta ?? {}), cards: cards ? [...cards.values()] : deck.cards }, today);
    if (d) deck = d;
  }
  return { profile, history, deck, state };
}

export const emptyLocal = (): Local => ({ profile: null, history: {}, deck: emptyDeck(), state: {} });

/** Last line of defence: no row may carry the Claude key or anything that looks like an API key. */
export function assertNoSecrets(rows: Row[], kv: KeyValue) {
  const key = kv.getItem(KEYS.claudeKey);
  for (const r of rows) {
    const s = JSON.stringify(r.data);
    if ((key && s.includes(key)) || /sk-ant-[A-Za-z0-9_-]{8,}/.test(s)) throw new Error("sync: refusing to send a secret");
  }
}
