import { describe, expect, it } from "vitest";
import bankJson from "../../../content/placement.json";
import { LEVELS, type Level } from "../types";
import {
  SKILLS,
  answer,
  nextQuestion,
  result,
  resumePlacement,
  scorePlacement,
  startPlacement,
  type PlacementBank,
  type PlacementOptions,
  type PlacementQuestion,
  type PlacementState,
} from "./index";

const bank = bankJson as unknown as PlacementBank;
const idx = (l: Level) => LEVELS.indexOf(l);

type Student = (q: PlacementQuestion) => number | null;
const right = (q: PlacementQuestion) => q.answer;
const wrong = (q: PlacementQuestion) => (q.answer + 1) % q.options.length;

/** Knows everything up to `level` in every skill, nothing above. */
const atLevel =
  (level: Level, bySkill: Partial<Record<string, Level>> = {}): Student =>
  (q) =>
    idx(q.level) <= idx(bySkill[q.skill] ?? level) ? right(q) : wrong(q);

/** Answers like the test's own model says a learner with this ability would (seeded). */
function noisy(theta: number, seed: number): Student {
  let s = seed >>> 0;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  return (q) => {
    const b = idx(q.level) - 2.5;
    const c = 1 / q.options.length;
    const p = c + (1 - c) / (1 + Math.exp(-1.5 * (theta - b)));
    return rand() < p ? right(q) : wrong(q);
  };
}

function run(student: Student, seed: string | number = 1, options: Partial<PlacementOptions> = {}) {
  let state: PlacementState = startPlacement(bank, seed, options);
  const asked: PlacementQuestion[] = [];
  for (let q = nextQuestion(state); q; q = nextQuestion(state)) {
    asked.push(q);
    state = answer(state, q.id, student(q));
  }
  return { state, asked, res: result(state) };
}

describe("placement bank", () => {
  it("has 150+ questions, 30 per level, every skill on every level", () => {
    expect(bank.questions.length).toBeGreaterThanOrEqual(150);
    for (const level of LEVELS) {
      const qs = bank.questions.filter((q) => q.level === level);
      expect(qs.length, level).toBeGreaterThanOrEqual(30);
      for (const skill of SKILLS) {
        expect(qs.filter((q) => q.skill === skill).length, `${level} ${skill}`).toBeGreaterThanOrEqual(6);
      }
    }
  });

  it("is consistent", () => {
    const ids = new Set<string>();
    for (const q of bank.questions) {
      expect(ids.has(q.id), q.id).toBe(false);
      ids.add(q.id);
      expect(q.id.startsWith(q.level.toLowerCase() + "-"), q.id).toBe(true);
      expect(q.answer, q.id).toBeLessThan(q.options.length);
      expect(new Set(q.options).size, q.id).toBe(q.options.length);
      for (const lang of ["ru", "uk", "en"] as const) expect(q.explanation[lang], q.id).toBeTruthy();
      if (q.format === "listening") expect(q.audio && q.skill === "listening", q.id).toBeTruthy();
      if (q.format === "reading") expect(q.passage && q.skill === "reading", q.id).toBeTruthy();
      if (q.format === "error") {
        expect(q.skill, q.id).toBe("grammar");
        // The parts must be the sentence, in order.
        expect(q.options.join(" "), q.id).toBe(q.prompt.replace(/[.?!]$/, ""));
      }
      if (q.format === "choice" && q.skill === "grammar") expect(q.prompt, q.id).toContain("___");
    }
  });
});

describe("adaptive test", () => {
  it("starts with B1 and asks 25–35 questions", () => {
    for (const student of [right, wrong, atLevel("A2"), atLevel("B2")]) {
      const { asked } = run(student);
      expect(asked[0].level).toBe("B1");
      expect(asked.length).toBeGreaterThanOrEqual(25);
      expect(asked.length).toBeLessThanOrEqual(35);
    }
  });

  it("a perfect learner gets C1", () => {
    const { res, asked } = run(right);
    expect(res.level).toBe("C1");
    expect(res.confidence).toBeGreaterThanOrEqual(0.85);
    expect(res.done).toBe(true);
    expect(res.weakSpots).toEqual([]);
    expect(asked.some((q) => q.level === "C1")).toBe(true);
    expect(asked.some((q) => q.level === "A1")).toBe(false);
  });

  it("a learner who knows nothing gets A1", () => {
    const { res, asked } = run(wrong);
    expect(res.level).toBe("A1");
    expect(res.confidence).toBeGreaterThanOrEqual(0.85);
    expect(asked.some((q) => q.level === "A1")).toBe(true);
    expect(asked.some((q) => q.level === "C1")).toBe(false);
  });

  it.each(LEVELS)("a clean %s learner gets %s", (level) => {
    for (const seed of [1, 2, 3]) {
      const { res } = run(atLevel(level), seed);
      // A learner who is right on every question of their level and wrong on every one above sits exactly on a band
      // edge, so the neighbour above is fine; two bands off is not.
      expect([idx(level), idx(level) + 1]).toContain(idx(res.level));
      expect(res.weakSpots).toEqual([]);
    }
  });

  it("B1 with weak listening gets B1 and listening as a weak spot", () => {
    for (const seed of [1, 2, 3, "abc"]) {
      const { res } = run(atLevel("B1", { listening: "A1" }), seed);
      expect(res.level).toBe("B1");
      expect(res.weakSpots).toContain("listening");
      expect(res.weakSpots).not.toContain("grammar");
      expect(res.bySkill.listening.asked).toBeGreaterThanOrEqual(5);
    }
  });

  it("B1 with strong vocabulary shows it as a strong spot", () => {
    const { res } = run(atLevel("B1", { vocab: "C1" }));
    expect(["B1", "B2"]).toContain(res.level);
    expect(res.strongSpots).toContain("vocab");
  });

  it("balances skills", () => {
    const { res } = run(atLevel("B1"));
    for (const skill of SKILLS) expect(res.bySkill[skill].asked).toBeGreaterThanOrEqual(5);
  });

  it("is deterministic for the same seed", () => {
    const a = run(noisy(0.2, 7), "user-42");
    const b = run(noisy(0.2, 7), "user-42");
    expect(b.asked.map((q) => q.id)).toEqual(a.asked.map((q) => q.id));
    expect(b.res).toEqual(a.res);
    // nextQuestion does not move the state on.
    const s = startPlacement(bank, "x");
    expect(nextQuestion(s)).toBe(nextQuestion(s));
  });

  it("different seeds give different question orders", () => {
    const orders = new Set(
      ["a", "b", "c", "d"].map((seed) => run(atLevel("B1"), seed).asked.map((q) => q.id).join()),
    );
    expect(orders.size).toBeGreaterThan(1);
  });

  it("resumes from saved answers and scores in one call", () => {
    const { state, res } = run(noisy(0.8, 3), "resume");
    const saved = state.answers.map(({ id, choice }) => ({ id, choice }));
    expect(result(resumePlacement(bank, "resume", saved))).toEqual(res);
    expect(scorePlacement(bank, saved).level).toBe(res.level);
  });

  it("rejects bad answers", () => {
    const s = startPlacement(bank, 1);
    const q = nextQuestion(s)!;
    expect(() => answer(s, "nope", 0)).toThrow();
    expect(() => answer(s, q.id, 99)).toThrow();
    expect(() => answer(answer(s, q.id, 0), q.id, 0)).toThrow();
    expect(answer(s, q.id, null).answers[0].correct).toBe(false);
  });

  it("places noisy learners mostly right", () => {
    // True ability in the middle of each band; 40 simulated learners per level.
    let exact = 0;
    let withinOne = 0;
    let total = 0;
    LEVELS.forEach((level, k) => {
      for (let i = 0; i < 40; i++) {
        const { res } = run(noisy(k - 2, 1000 * k + i), `${level}-${i}`);
        const d = Math.abs(idx(res.level) - k);
        exact += d === 0 ? 1 : 0;
        withinOne += d <= 1 ? 1 : 0;
        total++;
      }
    });
    expect(exact / total).toBeGreaterThanOrEqual(0.75);
    expect(withinOne / total).toBeGreaterThanOrEqual(0.98);
  });

  it("prefers questions that were not asked in earlier tests", () => {
    const first = run(atLevel("B1"), "one", { minQuestions: 10, maxQuestions: 12 });
    const seen = first.asked.map((q) => q.id);
    const second = run(atLevel("B1"), "two", { minQuestions: 10, maxQuestions: 12, seen });
    const repeats = second.asked.filter((q) => seen.includes(q.id)).length;
    expect(repeats).toBeLessThan(second.asked.length / 4);
  });

  it("when everything was seen, the longest-ago question comes first", () => {
    const small = { ...bank, questions: bank.questions.filter((q) => q.level === "B1" && q.skill === "grammar").slice(0, 3) };
    const ids = small.questions.map((q) => q.id);
    const s = startPlacement(small, "x", { startLevel: "B1", seen: [ids[2], ids[0], ids[1]] });
    expect(nextQuestion(s)!.id).toBe(ids[2]);
  });
});
