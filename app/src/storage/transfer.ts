// Backup, restore, merge and device-to-device transfer. Pure functions except the
// (async) compression helpers, which only need the standard CompressionStream API.
import type { DateKey, DayRecord, GoalId, History, Level, Profile, SkillId, WritingRecord, UiLang, WeekendStyle } from "../types";
import { LEVELS } from "../types";
import { defaultProfile, newId, PROFILE_VERSION } from "../profile";
import { migrateHistory, migrateProfile } from "./index";
import { emptyDeck, mergeDecks, migrateDeck, type Deck } from "../srs";

export const FORMAT = "english-daily";
/** Version of the backup file. Bump it and add a step to `fileMigrations` when the shape changes. */
export const FORMAT_VERSION = 2;

export interface Backup {
  format: typeof FORMAT;
  version: number;
  exportedAt: string; // ISO time
  profile: Profile;
  history: History;
  /** Phrase cards (since version 2). */
  phrases?: Deck;
}

export interface Imported {
  profile: Profile;
  history: History;
  /** Absent in older files: the app then makes cards from the days' phrases again. */
  phrases?: Deck;
  /** "backup": our own file; "legacy": the old personal tracker. */
  source: "backup" | "legacy";
}

/** "read" is for the UI: the browser could not read the chosen file. */
export type ImportError = "empty" | "read" | "notJson" | "unknownFormat" | "newerVersion" | "badProfile";
export type ImportResult = { ok: true; data: Imported } | { ok: false; error: ImportError };

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const isKey = (x: unknown): x is DateKey => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);
const SKILL_IDS: SkillId[] = ["grammar", "vocab", "reading", "listening"];

// ---------- export ----------

export function exportData(profile: Profile, history: History, now: Date = new Date(), phrases?: Deck): Backup {
  return { format: FORMAT, version: FORMAT_VERSION, exportedAt: now.toISOString(), profile, history, ...(phrases ? { phrases } : {}) };
}

/** File name like english-daily-2026-12-16.json. */
export function backupFileName(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `english-daily-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}.json`;
}

export function backupText(profile: Profile, history: History, now?: Date, phrases?: Deck): string {
  return JSON.stringify(exportData(profile, history, now, phrases), null, 2);
}

// ---------- import ----------

/**
 * fileMigrations[n] turns a version-n backup into version n+1.
 * Version 0 = `{ profile, history }` without format/version (early app builds and hand-made files).
 */
const fileMigrations: Record<number, (raw: Record<string, unknown>) => Record<string, unknown>> = {
  0: (raw) => ({ ...raw, format: FORMAT, version: 1 }),
  // 2 added `phrases` (P2-3); a v1 file simply has none
  1: (raw) => ({ ...raw, version: 2 }),
};

/** Reads a backup file, an old-tracker file or a share-link payload. Never throws. */
export function parseImport(text: string): ImportResult {
  if (!text || !text.trim()) return { ok: false, error: "empty" };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "notJson" };
  }
  return parseImportValue(raw);
}

export function parseImportValue(raw: unknown): ImportResult {
  if (!isObj(raw)) return { ok: false, error: "unknownFormat" };

  if (isLegacyTracker(raw)) {
    const data = importLegacyTracker(raw);
    return data ? { ok: true, data } : { ok: false, error: "unknownFormat" };
  }

  const tagged = raw.format === FORMAT;
  if (!tagged && !("profile" in raw && "history" in raw)) return { ok: false, error: "unknownFormat" };
  let v = tagged ? (typeof raw.version === "number" ? raw.version : NaN) : 0;
  if (!Number.isInteger(v) || v < 0) return { ok: false, error: "unknownFormat" };
  if (v > FORMAT_VERSION) return { ok: false, error: "newerVersion" };
  let file = raw;
  while (v < FORMAT_VERSION) {
    file = fileMigrations[v](file);
    v = file.version as number;
  }

  if (isObj(file.profile) && typeof file.profile.version === "number" && file.profile.version > PROFILE_VERSION)
    return { ok: false, error: "newerVersion" };
  const profile = sanitizeProfile(file.profile);
  if (!profile) return { ok: false, error: "badProfile" };
  const history = migrateHistory(file.history);
  if (file.phrases === undefined) return { ok: true, data: { profile, history, source: "backup" } };
  const phrases = migrateDeck(file.phrases, profile.startDate);
  if (!phrases) return { ok: false, error: "newerVersion" };
  return { ok: true, data: { profile, history, phrases, source: "backup" } };
}

const GOALS: GoalId[] = ["speaking", "work-it", "work-general", "travel", "exam", "relocation", "study", "fun"];
const LANGS: UiLang[] = ["ru", "uk", "en"];
const WEEKEND: WeekendStyle[] = ["same", "light", "review", "off"];
const strings = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : null);

/**
 * Brings a profile from a file to a shape the engine can trust: runs migrations, then
 * replaces every missing or broken field with the default. null if it is not a profile at all.
 */
export function sanitizeProfile(raw: unknown): Profile | null {
  if (!isObj(raw)) return null;
  const m = migrateProfile(raw);
  if (!m) return null;
  const d = defaultProfile();
  const p = m as unknown as Record<string, unknown>;
  const level = LEVELS.includes(p.level as Level) ? (p.level as Level) : null;
  if (!level) return null; // a profile without a level is not one of ours
  const out: Profile = {
    version: PROFILE_VERSION,
    id: typeof p.id === "string" && p.id ? p.id : newId(),
    uiLang: LANGS.includes(p.uiLang as UiLang) ? (p.uiLang as UiLang) : d.uiLang,
    level,
    targetLevel: LEVELS.includes(p.targetLevel as Level) ? (p.targetLevel as Level) : d.targetLevel,
    goals: (strings(p.goals)?.filter((g): g is GoalId => GOALS.includes(g as GoalId)) ?? d.goals),
    interests: strings(p.interests) ?? d.interests,
    minutesPerDay: typeof p.minutesPerDay === "number" && p.minutesPerDay > 0 && p.minutesPerDay <= 600 ? p.minutesPerDay : d.minutesPerDay,
    schedule: Array.isArray(p.schedule)
      ? [...new Set(p.schedule.filter((n): n is number => Number.isInteger(n) && n >= 0 && n <= 6))].sort()
      : d.schedule,
    weekendStyle: WEEKEND.includes(p.weekendStyle as WeekendStyle) ? (p.weekendStyle as WeekendStyle) : d.weekendStyle,
    startDate: isKey(p.startDate) ? p.startDate : d.startDate,
    tools: strings(p.tools) ?? d.tools,
  };
  if (typeof p.name === "string" && p.name) out.name = p.name;
  if (isObj(p.overrides)) out.overrides = p.overrides as Profile["overrides"];
  // adaptive plan (P3-2)
  if (typeof p.adapt === "boolean") out.adapt = p.adapt;
  if (isKey(p.adaptSince)) out.adaptSince = p.adaptSince;
  if (isKey(p.starterUntil)) out.starterUntil = p.starterUntil;
  if (isObj(p.skills) && isKey(p.skills.at)) {
    const sk = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is SkillId => SKILL_IDS.includes(x as SkillId)) : []);
    out.skills = { at: p.skills.at, weak: sk(p.skills.weak), strong: sk(p.skills.strong), ...(p.skills.backlog === true ? { backlog: true } : {}) };
  }
  if (isObj(p.recheck) && isKey(p.recheck.last)) {
    out.recheck = { last: p.recheck.last, ...(isKey(p.recheck.snooze) ? { snooze: p.recheck.snooze } : {}), ...(Number.isInteger(p.recheck.ups) && (p.recheck.ups as number) > 0 ? { ups: p.recheck.ups as number } : {}), ...(Array.isArray(p.recheck.seen) && p.recheck.seen.length ? { seen: p.recheck.seen.filter((x): x is string => typeof x === "string").slice(-200) } : {}) };
  }
  if (out.goals.length === 0) out.goals = d.goals;
  if (out.schedule.length === 0) out.schedule = d.schedule;
  return out;
}

// ---------- merge ----------

export type ImportMode = "replace" | "merge";

/** Lines of both texts, each once, local order first. */
function mergeLines(a = "", b = ""): string {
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

/** Two writings of one day: the checked one wins, then the longer one; texts are never glued together. */
function pickWriting(a?: WritingRecord, b?: WritingRecord): WritingRecord | undefined {
  if (!a || !b) return a ?? b;
  const score = (w: WritingRecord) => (w.checkedAt ?? "") + "|" + String(w.text.length).padStart(6, "0");
  return score(b) > score(a) ? b : a;
}

function mergeNote(a?: string, b?: string): string | undefined {
  const x = a?.trim(), y = b?.trim();
  if (!x) return y ? b : a;
  if (!y || x === y || x.includes(y)) return a;
  if (y.includes(x)) return b;
  return `${a}\n\n${b}`;
}

/** Same day on both sides: the newer record wins when both carry `updatedAt`, otherwise marks and texts are combined. */
export function mergeDay(a: DayRecord, b: DayRecord): DayRecord {
  if (a.updatedAt && b.updatedAt && a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
  const done: Record<string, boolean> = {};
  for (const [id, on] of [...Object.entries(a.done), ...Object.entries(b.done)]) if (on) done[id] = true;
  const out: DayRecord = { done, minutes: Math.max(a.minutes || 0, b.minutes || 0) };
  const phrases = mergeLines(a.phrases, b.phrases);
  if (phrases) out.phrases = phrases;
  const note = mergeNote(a.note, b.note);
  if (note) out.note = note;
  const writing = pickWriting(a.writing, b.writing);
  if (writing) out.writing = writing;
  const talk = (a.talk?.words ?? 0) >= (b.talk?.words ?? 0) ? a.talk : b.talk;
  if (talk) out.talk = talk;
  const at = [a.updatedAt, b.updatedAt].filter(Boolean).sort().pop();
  if (at) out.updatedAt = at;
  return out;
}

export function mergeHistory(local: History, incoming: History): History {
  const out: History = { ...local };
  for (const [k, rec] of Object.entries(incoming)) out[k] = out[k] ? mergeDay(out[k], rec) : rec;
  return out;
}

/** What the app should store after an import. "merge" keeps this device's profile and combines the days. */
export function applyImport(local: { profile: Profile; history: History; phrases?: Deck }, data: Imported, mode: ImportMode) {
  const mine = local.phrases ?? emptyDeck();
  return mode === "replace"
    // a file without cards keeps this device's study settings; cards come back from the phrases on load
    ? { profile: data.profile, history: data.history, phrases: data.phrases ?? { ...emptyDeck(), prefs: mine.prefs } }
    : { profile: local.profile, history: mergeHistory(local.history, data.history), phrases: data.phrases ? mergeDecks(mine, data.phrases) : mine };
}

/** For the preview: how many days have anything in them, and the first and last of them. */
export function summarize(history: History): { days: number; from?: DateKey; to?: DateKey } {
  const keys = Object.keys(history)
    .filter((k) => {
      const r = history[k];
      return Object.values(r.done).some(Boolean) || r.minutes > 0 || !!r.phrases?.trim() || !!r.note?.trim() || !!r.writing?.text.trim();
    })
    .sort();
  return { days: keys.length, from: keys[0], to: keys[keys.length - 1] };
}

// ---------- old personal tracker (site/) ----------

/**
 * Task ids of the old tracker → activity ids of content/activities.json.
 * The old tasks were fixed: weekdays anki/listen/shadow/speak/it, Saturday anki/grammar/series,
 * Sunday anki/writing/review.
 */
export const LEGACY_ACTIVITY: Record<string, string> = {
  anki: "vocab-anki",                // «Фразы в Anki»
  listen: "listen-learner-podcast",  // «Слушание»: 6 Minute English, Easy English
  shadow: "shadow-slow",             // «Shadowing»
  speak: "speak-ai",                 // «Разговор с ИИ»
  it: "read-docs",                   // «Английский для своей работы»: статья, документация
  grammar: "grammar-mistakes",       // «Грамматика по своим ошибкам»
  series: "watch-series",            // «Серия с английскими субтитрами»
  writing: "write-essay",            // «Текст на 150–200 слов»
  review: "review-week",             // «Повторение недели»
};

/** `site/data.json` has `{ plan: { startDate }, days }`; the page's localStorage (`english-daily-mine`) has `{ start, days }`. */
export function isLegacyTracker(raw: unknown): boolean {
  if (!isObj(raw) || !isObj(raw.days) || "profile" in raw || raw.format === FORMAT) return false;
  return isKey(raw.start) || (isObj(raw.plan) && isKey(raw.plan.startDate)) || Object.keys(raw.days).some(isKey);
}

export function importLegacyTracker(json: unknown): Imported | null {
  if (!isLegacyTracker(json)) return null;
  const old = json as Record<string, unknown>;
  const history: History = {};
  for (const [k, v] of Object.entries(old.days as Record<string, unknown>)) {
    if (!isKey(k) || !isObj(v)) continue;
    const done: Record<string, boolean> = {};
    if (isObj(v.done)) for (const [id, on] of Object.entries(v.done)) if (on === true) done[LEGACY_ACTIVITY[id] ?? id] = true;
    const rec: DayRecord = { done, minutes: typeof v.minutes === "number" && v.minutes >= 0 ? v.minutes : 0 };
    if (typeof v.phrases === "string" && v.phrases.trim()) rec.phrases = v.phrases;
    if (typeof v.note === "string" && v.note.trim()) rec.note = v.note;
    history[k] = rec;
  }
  const plan = isObj(old.plan) ? old.plan : {};
  const start = isKey(plan.startDate) ? plan.startDate : isKey(old.start) ? old.start : Object.keys(history).sort()[0];
  const profile: Profile = {
    ...defaultProfile(),
    level: "A2",
    targetLevel: "B2",
    minutesPerDay: 60,
    goals: ["speaking", "work-it"],
    ...(start ? { startDate: start } : {}),
  };
  return { profile, history, source: "legacy" };
}

// ---------- share link (QR) ----------

export const SHARE_PARAM = "import=";

function toB64url(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/** Smallest faithful copy for a link: no pretty-printing, no unticked marks. */
function compact(profile: Profile, history: History, phrases?: Deck): Backup {
  const h: History = {};
  for (const [k, r] of Object.entries(history)) {
    const done: Record<string, boolean> = {};
    for (const [id, on] of Object.entries(r.done)) if (on) done[id] = true;
    h[k] = { ...r, done };
  }
  return exportData(profile, h, undefined, phrases && { ...phrases, log: {} });
}

/** Any JSON value → deflate + base64url, safe for a `#fragment`. Shared with the progress snapshot (share/snapshot.ts). */
export async function packJson(value: unknown): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(value));
  return toB64url(await pipe(json, new CompressionStream("deflate")));
}

/** Reverse of packJson: the JSON text. Throws on a broken payload. */
export async function unpackText(payload: string): Promise<string> {
  const bytes = await pipe(fromB64url(payload.trim()), new DecompressionStream("deflate"));
  return new TextDecoder().decode(bytes);
}

/** Payload for `#import=…`: deflate + base64url. */
export async function encodeShare(profile: Profile, history: History, phrases?: Deck): Promise<string> {
  return packJson(compact(profile, history, phrases));
}

export async function decodeShare(payload: string): Promise<ImportResult> {
  try {
    return parseImport(await unpackText(payload));
  } catch {
    return { ok: false, error: "unknownFormat" };
  }
}

export function shareUrl(base: string, payload: string): string {
  return `${base.split("#")[0]}#${SHARE_PARAM}${payload}`;
}

/** The payload from a location hash like `#import=…`, or null. */
export function sharePayload(hash: string): string | null {
  const h = hash.replace(/^#/, "");
  return h.startsWith(SHARE_PARAM) && h.length > SHARE_PARAM.length ? h.slice(SHARE_PARAM.length) : null;
}
