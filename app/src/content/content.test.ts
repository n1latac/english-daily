import { describe, expect, it } from "vitest";
import { LEVELS, type Profile } from "../types";
import { addDays, buildDay, planMinutes, stageFor, topicFor } from "../engine";
import { GOALS, TOOLS, TOPIC_TAGS } from "../options";
import { loadContent, loadPlacementBank } from ".";

describe("real content library", () => {
  it("loads and fits the engine for every level and goal", async () => {
    const c = await loadContent();
    expect(c.topics.length).toBeGreaterThan(40);
    expect(c.activities.length).toBeGreaterThan(30);
    expect(c.stages.map((s) => `${s.from}-${s.to}`)).toEqual(["A1-A2", "A2-B1", "B1-B2", "B2-C1"]);
    const ids = new Set(c.activities.map((a) => a.id));
    for (const level of LEVELS.slice(0, 4)) {
      for (const goal of GOALS) {
        const p: Profile = {
          version: 1, id: `t-${level}-${goal}`, uiLang: "en", level, targetLevel: LEVELS[LEVELS.indexOf(level) + 1],
          goals: [goal], interests: [], minutesPerDay: 30, schedule: [1, 2, 3, 4, 5, 6, 0], weekendStyle: "review",
          startDate: "2027-01-04", tools: [],
        };
        for (let i = 0; i < 14; i++) {
          const d = buildDay(p, addDays(p.startDate, i), c);
          expect(d.items.length).toBeGreaterThan(0);
          expect(planMinutes(d)).toBeLessThanOrEqual(30);
          for (const it of d.items) expect(ids.has(it.activityId)).toBe(true);
          expect(topicFor(p, d.date, c)).toBeTruthy();
        }
        expect(stageFor(p, p.startDate, c).stages[0].stage.weeksTypical).toBeGreaterThan(0);
      }
    }
  });

  it("uses only the tags, goals and tools the onboarding offers", async () => {
    const c = await loadContent();
    for (const t of c.topics) for (const tag of t.tags) expect(TOPIC_TAGS).toContain(tag);
    for (const a of c.activities) {
      for (const g of a.goals) if (g !== "*") expect(GOALS).toContain(g);
      if (a.needsTool) expect(TOOLS).toContain(a.needsTool);
    }
  });

  it("has the placement bank", async () => {
    const b = await loadPlacementBank();
    expect(b.questions.length).toBeGreaterThanOrEqual(25);
  });
});
