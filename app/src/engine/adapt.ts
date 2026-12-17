// Adaptive plan (P3-2): how the plan leans towards the learner. Pure functions, no randomness.
// Four signals, each bounded to ±ADAPT_LIMIT of the base weight so the plan never runs away:
//   - weak skills from the level test (more of the matching activities),
//   - activity kinds the learner keeps skipping (rarer and shorter, never gone),
//   - real minutes against the plan (the day shrinks gently; the app asks about the settings),
//   - a long phrase queue (more review).
// Behaviour is read from the weeks before the Monday of the day, so a plan holds for the whole week
// and ticking today's tasks never reshuffles today. Same data → same plan.
import type { Activity, ActivityKind, AdaptTag, Content, DateKey, DayPlan, History, Profile, SkillId } from "../types";
import { addDays, mondayOf } from "./date";
import { buildDay, planMinutes } from "./day";
import { profileOn } from "./settings";
import { hasDone } from "./streak";
import { grammarRate, writingStats } from "../writing/stats";

/** Most the plan may move away from its base weight: ±30 %. */
export const ADAPT_LIMIT = 0.3;
const FLOOR = 1 - ADAPT_LIMIT;
const CEIL = 1 + ADAPT_LIMIT;
/** Weeks of history that count, ending the Sunday before the week of the day. */
const WINDOW_DAYS = 28;
/** A kind needs this many offered items in the window before its skipping counts. */
const MIN_OFFERED = 5;
/** Skipping starts to count above this share and is full at SKIP_FULL. */
const SKIP_FROM = 0.3;
const SKIP_FULL = 0.8;
/** A week below this share of the planned minutes is a "short" week. */
const SHORT_BELOW = 0.8;
/** Phrase queue (due cards) that is a backlog, and the level it must fall to before it is over. */
export const BACKLOG_ON = 20;
export const BACKLOG_OFF = 8;

/** Writing check (P3-3): grammar mistakes in checked texts. Needs this many texts, words and mistakes before it counts. */
const WRITE_MIN_TEXTS = 2;
const WRITE_MIN_WORDS = 80;
const WRITE_MIN_ISSUES = 5;
/** Grammar mistakes per 100 words where the boost starts and where it is full. */
const WRITE_FROM = 3;
const WRITE_FULL = 9;
/** Most the writing signal adds on its own: half the limit, so a weak skill from a test still matters more. */
export const WRITE_BOOST = 0.15;

/** Kinds that train a skill: the first group fully, the second at half the boost. */
const SKILL_KINDS: Record<SkillId, [ActivityKind[], ActivityKind[]]> = {
  grammar: [["grammar"], []],
  vocab: [["vocab"], ["review"]],
  reading: [["read"], []],
  listening: [["listen"], ["shadow", "watch"]],
};
/** Boost of the weakest, second and third skill. */
const WEAK_BOOST = [ADAPT_LIMIT, 0.2, 0.1];

export type AdaptReason =
  | { type: "weak"; skill: SkillId; kinds: ActivityKind[] }
  | { type: "skipped"; kind: ActivityKind }
  | { type: "short"; ratio: number }
  | { type: "backlog" }
  | { type: "writing"; category: "grammar" };

export interface Adaptation {
  /** Multiplier of an activity kind's score and default minutes (1 = base), within 0.7…1.3. */
  mult: Partial<Record<ActivityKind, number>>;
  /** Share of the day's minutes kept: 1, or down to 0.7 when the learner keeps doing less. */
  scale: number;
  /** What was adjusted, for the "Why this plan" list. */
  reasons: AdaptReason[];
  /** Why a kind got more (for the small mark on the task). */
  tags: Partial<Record<ActivityKind, AdaptTag>>;
}

export const NEUTRAL: Adaptation = Object.freeze({ mult: {}, scale: 1, reasons: [], tags: {} }) as Adaptation;

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const r2 = (x: number) => Math.round(x * 100) / 100;

/** Phrase-queue flag with hysteresis: on at BACKLOG_ON due cards, off again at BACKLOG_OFF. */
export function backlogNow(due: number, was: boolean): boolean {
  return was ? due > BACKLOG_OFF : due >= BACKLOG_ON;
}

/** Minutes after the shrink: 5-minute steps, never under 10 (or the base if that was lower). */
export function scaleBudget(budget: number, scale: number): number {
  if (scale >= 1) return budget;
  return Math.min(budget, Math.max(10, Math.round((budget * scale) / 5) * 5));
}


// ---------- behaviour (history) ----------

interface Behaviour { writeGrammar: number; mult: Partial<Record<ActivityKind, number>>; skipped: ActivityKind[]; scale: number; ratio: number }

const memo = new WeakMap<History, WeakMap<Profile, { content: Content; byWeek: Map<string, Behaviour> }>>();

function behaviour(current: Profile, week: DateKey, content: Content, history: History): Behaviour {
  let perProfile = memo.get(history);
  if (!perProfile) memo.set(history, (perProfile = new WeakMap()));
  let entry = perProfile.get(current);
  if (!entry || entry.content !== content) perProfile.set(current, (entry = { content, byWeek: new Map() }));
  let b = entry.byWeek.get(week);
  if (!b) entry.byWeek.set(week, (b = measure(current, week, content, history)));
  return b;
}

function measure(current: Profile, week: DateKey, content: Content, history: History): Behaviour {
  const kindOf = new Map<string, ActivityKind>(content.activities.map((a: Activity) => [a.id, a.kind]));
  const offered = new Map<ActivityKind, number>();
  const done = new Map<ActivityKind, number>();
  const weeks = new Map<DateKey, { planned: number; actual: number; days: number }>();
  for (let i = WINDOW_DAYS; i >= 1; i--) {
    const d = addDays(week, -i);
    const rec = history[d];
    if (d < current.startDate || !hasDone(rec)) continue;
    const plan: DayPlan = buildDay(current, d, content, history);
    if (plan.kind === "rest" || !plan.items.length) continue;
    for (const it of plan.items) {
      const kind = kindOf.get(it.activityId);
      if (!kind) continue;
      offered.set(kind, (offered.get(kind) ?? 0) + 1);
      if (rec!.done[it.activityId]) done.set(kind, (done.get(kind) ?? 0) + 1);
    }
    const planned = planMinutes(plan);
    const actual = rec!.minutes || plan.items.reduce((s, it) => s + (rec!.done[it.activityId] ? it.minutes : 0), 0);
    const w = weeks.get(mondayOf(d)) ?? { planned: 0, actual: 0, days: 0 };
    w.planned += planned; w.actual += actual; w.days++;
    weeks.set(mondayOf(d), w);
  }

  const mult: Partial<Record<ActivityKind, number>> = {};
  const skipped: ActivityKind[] = [];
  for (const [kind, n] of [...offered.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (n < MIN_OFFERED) continue;
    const rate = 1 - (done.get(kind) ?? 0) / n;
    const m = 1 - ADAPT_LIMIT * clamp((rate - SKIP_FROM) / (SKIP_FULL - SKIP_FROM), 0, 1);
    if (m < 0.95) { mult[kind] = r2(m); skipped.push(kind); }
  }

  // minutes: at least two weeks with a few practised days, most of them under the plan
  const rated = [...weeks.values()].filter((w) => w.days >= 2 && w.planned > 0);
  const ratios = rated.map((w) => w.actual / w.planned);
  const short = ratios.filter((x) => x < SHORT_BELOW).length;
  const mean = ratios.length ? ratios.reduce((a, b) => a + b, 0) / ratios.length : 1;
  let scale = 1;
  if (ratios.length >= 2 && short * 2 > ratios.length && mean < SHORT_BELOW + 0.05) scale = r2(clamp(Math.round(mean * 20) / 20, FLOOR, 1));
  const ws = writingStats(history, week, WINDOW_DAYS);
  const writeGrammar = ws.texts >= WRITE_MIN_TEXTS && ws.words >= WRITE_MIN_WORDS && ws.counts.grammar >= WRITE_MIN_ISSUES
    ? r2(WRITE_BOOST * clamp((grammarRate(ws) - WRITE_FROM) / (WRITE_FULL - WRITE_FROM), 0, 1)) : 0;
  return { writeGrammar, mult, skipped, scale, ratio: r2(mean) };
}

// ---------- the adaptation of a day ----------

/**
 * How the plan leans on day `k`. Neutral when adaptation is off, before `adaptSince`,
 * or when there is nothing to lean on yet. Needs `history` only for the behaviour signals.
 */
export function adaptationFor(current: Profile, k: DateKey, content: Content, history?: History): Adaptation {
  if (current.adaptSince && k < current.adaptSince) return NEUTRAL;
  const profile = profileOn(current, k);
  if (profile.adapt === false) return NEUTRAL;
  const raw: Partial<Record<ActivityKind, number>> = {};
  const tags: Partial<Record<ActivityKind, AdaptTag>> = {};
  const best: Partial<Record<ActivityKind, number>> = {};
  const reasons: AdaptReason[] = [];
  const bump = (kind: ActivityKind, by: number, tag: AdaptTag) => {
    raw[kind] = (raw[kind] ?? 1) + by;
    if (by > (best[kind] ?? 0)) { best[kind] = by; tags[kind] = tag; }
  };

  const sk = profile.skills;
  sk?.weak.slice(0, WEAK_BOOST.length).forEach((skill, i) => {
    const [main, side] = SKILL_KINDS[skill];
    const more: ActivityKind[] = [];
    for (const kind of main) { bump(kind, WEAK_BOOST[i], { why: "weak", skill }); more.push(kind); }
    for (const kind of side) { bump(kind, WEAK_BOOST[i] / 2, { why: "weak", skill }); more.push(kind); }
    reasons.push({ type: "weak", skill, kinds: more });
  });
  if (sk?.backlog) {
    bump("review", ADAPT_LIMIT, { why: "backlog" });
    reasons.push({ type: "backlog" });
  }

  let scale = 1;
  if (history) {
    const b = behaviour(current, mondayOf(k), content, history);
    for (const kind of b.skipped) {
      raw[kind] = (raw[kind] ?? 1) * (b.mult[kind] ?? 1);
      reasons.push({ type: "skipped", kind });
    }
    if (b.writeGrammar > 0) {
      bump("grammar", b.writeGrammar, { why: "writing" });
      reasons.push({ type: "writing", category: "grammar" });
    }
    scale = b.scale;
    if (scale < 1) reasons.push({ type: "short", ratio: b.ratio });
  }

  const mult: Partial<Record<ActivityKind, number>> = {};
  for (const [kind, x] of Object.entries(raw) as [ActivityKind, number][]) {
    const m = r2(clamp(x, FLOOR, CEIL));
    if (m !== 1) mult[kind] = m;
  }
  // a mark only where the kind really got more
  for (const kind of Object.keys(tags) as ActivityKind[]) if ((mult[kind] ?? 1) <= 1.05) delete tags[kind];
  if (!Object.keys(mult).length && scale === 1) return { ...NEUTRAL, reasons };
  return { mult, scale, reasons, tags };
}
