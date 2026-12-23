// One conversation as the device keeps it, and every step of it. Pure: no React, no network.
// Kept in localStorage only (KEYS.talk): not in the export, the QR transfer, the share link or the cloud.
import {
  LANGS, LEVELS, MAX_ANSWER, MAX_REPLY, MAX_TURNS, SCENES, type Lang, type Level, type Line, type Reply, type Review, type Scene,
} from "../../../supabase/functions/talk/core.ts";
import type { TalkStats } from "../types";
import { browserKeyValue, KEYS, type KeyValue } from "../storage";
import { wordCount } from "../writing/text";

export { MAX_ANSWER, MAX_TURNS, SCENES };
export type { Level, Line, Reply, Review, Scene };

/** Who answers: our server (its key and limits) or Anthropic directly with the learner's own key. */
export type Via = "server" | "key";
export interface Setup { level: Level; lang: Lang; scene: Scene; topic?: string; topicTitle?: string }

export interface Talk extends Setup {
  v: 1;
  via: Via;
  /** The conversation's id on the server; the server keeps only its counters. */
  id?: string;
  /** The task of the day it was opened from. */
  task?: string;
  day: string;
  lines: Line[];
  hints: string[];
  /** No more answers: the partner has said goodbye, or the learner has finished. */
  over: boolean;
  review?: Review;
  /** Title of the task this conversation marked as done. */
  marked?: string;
}

export const newTalk = (s: Setup, via: Via, day: string, task?: string): Talk => ({ v: 1, ...s, via, day, ...(task ? { task } : {}), lines: [], hints: [], over: false });
export const answers = (t: Talk) => t.lines.filter((l) => l.who === "me").length;
/** What the screen waits for. */
export type Phase = "opening" | "answer" | "reply" | "review" | "done";
export function phase(t: Talk): Phase {
  if (t.review) return "done";
  if (t.over) return "review";
  if (!t.lines.length) return "opening";
  return t.lines.at(-1)!.who === "ai" ? "answer" : "reply";
}

export function say(t: Talk, text: string): Talk {
  const s = text.trim().slice(0, MAX_ANSWER);
  return phase(t) === "answer" && s ? { ...t, lines: [...t.lines, { who: "me", text: s }], hints: [] } : t;
}
export function hear(t: Talk, r: Reply & { id?: string; over?: boolean }): Talk {
  const p = phase(t);
  if (p !== "opening" && p !== "reply") return t;
  return { ...t, ...(r.id ? { id: r.id } : {}), lines: [...t.lines, { who: "ai", text: r.text }], hints: r.hints, over: !!r.over || answers(t) >= MAX_TURNS };
}
/** Takes the unanswered line back into the input, to say it another way. */
export function unsay(t: Talk): [Talk, string] {
  return phase(t) === "reply" ? [{ ...t, lines: t.lines.slice(0, -1) }, t.lines.at(-1)!.text] : [t, ""];
}
export const finish = (t: Talk): Talk => ({ ...t, over: true, hints: [] });

/** A conversation counts as the speaking task from this many answers on. */
export const ENOUGH = 3;

/** Numbers for the mistake statistics of the plan (writing/stats.ts). No text. */
export function statsOf(t: Talk): TalkStats | null {
  if (!t.review) return null;
  const { grammar, spelling, style } = t.review.counts;
  return { texts: 1, words: t.lines.reduce((n, l) => n + (l.who === "me" ? wordCount(l.text) : 0), 0), counts: { grammar, spelling, style, punctuation: 0 } };
}

// ---------- storage ----------

export interface TalkPrefs {
  /** Read the partner's lines aloud by itself. Off until the learner turns it on. */
  aloud: boolean;
  /** The learner has read that speech recognition may send audio to the browser's maker. */
  mic: boolean;
}

let kv: KeyValue | null = null;
const store = () => (kv ??= browserKeyValue());
/** For tests. */
export function useTalkStore(next: KeyValue | null) { kv = next; }
const read = (key: string): Record<string, unknown> | null => {
  try { const v: unknown = JSON.parse(store().getItem(key) ?? "null"); return v && typeof v === "object" ? (v as Record<string, unknown>) : null; } catch { return null; }
};
const write = (key: string, v: unknown) => { try { store().setItem(key, JSON.stringify(v)); } catch { /* blocked or full: lives until reload */ } };

export function loadTalkPrefs(): TalkPrefs {
  const p = read(KEYS.talkPrefs);
  return { aloud: p?.aloud === true, mic: p?.mic === true };
}
export function saveTalkPrefs(patch: Partial<TalkPrefs>): TalkPrefs {
  const next = { ...loadTalkPrefs(), ...patch };
  write(KEYS.talkPrefs, next);
  return next;
}

const text = (x: unknown, max: number) => (typeof x === "string" ? x.slice(0, max) : "");
/** The stored conversation, or null when there is none or it can't be trusted. */
export function loadTalk(): Talk | null {
  const o = read(KEYS.talk);
  if (!o || o.v !== 1 || !LEVELS.includes(o.level as Level) || !LANGS.includes(o.lang as Lang) || !SCENES.includes(o.scene as Scene) || !Array.isArray(o.lines)) return null;
  const lines: Line[] = [];
  for (const [i, l] of (o.lines as Partial<Line>[]).entries()) {
    const who = i % 2 ? "me" : "ai";
    if (l?.who !== who || typeof l.text !== "string" || !l.text) return null;
    lines.push({ who, text: l.text.slice(0, MAX_REPLY) });
  }
  const r = o.review as Review | undefined;
  const okReview = r && typeof r === "object" && typeof r.good === "string" && Array.isArray(r.fixes) && Array.isArray(r.phrases) && r.counts;
  if (o.review && !okReview) return null;
  return {
    v: 1, level: o.level as Level, lang: o.lang as Lang, scene: o.scene as Scene, via: o.via === "key" ? "key" : "server", day: text(o.day, 10),
    lines, hints: Array.isArray(o.hints) ? o.hints.filter((h): h is string => typeof h === "string").slice(0, 2) : [], over: o.over === true,
    ...(text(o.topic, 80) ? { topic: text(o.topic, 80) } : {}), ...(text(o.topicTitle, 120) ? { topicTitle: text(o.topicTitle, 120) } : {}),
    ...(text(o.id, 60) ? { id: text(o.id, 60) } : {}), ...(text(o.task, 80) ? { task: text(o.task, 80) } : {}),
    ...(okReview ? { review: r } : {}), ...(text(o.marked, 200) ? { marked: text(o.marked, 200) } : {}),
  };
}
export function saveTalk(t: Talk | null) {
  if (t) write(KEYS.talk, t);
  else try { store().removeItem(KEYS.talk); } catch { /* blocked */ }
}
