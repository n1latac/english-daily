import { describe, expect, it } from "vitest";
import topics from "../content-stub/topics.json";
import activities from "../content-stub/activities.json";
import stages from "../content-stub/stages.json";
import type { Content, History, Profile } from "../types";
import { addDays, dowOf, mondayOf } from "./date";
import { buildDay, planMinutes } from "./day";
import { stageFor } from "./stage";
import { dayStatus, stats } from "./stats";
import { topicFor } from "./topic";

const content = { topics, activities, stages } as Content;
const MON = "2027-01-04"; // a Monday

const base = (p: Partial<Profile> = {}): Profile => ({
  version: 1, id: "test-user", uiLang: "ru",
  level: "A2", targetLevel: "B2", goals: ["speaking", "work-it"], interests: ["it"],
  minutesPerDay: 60, schedule: [0, 1, 2, 3, 4, 5, 6], weekendStyle: "same",
  startDate: MON, tools: ["ai-chat"], ...p,
});
const week = (p: Profile, from = MON) => Array.from({ length: 7 }, (_, i) => buildDay(p, addDays(from, i), content));
const ids = (p: Profile, d: string) => buildDay(p, d, content).items.map((i) => i.activityId);

describe("date helpers", () => {
  it("knows weekdays and Mondays", () => {
    expect(dowOf(MON)).toBe(1);
    expect(dowOf("2027-01-03")).toBe(0);
    expect(mondayOf("2027-01-10")).toBe(MON);
    expect(addDays("2027-03-27", 2)).toBe("2027-03-29"); // across a DST change
  });
});

describe("buildDay", () => {
  it("is deterministic for the same profile and date", () => {
    const p = base();
    for (let i = 0; i < 30; i++) {
      const d = addDays(MON, i);
      expect(buildDay(p, d, content)).toEqual(buildDay({ ...p }, d, content));
    }
  });

  it("depends on the profile id seed", () => {
    const a = base(), b = base({ id: "someone-else" });
    const differs = Array.from({ length: 28 }, (_, i) => addDays(MON, i))
      .some((d) => JSON.stringify(buildDay(a, d, content).items) !== JSON.stringify(buildDay(b, d, content).items));
    expect(differs).toBe(true);
  });

  it("varies from day to day", () => {
    for (const m of [30, 45]) {
      const set = new Set(week(base({ minutesPerDay: m })).slice(0, 5).map((d) => JSON.stringify(d.items)));
      expect(set.size).toBeGreaterThan(1);
    }
  });

  it("fills the minute budget", () => {
    for (const m of [15, 30, 45, 60, 90]) {
      for (const d of week(base({ minutesPerDay: m }))) {
        const total = planMinutes(d);
        expect(total).toBeLessThanOrEqual(m);
        expect(total).toBeGreaterThanOrEqual(Math.min(m, 15) - 5);
        if (m <= 60) expect(total).toBe(m);
      }
    }
  });

  it("gives a different plan for different minutesPerDay", () => {
    const short = week(base({ minutesPerDay: 30 }));
    const long = week(base({ minutesPerDay: 90 }));
    expect(short.map(planMinutes)).toEqual([30, 30, 30, 30, 30, 30, 30]);
    expect(long.every((d) => planMinutes(d) > 60)).toBe(true);
    expect(long.every((d, i) => d.items.length > short[i].items.length)).toBe(true);
  });

  it("follows schedule: days outside it are rest", () => {
    const p = base({ schedule: [1, 3, 5] }); // Mon, Wed, Fri
    const kinds = week(p).map((d) => d.kind);
    expect(kinds).toEqual(["study", "rest", "study", "rest", "study", "rest", "rest"]);
    expect(week(p)[1].items).toEqual([]);
    // and differs from an every-day schedule
    expect(week(base()).map((d) => d.kind)).not.toEqual(kinds);
  });

  it("applies weekendStyle to Saturday and Sunday in the schedule", () => {
    const sat = addDays(MON, 5), sun = addDays(MON, 6);
    expect(buildDay(base({ weekendStyle: "same" }), sat, content).kind).toBe("study");
    expect(buildDay(base({ weekendStyle: "off" }), sat, content).kind).toBe("rest");
    const light = buildDay(base({ weekendStyle: "light" }), sun, content);
    expect(light.kind).toBe("light");
    expect(planMinutes(light)).toBe(30);
    const review = buildDay(base({ weekendStyle: "review" }), sun, content);
    expect(review.kind).toBe("review");
    expect(review.items.map((i) => i.activityId)).toContain("week-review");
  });

  it("is a rest day before startDate", () => {
    const d = buildDay(base(), addDays(MON, -1), content);
    expect(d.kind).toBe("rest");
    expect(d.items).toEqual([]);
  });

  it("respects tools, goals and level", () => {
    const noAi = base({ tools: [] });
    const travel = base({ goals: ["travel"] });
    const a1 = base({ level: "A1", targetLevel: "A2" });
    for (let i = 0; i < 21; i++) {
      const d = addDays(MON, i);
      expect(ids(noAi, d)).not.toContain("ai-conversation");
      expect(ids(travel, d)).not.toContain("work-reading");
      expect(ids(a1, d)).not.toContain("listen-podcast"); // A2+ only
    }
  });

  it("uses one activity per kind, in a warm-up → output order", () => {
    for (const d of week(base({ minutesPerDay: 90 }))) {
      const kinds = d.items.map((i) => activities.find((a) => a.id === i.activityId)!.kind);
      expect(new Set(kinds).size).toBe(kinds.length);
      if (kinds.includes("vocab")) expect(kinds[0]).toBe("vocab");
    }
  });

  it("returns overrides as they are", () => {
    const d = addDays(MON, 2);
    const plan = { date: d, kind: "light" as const, topicId: "travel", items: [{ activityId: "shadowing", minutes: 7, note: "мой" }] };
    expect(buildDay(base({ overrides: { [d]: plan } }), d, content)).toEqual(plan);
  });
});

describe("topicFor", () => {
  it("keeps one topic for a week and never repeats it the next week", () => {
    const p = base();
    let prev = "";
    for (let w = 0; w < 30; w++) {
      const ts = Array.from({ length: 7 }, (_, i) => topicFor(p, addDays(MON, w * 7 + i), content)!.id);
      expect(new Set(ts).size).toBe(1);
      expect(ts[0]).not.toBe(prev);
      prev = ts[0];
    }
  });

  it("only gives topics of the current level", () => {
    const p = base({ level: "A1", targetLevel: "A2" });
    for (let w = 0; w < 8; w++) expect(topicFor(p, addDays(MON, w * 7), content)!.levels).toContain("A1");
  });

  it("favours interests", () => {
    const count = (p: Profile, id: string) =>
      Array.from({ length: 40 }, (_, w) => topicFor(p, addDays(MON, w * 7), content)!.id).filter((x) => x === id).length;
    const lover = base({ level: "B1", interests: ["travel"] });
    const neutral = base({ level: "B1", interests: [] });
    expect(count(lover, "travel")).toBeGreaterThan(count(neutral, "travel"));
  });
});

describe("stageFor", () => {
  it("walks the stages from level to target", () => {
    const p = base();
    const s0 = stageFor(p, MON, content);
    expect(s0.stages.map((s) => `${s.stage.from}-${s.stage.to}`)).toEqual(["A2-B1", "B1-B2"]);
    expect(s0.index).toBe(0);
    expect(s0.level).toBe("A2");
    const s1 = stageFor(p, addDays(MON, s0.stages[1].startDay), content);
    expect(s1.index).toBe(1);
    expect(s1.level).toBe("B1");
    expect(s1.progress).toBeGreaterThan(s0.progress);
    const done = stageFor(p, addDays(MON, s0.totalDays + 3), content);
    expect(done.index).toBe(2);
    expect(done.current).toBeNull();
    expect(done.level).toBe("B2");
    expect(done.progress).toBe(1);
  });

  it("stretches the timeline for fewer minutes a week", () => {
    const fast = stageFor(base({ minutesPerDay: 90 }), MON, content).totalDays;
    const slow = stageFor(base({ minutesPerDay: 15, schedule: [1, 3, 5] }), MON, content).totalDays;
    expect(slow).toBeGreaterThan(fast);
  });

  it("has no stages when the target is reached", () => {
    const s = stageFor(base({ level: "B2", targetLevel: "B2" }), MON, content);
    expect(s.stages).toEqual([]);
    expect(s.progress).toBe(1);
  });
});

describe("stats", () => {
  const p = base({ schedule: [1, 2, 3, 4, 5] }); // weekends off
  const doneAll = (d: string) => {
    const plan = buildDay(p, d, content);
    return { done: Object.fromEntries(plan.items.map((i) => [i.activityId, true])), minutes: planMinutes(plan), phrases: "a\nb" };
  };

  it("counts a streak across rest days and ignores an unmarked today", () => {
    const h: History = {};
    for (let i = 0; i < 9; i++) { const d = addDays(MON, i); if (buildDay(p, d, content).kind !== "rest") h[d] = doneAll(d); }
    // Mon..Fri, Sat/Sun rest, Mon, Tue marked; today = Wed (not marked yet)
    const s = stats(h, p, content, addDays(MON, 9));
    expect(s.streak).toBe(7);
    expect(s.activeDays).toBe(7);
    expect(s.fullDays).toBe(7);
    expect(s.planDay).toBe(10);
    expect(s.phrases).toBe(14);
    expect(s.totalMinutes).toBe(7 * 60);
    expect(s.weeks).toHaveLength(2);
    expect(s.weeks[0].completion).toBe(1);
  });

  it("breaks the streak after a missed study day once the freezes are gone", () => {
    // Mon done, Tue missed (freeze), Wed done, Thu missed (no freeze left), Fri done
    const h: History = { [MON]: doneAll(MON), [addDays(MON, 2)]: doneAll(addDays(MON, 2)), [addDays(MON, 4)]: doneAll(addDays(MON, 4)) };
    const s = stats(h, p, content, addDays(MON, 4));
    expect(s.frozen).toEqual([addDays(MON, 1)]);
    expect(s.streak).toBe(1);
    expect(s.bestStreak).toBe(2);
    expect(s.freezes).toBe(0);
  });

  it("tells full, partial, none and rest days apart", () => {
    const plan = buildDay(p, MON, content);
    const first = plan.items[0].activityId;
    expect(dayStatus(plan, undefined)).toBe("none");
    expect(dayStatus(plan, { done: { [first]: true }, minutes: 10 })).toBe("part");
    expect(dayStatus(plan, doneAll(MON))).toBe("full");
    expect(dayStatus(buildDay(p, addDays(MON, 5), content), undefined)).toBe("rest");
  });
});
