// Deck operations: cards from the day's phrases, today's queue, answers, edits, merge. All pure.
import type { DateKey, History } from "../types";
import { addDays, daysBetween } from "../engine/date";
import { schedule, START_EASE } from "./sm2";
import { DECK_VERSION, DEFAULT_PREFS, emptyDeck, type Card, type Deck, type DeckPrefs, type Grade } from "./types";

/** Comparison key of a phrase: case, spacing and end punctuation don't make a new card. */
export function norm(s: string): string {
  return s.toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, " ").trim().replace(/[\s.!?…,;:]+$/u, "");
}

/** FNV-1a: a short stable id from the phrase. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/** «phrase — translation»: the separators a learner is likely to type. */
const SEP = /\s+[—–-]\s+|\s*=\s*|\t+|\s+\|\s+/;

export interface PhraseLine { front: string; back: string; key: string }

/** One card per non-empty line; «I'm late — я опаздываю» splits into phrase and translation. */
export function parseLines(text: string): PhraseLine[] {
  const out: PhraseLine[] = [];
  const seen = new Set<string>();
  for (const raw of (text ?? "").split("\n")) {
    const line = raw.trim().replace(/^[-•*·]\s+/, "");
    if (!line) continue;
    const m = SEP.exec(line);
    const front = (m && m.index > 0 ? line.slice(0, m.index) : line).trim();
    const back = m && m.index > 0 ? line.slice(m.index + m[0].length).trim() : "";
    const key = norm(front);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ front, back, key });
  }
  return out;
}

function uniqueId(cards: Card[], key: string): string {
  const base = `c${hash(key)}`;
  let id = base;
  for (let i = 2; cards.some((c) => c.id === id); i++) id = `${base}-${i}`;
  return id;
}

export function newCard(cards: Card[], front: string, back: string, day: DateKey, now: string, extra: Partial<Card> = {}): Card {
  return {
    id: uniqueId(cards, norm(front)), front: front.trim(), back: back.trim(), tags: [],
    createdAt: now, updatedAt: now, state: "new", due: day, interval: 0, ease: START_EASE, reps: 0, lapses: 0, ...extra,
  };
}

/** Made from a day's text and never touched: the text still owns it. */
const untouched = (c: Card) => c.state === "new" && c.reps === 0 && !c.edited;

/**
 * Brings the cards of day `k` in line with that day's «New phrases» text.
 * New lines become cards (unless the phrase is already in the deck or was deleted);
 * untouched cards whose line is gone (a typo, a half-typed line) are dropped;
 * reviewed or edited cards are never removed by text changes.
 */
export function reconcileDay(deck: Deck, k: DateKey, text: string | undefined, now: string): Deck {
  const lines = parseLines(text ?? "");
  const byKey = new Map(lines.map((l) => [l.key, l]));
  let changed = false;
  const cards: Card[] = [];
  for (const c of deck.cards) {
    if (c.source === k && untouched(c)) {
      const l = byKey.get(norm(c.front));
      if (!l) { changed = true; continue; }
      if (l.back !== c.back || l.front !== c.front) { cards.push({ ...c, front: l.front, back: l.back, updatedAt: now }); changed = true; continue; }
    }
    cards.push(c);
  }
  const have = new Set(cards.map((c) => norm(c.front)));
  const removed = new Set(deck.removed);
  for (const l of lines) {
    if (have.has(l.key) || removed.has(l.key)) continue;
    cards.push(newCard(cards, l.front, l.back, k, now, { source: k }));
    have.add(l.key);
    changed = true;
  }
  return changed ? { ...deck, cards } : deck;
}

/** Every day's phrases → cards. Runs on load, so phrases written before this feature become cards too. */
export function syncHistory(deck: Deck, history: History, now: string): Deck {
  let d = deck;
  for (const k of Object.keys(history).sort()) d = reconcileDay(d, k, history[k].phrases, now);
  return d;
}

// ---------- today's queue ----------

const byDue = (a: Card, b: Card) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0);

/** Cards already on a schedule that are due on or before `today`: learning first, then the most overdue. */
export function dueCards(deck: Deck, today: DateKey): Card[] {
  const due = deck.cards.filter((c) => c.state !== "new" && c.due <= today);
  return [...due.filter((c) => c.state === "learning").sort(byDue), ...due.filter((c) => c.state === "review").sort(byDue)];
}

/** How many new cards today may still bring in (the daily limit minus new cards already seen today). */
export function newLeft(deck: Deck, today: DateKey): number {
  return Math.max(0, deck.prefs.newPerDay - (deck.log[today]?.fresh ?? 0));
}

export function newCards(deck: Deck, today: DateKey): Card[] {
  return deck.cards.filter((c) => c.state === "new" && c.due <= today).sort(byDue).slice(0, newLeft(deck, today));
}

/** Today's session: due cards, then new ones up to the daily limit. */
export function buildQueue(deck: Deck, today: DateKey): Card[] {
  return [...dueCards(deck, today), ...newCards(deck, today)];
}

export interface QueueInfo { due: number; fresh: number; total: number; reviewedToday: number }
export function queueInfo(deck: Deck, today: DateKey): QueueInfo {
  const due = dueCards(deck, today).length, fresh = newCards(deck, today).length;
  return { due, fresh, total: due + fresh, reviewedToday: deck.log[today]?.reviews ?? 0 };
}

/** The next day after `today` with cards waiting, and how many (for the «all done» screen). */
export function nextDue(deck: Deck, today: DateKey): { day: DateKey; count: number } | null {
  const tomorrow = addDays(today, 1);
  const fresh = deck.cards.filter((c) => c.state === "new").length;
  let day: DateKey | null = null;
  for (const c of deck.cards) if (c.state !== "new" && c.due > today && (!day || c.due < day)) day = c.due;
  if (fresh && deck.prefs.newPerDay > 0 && (!day || tomorrow < day)) day = tomorrow;
  if (!day) return null;
  const count = deck.cards.filter((c) => c.state !== "new" && c.due === day).length + (day === tomorrow ? Math.min(fresh, deck.prefs.newPerDay) : 0);
  return { day, count };
}

/** Days kept in the answer log: enough for the new-card limit and a month of stats. */
const LOG_DAYS = 60;

/** Answer card `id` on `today`. Returns the same deck if the card is gone. */
export function answer(deck: Deck, id: string, grade: Grade, today: DateKey, now: string): Deck {
  const i = deck.cards.findIndex((c) => c.id === id);
  if (i < 0) return deck;
  const c = deck.cards[i];
  const next = { ...schedule(c, grade, today), updatedAt: now };
  const cards = deck.cards.slice();
  cards[i] = next;
  const prev = deck.log[today] ?? { reviews: 0, fresh: 0 };
  const log: Deck["log"] = { [today]: { reviews: prev.reviews + 1, fresh: prev.fresh + (c.state === "new" ? 1 : 0) } };
  for (const [k, v] of Object.entries(deck.log)) if (k !== today && daysBetween(k, today) < LOG_DAYS) log[k] = v;
  return { ...deck, cards, log };
}

// ---------- edits from the Phrases screen ----------

export function addCard(deck: Deck, front: string, back: string, today: DateKey, now: string, tags: string[] = []): Deck {
  const key = norm(front);
  if (!key) return deck;
  const removed = deck.removed.filter((r) => r !== key);
  const existing = deck.cards.find((c) => norm(c.front) === key);
  if (existing) {
    // the phrase is already there: fill in a missing translation instead of a duplicate
    return back.trim() && !existing.back
      ? { ...deck, removed, cards: deck.cards.map((c) => (c === existing ? { ...c, back: back.trim(), edited: true, updatedAt: now } : c)) }
      : { ...deck, removed };
  }
  return { ...deck, removed, cards: [...deck.cards, newCard(deck.cards, front, back, today, now, { tags: cleanTags(tags), edited: true })] };
}

/**
 * Adds a batch of cards (a starter set). A phrase that is already in the deck is skipped, and the
 * cards go in the given order, so the first ones are the first to be learnt.
 * A phrase the learner once deleted comes back: asking for the set again is a clear wish.
 */
export function addCards(deck: Deck, entries: { front: string; back: string; tags?: string[] }[], today: DateKey, now: string): Deck {
  const have = new Set(deck.cards.map((c) => norm(c.front)));
  const cards = deck.cards.slice();
  const added = new Set<string>();
  for (const e of entries) {
    const k = norm(e.front);
    if (!k || have.has(k)) continue;
    have.add(k);
    added.add(k);
    cards.push(newCard(cards, e.front, e.back, today, now, { tags: cleanTags(e.tags ?? []) }));
  }
  if (!added.size) return deck;
  return { ...deck, cards, removed: deck.removed.filter((r) => !added.has(r)) };
}

export function cleanTags(tags: string[]): string[] {
  return [...new Set(tags.map((t) => t.trim().replace(/\s+/g, "_")).filter(Boolean))];
}

export function editCard(deck: Deck, id: string, patch: Partial<Pick<Card, "front" | "back" | "tags">>, now: string): Deck {
  if (patch.front !== undefined && !norm(patch.front)) return deck;
  return {
    ...deck,
    cards: deck.cards.map((c) => c.id !== id ? c : {
      ...c,
      ...(patch.front !== undefined ? { front: patch.front.trim() } : {}),
      ...(patch.back !== undefined ? { back: patch.back.trim() } : {}),
      ...(patch.tags !== undefined ? { tags: cleanTags(patch.tags) } : {}),
      edited: true, updatedAt: now,
    }),
  };
}

export function removeCard(deck: Deck, id: string): Deck {
  const c = deck.cards.find((x) => x.id === id);
  if (!c) return deck;
  const key = norm(c.front);
  return { ...deck, cards: deck.cards.filter((x) => x !== c), removed: deck.removed.includes(key) ? deck.removed : [...deck.removed, key] };
}

/** Puts a card back after an undo. */
export function restoreCard(deck: Deck, card: Card): Deck {
  const key = norm(card.front);
  return { ...deck, cards: [...deck.cards.filter((c) => c.id !== card.id), card], removed: deck.removed.filter((r) => r !== key) };
}

export function setPrefs(deck: Deck, patch: Partial<DeckPrefs>): Deck {
  return { ...deck, prefs: sanitizePrefs({ ...deck.prefs, ...patch }) };
}

// ---------- storage shape ----------

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const isKey = (x: unknown): x is DateKey => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);

export function sanitizePrefs(raw: unknown): DeckPrefs {
  const p = isObj(raw) ? raw : {};
  const n = Number(p.newPerDay);
  return {
    newPerDay: Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : DEFAULT_PREFS.newPerDay,
    voice: p.voice === "en-GB" ? "en-GB" : "en-US",
    slow: p.slow === true,
    mode: p.mode === "say" ? "say" : "read",
    autoSpeak: p.autoSpeak === true,
  };
}

function sanitizeCard(raw: unknown, today: DateKey): Card | null {
  if (!isObj(raw) || typeof raw.front !== "string" || !norm(raw.front)) return null;
  const state = raw.state === "review" || raw.state === "learning" ? raw.state : "new";
  const num = (x: unknown, d: number) => (typeof x === "number" && Number.isFinite(x) ? x : d);
  const now = typeof raw.createdAt === "string" ? raw.createdAt : new Date(0).toISOString();
  return {
    id: typeof raw.id === "string" && raw.id ? raw.id : `c${hash(norm(raw.front))}`,
    front: raw.front.trim(),
    back: typeof raw.back === "string" ? raw.back : "",
    tags: Array.isArray(raw.tags) ? cleanTags(raw.tags.filter((t): t is string => typeof t === "string")) : [],
    ...(isKey(raw.source) ? { source: raw.source } : {}),
    createdAt: now,
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : now,
    ...(raw.edited === true ? { edited: true } : {}),
    state,
    due: isKey(raw.due) ? raw.due : today,
    interval: Math.max(0, num(raw.interval, 0)),
    ease: Math.max(1.3, num(raw.ease, START_EASE)),
    reps: Math.max(0, num(raw.reps, 0)),
    lapses: Math.max(0, num(raw.lapses, 0)),
    ...(isKey(raw.last) ? { last: raw.last } : {}),
  };
}

/**
 * deckMigrations[n] turns a version-n deck into version n+1.
 * Version 0 = a bare array of cards or an object without a version (hand-made files).
 */
export const deckMigrations: Record<number, (raw: Record<string, unknown>) => Record<string, unknown>> = {
  0: (raw) => ({ ...raw, version: 1 }),
};

/** Stored or imported deck → a deck the app can trust. null = saved by a newer app (don't guess). */
export function migrateDeck(raw: unknown, today: DateKey): Deck | null {
  if (raw == null) return emptyDeck();
  let d: Record<string, unknown> = Array.isArray(raw) ? { cards: raw } : isObj(raw) ? raw : {};
  let v = typeof d.version === "number" ? d.version : 0;
  if (v > DECK_VERSION) return null;
  while (v < DECK_VERSION) {
    d = deckMigrations[v](d);
    v = d.version as number;
  }
  const cards: Card[] = [];
  const ids = new Set<string>();
  for (const c of Array.isArray(d.cards) ? d.cards : []) {
    const s = sanitizeCard(c, today);
    if (!s || ids.has(s.id)) continue;
    ids.add(s.id);
    cards.push(s);
  }
  const log: Deck["log"] = {};
  if (isObj(d.log)) for (const [k, x] of Object.entries(d.log)) {
    if (isKey(k) && isObj(x)) log[k] = { reviews: Number(x.reviews) || 0, fresh: Number(x.fresh) || 0 };
  }
  return {
    version: DECK_VERSION, cards,
    removed: Array.isArray(d.removed) ? d.removed.filter((r): r is string => typeof r === "string") : [],
    log, prefs: sanitizePrefs(d.prefs),
  };
}

/** Merge for «combine with this device»: per card the newer copy wins, deletions on either side stay deleted. */
export function mergeDecks(local: Deck, incoming: Deck): Deck {
  const removed = [...new Set([...local.removed, ...incoming.removed])];
  const gone = new Set(removed);
  const byKey = new Map<string, Card>();
  for (const c of [...local.cards, ...incoming.cards]) {
    const k = norm(c.front);
    const prev = byKey.get(k);
    if (!prev || c.updatedAt > prev.updatedAt || (c.updatedAt === prev.updatedAt && c.reps > prev.reps)) byKey.set(k, c);
  }
  // a card deleted on one side survives only if the other side has worked on it since
  const cards = [...byKey.entries()].filter(([k, c]) => !gone.has(k) || !untouched(c)).map(([, c]) => c);
  const ids = new Set<string>();
  const unique = cards.map((c) => {
    if (!ids.has(c.id)) { ids.add(c.id); return c; }
    const id = uniqueId([...ids].map((x) => ({ id: x }) as Card), norm(c.front));
    ids.add(id);
    return { ...c, id };
  });
  const log: Deck["log"] = { ...local.log };
  for (const [k, v] of Object.entries(incoming.log)) {
    const a = log[k];
    log[k] = a ? { reviews: Math.max(a.reviews, v.reviews), fresh: Math.max(a.fresh, v.fresh) } : v;
  }
  return { version: DECK_VERSION, cards: unique, removed, log, prefs: local.prefs };
}
