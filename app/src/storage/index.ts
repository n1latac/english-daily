import type { History, Profile } from "../types";
import { defaultProfile, newId, PROFILE_VERSION } from "../profile";
import { keyOf } from "../engine/date";
import { cleanTalkStats, cleanWriting } from "../writing/record";
import { emptyDeck, migrateDeck, type Deck } from "../srs";
import { AUTH_KEY, SYNC_KEY } from "../sync/config";

/** Persistence boundary. Async so a server-backed version (P2-2) can drop in. */
export interface Storage {
  loadProfile(): Promise<Profile | null>;
  saveProfile(p: Profile): Promise<void>;
  loadHistory(): Promise<History>;
  saveHistory(h: History): Promise<void>;
  /** Phrase cards (P2-3). */
  loadPhrases(): Promise<Deck>;
  savePhrases(d: Deck): Promise<void>;
  clear(): Promise<void>;
}

/** The subset of the Web Storage API we need; lets tests pass a Map-backed fake. */
export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const KEYS = {
  profile: "english-daily:profile", history: "english-daily:history",
  /** Phrase cards (P2-3). */
  phrases: "english-daily:phrases",
  /** Date each achievement was first seen (P2-5): the only motivation state that is stored. */
  awards: "english-daily:awards",
  /** Monday of the week the weekly report was last shown in. */
  weekSeen: "english-daily:week-seen",
  /** New achievements whose celebration sheet was put off to a later open (one sheet per open). This device only. */
  awardsPending: "english-daily:awards-pending",
  /** Day the «you do less than planned» note was closed (P3-2). */
  adaptHint: "english-daily:adapt-hint",
  /** Writing check settings (P3-3): provider, model, LanguageTool consent. No secrets here. */
  writingPrefs: "english-daily:writing-prefs",
  /** The learner's own Claude API key: this device only, never exported, shared or put in a QR. */
  claudeKey: "english-daily:claude-key",
  /** The last conversation with the AI partner and its settings (P3-1): this device only, like the key. */
  talk: "english-daily:talk",
  talkPrefs: "english-daily:talk-prefs",
} as const;

type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;

/**
 * migrations[n] turns a version-n profile into version n+1.
 * Version 0 = anything saved without a version field: fill in what is missing.
 */
export const migrations: Record<number, Migration> = {
  0: (raw) => ({ ...defaultProfile(), ...raw, id: typeof raw.id === "string" ? raw.id : newId(), version: 1 }),
};

export function migrateProfile(raw: unknown): Profile | null {
  if (!raw || typeof raw !== "object") return null;
  let p = raw as Record<string, unknown>;
  let v = typeof p.version === "number" ? p.version : 0;
  if (v > PROFILE_VERSION) return null; // saved by a newer app: don't guess
  while (v < PROFILE_VERSION) {
    const step = migrations[v];
    if (!step) return null;
    p = step(p);
    v = p.version as number;
  }
  return p as unknown as Profile;
}

export function migrateHistory(raw: unknown): History {
  if (!raw || typeof raw !== "object") return {};
  const out: History = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || !v || typeof v !== "object") continue;
    const r = v as Record<string, unknown>;
    out[k] = {
      done: r.done && typeof r.done === "object" ? (r.done as Record<string, boolean>) : {},
      minutes: typeof r.minutes === "number" ? r.minutes : 0,
      ...(typeof r.note === "string" ? { note: r.note } : {}),
      ...(typeof r.phrases === "string" ? { phrases: r.phrases } : {}),
      ...(cleanWriting(r.writing) ? { writing: cleanWriting(r.writing) } : {}),
      ...(cleanTalkStats(r.talk) ? { talk: cleanTalkStats(r.talk) } : {}),
      ...(typeof r.updatedAt === "string" ? { updatedAt: r.updatedAt } : {}),
    };
  }
  return out;
}

function read(kv: KeyValue, key: string): unknown {
  try {
    const s = kv.getItem(key);
    return s ? JSON.parse(s) : null;
  } catch {
    return null;
  }
}

/** window.localStorage, or an in-memory stand-in when the browser blocks it (data: URLs, some private modes). */
export function browserKeyValue(): KeyValue {
  try {
    const ls = globalThis.localStorage;
    const probe = "english-daily:probe";
    ls.setItem(probe, "1");
    ls.removeItem(probe);
    return ls;
  } catch {
    return new MemoryKeyValue();
  }
}

/** Sync (P2-2) listens here to send changes; null when signed out. Writes of the sync itself go around it. */
let localWrite: (() => void) | null = null;
export function onLocalWrite(fn: (() => void) | null) { localWrite = fn; }
/** For code that writes localStorage on its own (writing prefs): tell sync something changed. */
export function touched() { localWrite?.(); }

function write(kv: KeyValue, key: string, value: unknown) {
  try {
    kv.setItem(key, JSON.stringify(value));
    localWrite?.();
  } catch (e) {
    console.warn("english-daily: could not save", key, e); // quota or blocked storage: keep working in memory
  }
}

/** Small values outside the profile (awards dates, week seen), same safe read/write as the rest. */
export function readKey<T>(key: string): T | null {
  return read(defaultKv(), key) as T | null;
}
export function writeKey(key: string, value: unknown) {
  write(defaultKv(), key, value);
}
let kvShared: KeyValue | null = null;
const defaultKv = () => (kvShared ??= browserKeyValue());

export class LocalStorage implements Storage {
  private kv: KeyValue;
  constructor(kv?: KeyValue) {
    this.kv = kv ?? browserKeyValue();
  }

  async loadProfile() {
    const raw = read(this.kv, KEYS.profile);
    const p = migrateProfile(raw);
    // Persist the upgraded shape so migrations run once.
    if (p && (raw as { version?: number }).version !== p.version) await this.saveProfile(p);
    return p;
  }
  async saveProfile(p: Profile) {
    write(this.kv, KEYS.profile, p);
  }
  async loadHistory() {
    return migrateHistory(read(this.kv, KEYS.history));
  }
  async saveHistory(h: History) {
    write(this.kv, KEYS.history, h);
  }
  async loadPhrases() {
    const raw = read(this.kv, KEYS.phrases);
    // a deck from a newer app version is left alone: start empty in memory, don't overwrite it
    const d = migrateDeck(raw, keyOf(new Date()));
    if (!d) { this.readOnlyPhrases = true; return emptyDeck(); }
    if (raw && (raw as { version?: number }).version !== d.version) await this.savePhrases(d);
    return d;
  }
  async savePhrases(d: Deck) {
    if (!this.readOnlyPhrases) write(this.kv, KEYS.phrases, d);
  }
  private readOnlyPhrases = false;
  async clear() {
    this.kv.removeItem(KEYS.profile);
    this.kv.removeItem(KEYS.history);
    this.kv.removeItem(KEYS.phrases);
    this.kv.removeItem(KEYS.awards);
    this.kv.removeItem(KEYS.weekSeen);
    this.kv.removeItem(KEYS.awardsPending);
    this.kv.removeItem(KEYS.writingPrefs);
    this.kv.removeItem(KEYS.claudeKey);
    this.kv.removeItem(KEYS.talk);
    this.kv.removeItem(KEYS.talkPrefs);
    this.kv.removeItem(SYNC_KEY);
    this.kv.removeItem(AUTH_KEY);
  }
}

export class MemoryKeyValue implements KeyValue {
  map = new Map<string, string>();
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, v); }
  removeItem(k: string) { this.map.delete(k); }
}
