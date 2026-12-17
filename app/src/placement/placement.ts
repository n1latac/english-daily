// Adaptive placement test (P1-3). Pure functions: no React, no DOM, no Math.random.
//
// Model: one ability `theta` per learner. A question of level L has difficulty
// b(L) = index(L) − 2.5 (A1 −2.5 … C1 1.5), and
//   P(correct) = c + (1 − c) · logistic(a · (theta − b)),  c = 1 / options (guessing).
// The level bands on the theta scale are A1 < −1.5 ≤ A2 < −0.5 ≤ B1 < 0.5 ≤ B2 < 1.5 ≤ C1,
// so a learner in the middle of a band answers questions of that level right ~75 % of the time
// and of the next level ~45 %. The posterior over a grid of theta gives the level, the
// confidence (posterior mass of that band) and the next question (one from the current band).
import { LEVELS, type Level } from "../types";
import {
  SKILLS,
  type PlacementAnswer,
  type PlacementBank,
  type PlacementOptions,
  type PlacementQuestion,
  type PlacementResult,
  type PlacementState,
  type Skill,
  type SkillResult,
} from "./types";

export const DEFAULT_OPTIONS: PlacementOptions = {
  minQuestions: 25,
  maxQuestions: 35,
  stopConfidence: 0.85,
};

const START_LEVEL: Level = "B1";
const SLOPE = 1.5;
const PRIOR_SD = 1.25;
const SKILL_PRIOR_SD = 0.8;
/** Gap between a skill's ability and the overall one that makes it a weak/strong spot. */
const SPOT_GAP = 0.6;
const SPOT_MIN_ASKED = 3;
const CUTS = [-1.5, -0.5, 0.5, 1.5];
/** A level above is awarded only when at least this much of the posterior lies above its lower edge. A learner who
 *  answers every question of level L and none above it settles right on the edge to L+1 (about 50/50); this tie goes down. */
const PROMOTE = 0.62;
const GRID: number[] = Array.from({ length: 161 }, (_, i) => -4 + i * 0.05);

// ---------- public API ----------

export function startPlacement(
  bank: PlacementBank,
  seed: string | number,
  options: Partial<PlacementOptions> = {},
): PlacementState {
  return { bank, seed: String(seed), options: { ...DEFAULT_OPTIONS, ...options }, answers: [] };
}

/** Rebuilds a state from saved answers (e.g. after a page reload). */
export function resumePlacement(
  bank: PlacementBank,
  seed: string | number,
  answers: { id: string; choice: number | null }[],
  options: Partial<PlacementOptions> = {},
): PlacementState {
  return answers.reduce(
    (state, a) => answer(state, a.id, a.choice),
    startPlacement(bank, seed, options),
  );
}

/** The question to show now, or null when the test is over. Same state → same question. */
export function nextQuestion(state: PlacementState): PlacementQuestion | null {
  if (isDone(state)) return null;
  const asked = new Set(state.answers.map((a) => a.id));
  const left = state.bank.questions.filter((q) => !asked.has(q.id));
  if (left.length === 0) return null;

  const theta = state.answers.length === 0 ? null : posterior(state).mean;
  const target = theta === null ? LEVELS.indexOf(state.options.startLevel ?? START_LEVEL) : bandOf(theta);

  // Nearest level that still has questions; on a tie, the side the ability leans to.
  const levelsLeft = new Set(left.map((q) => LEVELS.indexOf(q.level)));
  const lean = theta === null ? 0 : theta - (target - 2);
  const order = [...levelsLeft].sort(
    (x, y) => Math.abs(x - target) - Math.abs(y - target) || (lean >= 0 ? y - x : x - y),
  );
  const pool = left.filter((q) => LEVELS.indexOf(q.level) === order[0]);

  // Balance skills: take the skill asked least so far, then a seeded pick inside it.
  const askedBySkill = countBySkill(state);
  const minAsked = Math.min(...pool.map((q) => askedBySkill[q.skill]));
  let candidates = pool
    .filter((q) => askedBySkill[q.skill] === minAsked)
    .sort((x, y) => (x.id < y.id ? -1 : 1));
  // Recency: prefer questions never asked before, then the ones asked longest ago.
  const seen = state.options.seen;
  if (seen?.length) {
    const rank = (q: PlacementQuestion) => seen.indexOf(q.id);
    const fresh = candidates.filter((q) => rank(q) < 0);
    if (fresh.length) candidates = fresh;
    else {
      const oldest = Math.min(...candidates.map(rank));
      candidates = candidates.filter((q) => rank(q) === oldest);
    }
  }
  const rnd = rng(`${state.seed}:${state.answers.length}`);
  return candidates[Math.floor(rnd * candidates.length)];
}

/** Records an answer and returns a new state. `choice: null` = "I don't know". */
export function answer(state: PlacementState, id: string, choice: number | null): PlacementState {
  const q = state.bank.questions.find((x) => x.id === id);
  if (!q) throw new Error(`placement: unknown question "${id}"`);
  if (state.answers.some((a) => a.id === id)) throw new Error(`placement: "${id}" already answered`);
  if (choice !== null && (!Number.isInteger(choice) || choice < 0 || choice >= q.options.length)) {
    throw new Error(`placement: choice ${choice} out of range for "${id}"`);
  }
  const record: PlacementAnswer = { id, choice, correct: choice === q.answer };
  return { ...state, answers: [...state.answers, record] };
}

/** Result so far; final once `done` is true. Safe to call at any point. */
export function result(state: PlacementState): PlacementResult {
  const post = posterior(state);
  const level = LEVELS[post.band];
  const byId = questionMap(state.bank);

  const bySkill = {} as Record<Skill, SkillResult>;
  for (const skill of SKILLS) {
    const items = state.answers.filter((a) => byId.get(a.id)!.skill === skill);
    const p = posteriorOf(items, byId, post.mean, SKILL_PRIOR_SD);
    bySkill[skill] = {
      asked: items.length,
      correct: items.filter((a) => a.correct).length,
      level: items.length ? LEVELS[bandOf(p.mean)] : null,
      theta: round2(p.mean),
    };
  }

  const gap = (s: Skill) => bySkill[s].theta - post.mean;
  const eligible = SKILLS.filter((s) => bySkill[s].asked >= SPOT_MIN_ASKED);
  const weakSpots = eligible.filter((s) => gap(s) <= -SPOT_GAP).sort((x, y) => gap(x) - gap(y));
  const strongSpots = eligible.filter((s) => gap(s) >= SPOT_GAP).sort((x, y) => gap(y) - gap(x));

  const tagMisses = new Map<string, number>();
  for (const a of state.answers) {
    const q = byId.get(a.id)!;
    if (a.correct || LEVELS.indexOf(q.level) > post.band) continue;
    for (const t of q.tags ?? []) tagMisses.set(t, (tagMisses.get(t) ?? 0) + 1);
  }
  const missedTags = [...tagMisses.entries()]
    .sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))
    .map(([t]) => t);

  return {
    level,
    confidence: round2(post.confidence),
    theta: round2(post.mean),
    asked: state.answers.length,
    correct: state.answers.filter((a) => a.correct).length,
    done: nextQuestion(state) === null,
    bySkill,
    weakSpots,
    strongSpots,
    missedTags,
  };
}

/** Scores a finished list of answers in one call (ROADMAP's `scorePlacement`). */
export function scorePlacement(
  bank: PlacementBank,
  answers: { id: string; choice: number | null }[],
): PlacementResult {
  return result(resumePlacement(bank, "score", answers));
}

/** For a progress bar: answers given and the most the test can take. */
export function progress(state: PlacementState): { asked: number; max: number } {
  return { asked: state.answers.length, max: state.options.maxQuestions };
}

// ---------- internals ----------

function isDone(state: PlacementState): boolean {
  const n = state.answers.length;
  const { minQuestions, maxQuestions, stopConfidence } = state.options;
  if (n >= maxQuestions) return true;
  return n >= minQuestions && posterior(state).confidence >= stopConfidence;
}

interface Posterior {
  mean: number;
  band: number;
  confidence: number;
}

function posterior(state: PlacementState): Posterior {
  return posteriorOf(state.answers, questionMap(state.bank), 0, PRIOR_SD);
}

function posteriorOf(
  answers: PlacementAnswer[],
  byId: Map<string, PlacementQuestion>,
  priorMean: number,
  priorSd: number,
): Posterior {
  // Log-space to stay stable after 35 answers.
  const logw = GRID.map((t) => -0.5 * ((t - priorMean) / priorSd) ** 2);
  for (const a of answers) {
    const q = byId.get(a.id)!;
    const b = LEVELS.indexOf(q.level) - 2.5;
    const c = 1 / q.options.length;
    for (let i = 0; i < GRID.length; i++) {
      const p = c + (1 - c) / (1 + Math.exp(-SLOPE * (GRID[i] - b)));
      logw[i] += Math.log(a.correct ? p : 1 - p);
    }
  }
  const max = Math.max(...logw);
  const w = logw.map((x) => Math.exp(x - max));
  const total = w.reduce((s, x) => s + x, 0);
  let mean = 0;
  const mass = [0, 0, 0, 0, 0];
  GRID.forEach((t, i) => {
    mean += (t * w[i]) / total;
    mass[bandOf(t)] += w[i] / total;
  });
  let band = 0;
  for (let k = mass.length - 1, above = 0; k > 0; k--) {
    above += mass[k];
    if (above >= PROMOTE) { band = k; break; }
  }
  return { mean, band, confidence: mass[band] };
}

function bandOf(theta: number): number {
  return CUTS.filter((c) => theta >= c).length;
}

function countBySkill(state: PlacementState): Record<Skill, number> {
  const byId = questionMap(state.bank);
  const out = { grammar: 0, vocab: 0, reading: 0, listening: 0 };
  for (const a of state.answers) out[byId.get(a.id)!.skill]++;
  return out;
}

const maps = new WeakMap<PlacementBank, Map<string, PlacementQuestion>>();
function questionMap(bank: PlacementBank): Map<string, PlacementQuestion> {
  let m = maps.get(bank);
  if (!m) {
    m = new Map(bank.questions.map((q) => [q.id, q]));
    maps.set(bank, m);
  }
  return m;
}

/** One number in [0, 1) from a string: FNV-1a hash → mulberry32 step. */
function rng(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let t = (h + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}
