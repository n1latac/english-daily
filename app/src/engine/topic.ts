import type { Content, DateKey, Profile, Topic } from "../types";
import { addDays, daysBetween, toKey } from "./date";
import { rng } from "./rng";
import { stageFor } from "./stage";

const memo = new WeakMap<Content, Map<string, string[]>>();

function candidates(content: Content, level: string): Topic[] {
  const fit = content.topics.filter((t) => (t.levels as string[]).includes(level));
  return fit.length ? fit : content.topics;
}

/**
 * Topic ids for weeks 0…upto. Each week picks the topic with the best
 * interest × time-since-last-used × jitter score among topics of the
 * learner's current level, never repeating last week's topic.
 */
function sequence(profile: Profile, content: Content, upto: number): string[] {
  const key = [profile.id, profile.startDate, profile.level, profile.targetLevel, profile.interests.join(), profile.minutesPerDay, profile.schedule.join(), profile.weekendStyle, profile.stageStart ?? ""].join("|");
  let m = memo.get(content);
  if (!m) memo.set(content, (m = new Map()));
  let seq = m.get(key);
  if (!seq) m.set(key, (seq = []));
  const lastUsed = new Map<string, number>();
  seq.forEach((id, w) => lastUsed.set(id, w));
  for (let w = seq.length; w <= upto; w++) {
    const level = stageFor(profile, addDays(profile.startDate, w * 7), content).level;
    const pool = candidates(content, level);
    const prev = seq[w - 1];
    const r = rng(`${profile.id}:topic:${w}`);
    let best: Topic | null = null, bestScore = -1;
    for (const t of pool) {
      const jitter = 0.75 + r() * 0.5;
      if (t.id === prev && pool.length > 1) continue;
      const interest = t.tags.some((tag) => profile.interests.includes(tag)) ? 2.5 : 1;
      const used = lastUsed.get(t.id);
      const age = used === undefined ? w + 8 : w - used;
      const score = interest * Math.min(age, 20) * jitter;
      if (score > bestScore) { bestScore = score; best = t; }
    }
    const id = best ? best.id : "";
    seq.push(id);
    lastUsed.set(id, w);
  }
  return seq;
}

export function weekIndex(profile: Profile, date: Date | DateKey): number {
  return Math.floor(Math.max(0, daysBetween(profile.startDate, toKey(date))) / 7);
}

/** Topic of the week for a date; weeks count from profile.startDate. */
export function topicFor(profile: Profile, date: Date | DateKey, content: Content): Topic | null {
  if (!content.topics.length) return null;
  const w = weekIndex(profile, date);
  const id = sequence(profile, content, w)[w];
  return content.topics.find((t) => t.id === id) ?? null;
}

