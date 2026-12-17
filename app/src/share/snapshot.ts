// Progress snapshot (P2-4, light): what a learner chose to show, packed into the `#/p/…`
// fragment of a link. There is no server: the fragment never leaves the browser.
// Pure module: the app gives it plain numbers and a day-status function; it never sees notes.
import type { DateKey, Level, UiLang } from "../types";
import { LEVELS } from "../types";
import { addDays, daysBetween, mondayOf } from "../engine/date";
import { packJson, unpackText } from "../storage/transfer";

export const SNAPSHOT_VERSION = 1;
export const ROUTE = "#/p/";
/** Longer links break in some messengers and QR readers. */
export const MAX_URL = 2000;
/** Weeks the map is cut to, in turn, while the link is too long. */
export const MAP_STEPS = [52, 26, 12, 8, 4] as const;
export const MAX_PHRASES = 12;
export const MAX_PHRASE_LEN = 140;
export const MAX_NAME_LEN = 40;

/**
 * One char per day, oldest first, the map starts on a Monday:
 * f — whole plan, p — part, m — missed, r — rest or sick/vacation, n — today not marked yet, "-" — before the plan.
 */
export type DayChar = "f" | "p" | "m" | "r" | "n" | "-";
const CHARS = /^[fpmrn-]*$/;

export interface Snapshot {
  v: number;
  /** Day the snapshot was taken. */
  d: DateKey;
  /** Language of the person who shared it: a fallback for the viewer. */
  l: UiLang;
  /** Name or nickname. */
  n?: string;
  /** Streak now and the best one. */
  s?: { c: number; b: number };
  /** Minutes in total and days with practice. */
  h?: { m: number; a: number };
  /** Year map: first day (a Monday) and one char per day up to `d`. */
  map?: { f: DateKey; s: string };
  /** Level now, target level, plan start. */
  lv?: { a: Level; b: Level; s: DateKey };
  /** Phrases the learner picked. */
  ph?: string[];
}

/** What the learner ticked in the share sheet. Notes are not an option, on purpose. */
export interface ShareChoice {
  name: string | null;
  streak: boolean;
  hours: boolean;
  map: boolean;
  level: boolean;
  phrases: string[];
}

export const DEFAULT_CHOICE: ShareChoice = { name: null, streak: true, hours: true, map: false, level: false, phrases: [] };

/** Plain facts the snapshot may take from. Built by the app from its state (see shareSource). */
export interface ShareSource {
  today: DateKey;
  lang: UiLang;
  startDate: DateKey;
  level: Level;
  targetLevel: Level;
  streak: number;
  bestStreak: number;
  totalMinutes: number;
  activeDays: number;
  day(k: DateKey): DayChar;
}

const clip = (s: string, n: number) => s.replace(/\s+/g, " ").trim().slice(0, n);

/** First day of a map of `weeks` weeks ending today: a Monday, never earlier than the plan's week. */
export function mapStart(src: Pick<ShareSource, "today" | "startDate">, weeks: number): DateKey {
  const byWeeks = addDays(mondayOf(src.today), -(weeks - 1) * 7);
  const byStart = mondayOf(src.startDate < src.today ? src.startDate : src.today);
  return byStart > byWeeks ? byStart : byWeeks;
}

export function buildSnapshot(src: ShareSource, choice: ShareChoice, weeks: number = MAP_STEPS[0]): Snapshot {
  const snap: Snapshot = { v: SNAPSHOT_VERSION, d: src.today, l: src.lang };
  const name = choice.name ? clip(choice.name, MAX_NAME_LEN) : "";
  if (name) snap.n = name;
  if (choice.streak) snap.s = { c: src.streak, b: src.bestStreak };
  if (choice.hours) snap.h = { m: Math.round(src.totalMinutes), a: src.activeDays };
  if (choice.map) {
    const f = mapStart(src, weeks);
    let s = "";
    for (let i = 0, n = daysBetween(f, src.today); i <= n; i++) s += src.day(addDays(f, i));
    snap.map = { f, s };
  }
  if (choice.level) snap.lv = { a: src.level, b: src.targetLevel, s: src.startDate };
  const ph = [...new Set(choice.phrases.map((p) => clip(p, MAX_PHRASE_LEN)).filter(Boolean))].slice(0, MAX_PHRASES);
  if (ph.length) snap.ph = ph;
  return snap;
}

export const snapshotUrl = (base: string, payload: string) => `${base.split("#")[0]}${ROUTE}${payload}`;

export async function encodeSnapshot(s: Snapshot): Promise<string> {
  return packJson(s);
}

export interface Packed {
  url: string;
  snapshot: Snapshot;
  /** Weeks of the map when it had to be cut, else null. */
  mapWeeks: number | null;
  /** Phrases left out because the link was still too long. */
  droppedPhrases: number;
}

/**
 * Builds the link and keeps it under `max` characters: first the map is cut to fewer
 * weeks, then the last phrases go. What was cut is reported, so the UI can say so.
 */
export async function packSnapshot(src: ShareSource, choice: ShareChoice, base: string, max = MAX_URL): Promise<Packed> {
  const fullWeeks = Math.ceil((daysBetween(mapStart(src, MAP_STEPS[0]), src.today) + 1) / 7);
  const steps = choice.map ? MAP_STEPS.filter((w) => w < fullWeeks) : [];
  let weeks: number = MAP_STEPS[0];
  let snapshot = buildSnapshot(src, choice, weeks);
  let url = snapshotUrl(base, await encodeSnapshot(snapshot));
  let mapWeeks: number | null = null;
  for (const w of steps) {
    if (url.length <= max) break;
    weeks = w;
    mapWeeks = w;
    snapshot = buildSnapshot(src, choice, weeks);
    url = snapshotUrl(base, await encodeSnapshot(snapshot));
  }
  let phrases = snapshot.ph ?? [];
  const kept = phrases.length;
  while (url.length > max && phrases.length) {
    phrases = phrases.slice(0, -1);
    snapshot = buildSnapshot(src, { ...choice, phrases }, weeks);
    url = snapshotUrl(base, await encodeSnapshot(snapshot));
  }
  return { url, snapshot, mapWeeks, droppedPhrases: kept - phrases.length };
}

// ---------- reading a link ----------

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const isKey = (x: unknown): x is DateKey => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0;
const isLevel = (x: unknown): x is Level => LEVELS.includes(x as Level);
const LANGS: UiLang[] = ["ru", "uk", "en"];

/**
 * Copies only the known fields, each checked. A link is written by someone else:
 * nothing unexpected in it (a note added by hand, say) ever reaches the page.
 */
export function sanitizeSnapshot(raw: unknown): Snapshot | null {
  if (!isObj(raw) || typeof raw.v !== "number" || raw.v > SNAPSHOT_VERSION || !isKey(raw.d)) return null;
  const out: Snapshot = { v: SNAPSHOT_VERSION, d: raw.d, l: LANGS.includes(raw.l as UiLang) ? (raw.l as UiLang) : "en" };
  if (typeof raw.n === "string" && raw.n.trim()) out.n = clip(raw.n, MAX_NAME_LEN);
  if (isObj(raw.s) && isNum(raw.s.c)) out.s = { c: Math.floor(raw.s.c), b: Math.floor(Math.max(raw.s.c, isNum(raw.s.b) ? raw.s.b : 0)) };
  if (isObj(raw.h) && isNum(raw.h.m)) out.h = { m: Math.round(raw.h.m), a: isNum(raw.h.a) ? Math.floor(raw.h.a) : 0 };
  if (isObj(raw.map) && isKey(raw.map.f) && typeof raw.map.s === "string" && CHARS.test(raw.map.s) && raw.map.f <= raw.d) {
    const len = daysBetween(raw.map.f, raw.d) + 1;
    if (len <= 400) out.map = { f: raw.map.f, s: raw.map.s.slice(0, len) };
  }
  if (isObj(raw.lv) && isLevel(raw.lv.a) && isLevel(raw.lv.b)) out.lv = { a: raw.lv.a, b: raw.lv.b, s: isKey(raw.lv.s) ? raw.lv.s : raw.d };
  if (Array.isArray(raw.ph)) {
    const ph = raw.ph.filter((p): p is string => typeof p === "string").map((p) => clip(p, MAX_PHRASE_LEN)).filter(Boolean).slice(0, MAX_PHRASES);
    if (ph.length) out.ph = ph;
  }
  return out;
}

export async function decodeSnapshot(payload: string): Promise<Snapshot | null> {
  try {
    return sanitizeSnapshot(JSON.parse(await unpackText(payload)));
  } catch {
    return null;
  }
}

/** The payload of a `#/p/…` hash, or null. */
export function snapshotPayload(hash: string): string | null {
  const h = hash.startsWith("#") ? hash : `#${hash}`;
  return h.startsWith(ROUTE) && h.length > ROUTE.length ? h.slice(ROUTE.length) : null;
}

/** Days with practice on the map. */
export const mapActive = (s: string) => [...s].filter((c) => c === "f" || c === "p").length;
