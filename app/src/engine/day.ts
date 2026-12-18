import type { Activity, ActivityKind, Content, DateKey, DayItem, DayKind, DayPlan, History, Level, Profile } from "../types";
import { addDays, daysBetween, dowOf, toKey } from "./date";
import { rng } from "./rng";
import { budgetFor, kindOfWeekday } from "./schedule";
import { stageFor } from "./stage";
import { topicFor } from "./topic";
import { profileOn } from "./settings";
import { missedBefore } from "./streak";
import { adaptationFor, scaleBudget } from "./adapt";

const STEP = 5;

/** How much a day kind favours each activity kind (default 1). */
const KIND_BOOST: Record<DayKind, Partial<Record<ActivityKind, number>>> = {
  study: { write: 0.5, review: 0.3, test: 0.3 },
  light: { vocab: 2, listen: 1.5, watch: 1.5, review: 1.2, speak: 0.8, grammar: 0.5, write: 0.3, read: 0.7 },
  review: { review: 4, write: 2.5, grammar: 1.5, vocab: 1.5, test: 1.5, listen: 0.5, shadow: 0.4, speak: 0.6, read: 0.5, watch: 0.8 },
  rest: {},
};

/** Order of items inside a day: warm-up → input → practice → output. */
const FLOW: ActivityKind[] = ["vocab", "review", "listen", "shadow", "read", "watch", "grammar", "speak", "write", "test"];

export function dayKind(profile: Profile, date: Date | DateKey): DayKind {
  const k = toKey(date);
  if (daysBetween(profile.startDate, k) < 0) return "rest";
  return kindOfWeekday(profile, dowOf(k));
}

export function eligible(profile: Profile, content: Content, level: Level): Activity[] {
  return content.activities.filter(
    (a) =>
      !a.inApp &&
      a.levels.includes(level) &&
      (!a.needsTool || profile.tools.includes(a.needsTool)) &&
      ((a.goals as string[]).includes("*") || a.goals.some((g) => profile.goals.includes(g as never))),
  );
}

/**
 * Picks activities for a minute budget: score = weight × goal match × day-kind
 * boost × adaptation (`mult`, P3-2: a kind that gets less is also shorter) × seeded jitter; one activity per kind; defaults first, then the
 * leftover is spread in 5-minute steps up to each activity's max.
 */
export function fillBudget(acts: Activity[], budget: number, kind: DayKind, seed: string, mult?: Partial<Record<ActivityKind, number>>): DayItem[] {
  if (budget <= 0 || !acts.length) return [];
  const r = rng(seed);
  const scored = acts
    .map((a) => {
      const goalMatch = (a.goals as string[]).includes("*") ? 1 : 1.5;
      const boost = KIND_BOOST[kind][a.kind] ?? 1;
      return { a, score: a.weight * goalMatch * boost * (mult?.[a.kind] ?? 1) * (0.75 + r() * 0.5) };
    })
    .sort((x, y) => y.score - x.score);

  const picked: { a: Activity; minutes: number }[] = [];
  const kinds = new Set<ActivityKind>();
  let left = budget;
  for (const { a } of scored) {
    if (left < STEP) break;
    if (kinds.has(a.kind)) continue;
    let m = 0;
    const f = mult?.[a.kind] ?? 1;
    const want = f < 1 ? Math.max(a.minutes.min, Math.round((a.minutes.default * f) / STEP) * STEP) : a.minutes.default;
    if (left >= want) m = want;
    else if (left >= a.minutes.min) m = Math.max(a.minutes.min, Math.floor(left / STEP) * STEP);
    if (!m) continue;
    picked.push({ a, minutes: m });
    kinds.add(a.kind);
    left -= m;
  }
  if (!picked.length) {
    // Budget below every activity's minimum: give the best one the whole budget.
    picked.push({ a: scored[0].a, minutes: budget });
    left = 0;
  }
  // Stretch toward max, round-robin in score order.
  // Adapted kinds that get less only grow in a second round; kinds that get more grow first.
  const m = (p: { a: Activity }) => mult?.[p.a.kind] ?? 1;
  const order = mult ? [...picked].sort((x, y) => m(y) - m(x)) : picked;
  for (const keep of mult ? [(p: { a: Activity }) => m(p) >= 0.9, () => true] : [() => true]) {
    let grew = true;
    while (left >= STEP && grew) {
      grew = false;
      for (const p of order) {
        if (left < STEP) break;
        if (keep(p) && p.minutes + STEP <= p.a.minutes.max) { p.minutes += STEP; left -= STEP; grew = true; }
      }
    }
  }
  return picked
    .sort((x, y) => FLOW.indexOf(x.a.kind) - FLOW.indexOf(y.a.kind))
    .map(({ a, minutes }) => ({ activityId: a.id, minutes }));
}

// ---------- first phrases (UX audit, proposal 2) ----------

/** The in-app task that opens the first days: five cards of the level's starter set. */
export const STARTER_ID = "vocab-starter";
/** How many calendar days from the start the task stays (rest days in it just have no plan). */
export const STARTER_DAYS = 3;
/** A deck with fewer cards than this when the profile is made counts as «almost empty». */
export const STARTER_DECK_MAX = 10;

/**
 * Marks a new profile for the first-phrases window when its deck is (almost) empty. Decided once,
 * at creation, and stored: the plan of a day never depends on how the deck changes later, so
 * days stay deterministic and the task does not vanish after it was done.
 */
export function withStarter(p: Profile, deckCards: number): Profile {
  if (p.starterUntil || deckCards >= STARTER_DECK_MAX) return p;
  return { ...p, starterUntil: addDays(p.startDate, STARTER_DAYS - 1) };
}

/** The starter task of day `k`, if `k` is in the window (and the content has the activity). */
function starterOn(current: Profile, profile: Profile, k: DateKey, content: Content): Activity | undefined {
  if (!current.starterUntil || k > current.starterUntil || k < profile.startDate) return undefined;
  return content.activities.find((a) => a.id === STARTER_ID);
}

/** After this many missed study days in a row the next day is a soft return. */
export const SOFT_AFTER = 2;

/** Minutes of a soft-return day: about half the usual budget, never under 10. */
export const softBudget = (budget: number) => Math.max(10, Math.round(budget / 2 / STEP) * STEP);

/**
 * The plan of one day. Same profile + date + content (+ history) → same plan.
 * Days before a settings change use the settings of that time (profile.past).
 * With `history`, a study day after 2+ missed study days is a soft return (P2-5):
 * about half the minutes, picked like a light day, and `soft: true` so the screen
 * can welcome the learner back.
 * In the first-phrases window (profile.starterUntil) a study day starts with the in-app starter task;
 * the rest of the budget is filled as usual, without other tasks of its kind (no «review your
 * phrases» on an empty deck).
 */
export function buildDay(current: Profile, date: Date | DateKey, content: Content, history?: History): DayPlan {
  const k = toKey(date);
  const override = current.overrides?.[k];
  if (override) return { ...override, date: k };
  // days before a settings change keep the settings they had (P1-5)
  const profile = profileOn(current, k);
  const topic = topicFor(profile, k, content);
  const kind = dayKind(profile, k);
  if (kind === "rest") return { date: k, kind, topicId: topic?.id ?? "", items: [] };
  const level = stageFor(profile, k, content).level;
  const starter = starterOn(current, profile, k, content);
  const all = eligible(profile, content, level);
  const acts = starter ? all.filter((a) => a.kind !== starter.kind) : all;
  const ad = adaptationFor(current, k, content, history);
  const first = (items: DayItem[]) => (starter ? [{ activityId: starter.id, minutes: starter.minutes.default }, ...items] : items);
  const less = (budget: number) => (starter ? Math.max(0, budget - starter.minutes.default) : budget);
  const tagged = (items: DayItem[]) => {
    if (!Object.keys(ad.tags).length) return items;
    return items.map((it) => {
      const tag = ad.tags[acts.find((a) => a.id === it.activityId)?.kind as ActivityKind];
      return tag ? { ...it, adapt: tag } : it;
    });
  };
  if (history && missedBefore(current, k, history, SOFT_AFTER) >= SOFT_AFTER) {
    const items = first(tagged(fillBudget(acts, less(softBudget(budgetFor(profile, kind))), "light", `${profile.id}:${k}:soft`, ad.mult)));
    return { date: k, kind, topicId: topic?.id ?? "", items, soft: true };
  }
  const items = first(tagged(fillBudget(acts, less(scaleBudget(budgetFor(profile, kind), ad.scale)), kind, `${profile.id}:${k}`, ad.mult)));
  return { date: k, kind, topicId: topic?.id ?? "", items };
}

export const planMinutes = (plan: DayPlan) => plan.items.reduce((s, i) => s + i.minutes, 0);
