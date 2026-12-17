import { describe, expect, it } from "vitest";
import topics from "../content-stub/topics.json";
import activities from "../content-stub/activities.json";
import stages from "../content-stub/stages.json";
import type { Content, DayRecord, History, Profile } from "../types";
import { addDays } from "./date";
import { buildDay, planMinutes } from "./day";
import { editDay, excuse } from "./edits";
import { achievements, reportDue, weekGoal, weekProgress, weekReport } from "./motivation";
import { stats } from "./stats";
import { missedBefore } from "./streak";

const content = { topics, activities, stages } as Content;
const MON = "2027-01-04"; // a Monday
const base = (p: Partial<Profile> = {}): Profile => ({
  version: 1, id: "test-user", uiLang: "ru",
  level: "A2", targetLevel: "B2", goals: ["speaking", "work-it"], interests: ["it"],
  minutesPerDay: 60, schedule: [1, 2, 3, 4, 5], weekendStyle: "same",
  startDate: MON, tools: ["ai-chat"], ...p,
});
const day = (n: number) => addDays(MON, n);
/** Marks every task of the plan the learner sees that day. */
const doAll = (p: Profile, h: History, k: string, extra: Partial<DayRecord> = {}): History => {
  const plan = buildDay(p, k, content, h);
  return { ...h, [k]: { done: Object.fromEntries(plan.items.map((i) => [i.activityId, true])), minutes: planMinutes(plan), ...extra } };
};
const doDays = (p: Profile, ns: number[], h: History = {}) => ns.reduce((acc, n) => doAll(p, acc, day(n)), h);

describe("streak: freezes, weekends and excused days", () => {
  it("gives one freeze a week, keeps at most two", () => {
    const p = base({ schedule: [0, 1, 2, 3, 4, 5, 6] });
    expect(stats({}, p, content, MON).freezes).toBe(1);
    expect(stats({}, p, content, day(7)).freezes).toBe(2);
    expect(stats({}, p, content, day(21)).freezes).toBe(2);
  });

  it("spends a freeze on a missed study day and the streak goes on", () => {
    const p = base();
    const h = doDays(p, [0, 1, 3]); // Wed missed
    const s = stats(h, p, content, day(3));
    expect(s.streak).toBe(3);
    expect(s.frozen).toEqual([day(2)]);
    expect(s.freezes).toBe(0);
  });

  it("does not spend a freeze while there is no streak", () => {
    const p = base();
    const h = doDays(p, [2]); // Mon, Tue missed before anything was done
    const s = stats(h, p, content, day(2));
    expect(s.frozen).toEqual([]);
    expect(s.freezes).toBe(1);
    expect(s.streak).toBe(1);
  });

  it("two freezes cover two misses, a third miss breaks the streak", () => {
    const p = base();
    let h = doDays(p, [0, 1, 2, 3, 4]);
    // next week: Mon missed (2nd freeze arrives Mon), Tue missed, Wed missed
    h = doDays(p, [10], h);
    const s = stats(h, p, content, day(10));
    expect(s.frozen).toEqual([day(7), day(8)]);
    expect(s.streak).toBe(1);
    expect(s.bestStreak).toBe(5);
  });

  it("weekends never break the streak but practice on them counts", () => {
    const p = base({ schedule: [0, 1, 2, 3, 4, 5, 6] }); // weekends are study days here
    const h = doDays(p, [0, 1, 2, 3, 4, 7]); // Sat/Sun skipped
    const s = stats(h, p, content, day(7));
    expect(s.streak).toBe(6);
    expect(s.frozen).toEqual([]);
    const h2 = doDays(p, [5], h); // Saturday done: one more
    expect(stats(h2, p, content, day(7)).streak).toBe(7);
  });

  it("a weekend-only plan still counts its weekends", () => {
    const p = base({ schedule: [0, 6], startDate: day(5) });
    const h = doDays(p, [5, 13]); // Sat done, Sun missed, next Sat missed, Sun done
    const s = stats(h, p, content, day(13));
    expect(s.frozen).toEqual([day(6), day(12)]);
    expect(s.streak).toBe(2);
    expect(s.freezes).toBe(0);
  });

  it("sick and vacation days need no freeze", () => {
    const p = editDay(editDay(base(), day(1), content, (x) => excuse(x, "sick")), day(2), content, (x) => excuse(x, "vacation"));
    const h = doDays(p, [0, 3]);
    const s = stats(h, p, content, day(3));
    expect(s.streak).toBe(2);
    expect(s.frozen).toEqual([]);
    expect(s.freezes).toBe(1);
  });
});

describe("soft return", () => {
  it("counts missed study days right before a day", () => {
    const p = base();
    const h = doDays(p, [0]);
    expect(missedBefore(p, day(1), h)).toBe(0);
    expect(missedBefore(p, day(2), h)).toBe(1);
    expect(missedBefore(p, day(3), h)).toBe(2);
    // the weekend between Fri and Mon doesn't count
    const h2 = doDays(p, [4]);
    expect(missedBefore(p, day(7), h2)).toBe(0);
    // nothing before the start counts
    expect(missedBefore(p, MON, {})).toBe(0);
  });

  it("after two missed days the plan is about half as long, light and marked soft", () => {
    const p = base();
    const h = doDays(p, [0]);
    const normal = buildDay(p, day(2), content, h);
    const soft = buildDay(p, day(3), content, h);
    expect(normal.soft).toBeUndefined();
    expect(planMinutes(normal)).toBe(60);
    expect(soft.soft).toBe(true);
    expect(soft.kind).toBe("study");
    expect(planMinutes(soft)).toBe(30);
    expect(soft.items.length).toBeLessThan(normal.items.length);
    // same inputs → same plan
    expect(buildDay(p, day(3), content, h)).toEqual(soft);
  });

  it("is only the first day back: after practice the next day is full again", () => {
    const p = base();
    let h = doDays(p, [0]);
    h = doAll(p, h, day(3)); // the soft day, done
    expect(buildDay(p, day(3), content, h).soft).toBe(true);
    expect(buildDay(p, day(4), content, h).soft).toBeUndefined();
    expect(stats(h, p, content, day(4)).comebacks).toBe(1);
  });

  it("keeps a sick week out of it and never shortens without history", () => {
    let p = base();
    for (const n of [1, 2, 3]) p = editDay(p, day(n), content, (x) => excuse(x, "sick"));
    const h = doDays(p, [0]);
    expect(buildDay(p, day(4), content, h).soft).toBeUndefined();
    expect(buildDay(base(), day(4), content).soft).toBeUndefined();
  });

  it("never goes under 10 minutes", () => {
    const p = base({ minutesPerDay: 15 });
    expect(planMinutes(buildDay(p, day(3), content, doDays(p, [0])))).toBeGreaterThanOrEqual(10);
  });
});

describe("week goal", () => {
  it("defaults to what the plan asks for a week and follows the learner's own number", () => {
    expect(weekGoal(base())).toBe(300);
    expect(weekGoal(base({ weeklyGoal: 120 }))).toBe(120);
  });

  it("adds up this week's minutes day by day", () => {
    const p = base();
    const h = doDays(p, [4, 7, 8]);
    const w = weekProgress(h, p, content, day(9));
    expect(w.weekStart).toBe(day(7));
    expect(w.days).toEqual([60, 60, 0, 0, 0, 0, 0]);
    expect(w.minutes).toBe(120);
    expect(w.share).toBeCloseTo(0.4);
    expect(w.reached).toBe(false);
    expect(weekProgress(h, { ...p, weeklyGoal: 100 }, content, day(9)).reached).toBe(true);
  });
});

describe("weekly report", () => {
  it("sums the week, compares it with the one before and finds the main activity", () => {
    const p = base();
    let h = doDays(p, [2, 3, 4]);
    h = doDays(p, [7, 8, 9, 10, 11], h);
    h[day(8)] = { ...h[day(8)], phrases: "break the ice\ncatch up" };
    const r = weekReport(h, p, content, day(7));
    expect(r.minutes).toBe(300);
    expect(r.prevMinutes).toBe(150); // Wed was a soft return (30)
    expect(r.activeDays).toBe(5);
    expect(r.plannedDays).toBe(5);
    expect(r.phrases).toBe(2);
    expect(r.bestKind).toBeTruthy();
    expect(r.bestKindMinutes).toBeGreaterThan(0);
    expect(r.tip).toBe("grow");
  });

  it("picks a gentle tip from what happened", () => {
    const p = base();
    expect(weekReport({}, p, content, MON).tip).toBe("restart");
    expect(weekReport(doDays(p, [0]), p, content, MON).tip).toBe("anchor");
  });

  it("is due once, on the first open of a new week, after the plan started", () => {
    const p = base();
    expect(reportDue(p, day(3), null)).toBeNull(); // first week: nothing to show yet
    expect(reportDue(p, day(7), null)).toBe(MON);
    expect(reportDue(p, day(9), null)).toBe(MON); // opened first on Wednesday
    expect(reportDue(p, day(8), day(7))).toBeNull(); // already seen this week
    expect(reportDue(p, day(14), day(7))).toBe(day(7));
  });
});

describe("achievements", () => {
  const ids = (h: History, p: Profile, today: string) =>
    achievements(h, p, content, stats(h, p, content, today), today).filter((a) => a.earned).map((a) => a.id);

  it("has 12–20 of them, none earned at the start", () => {
    const all = achievements({}, base(), content, stats({}, base(), content, MON), MON);
    expect(all.length).toBeGreaterThanOrEqual(12);
    expect(all.length).toBeLessThanOrEqual(20);
    expect(all.filter((a) => a.earned)).toEqual([]);
  });

  it("grows from the history alone", () => {
    const p = base();
    const h = doDays(p, [0]);
    expect(ids(h, p, MON)).toEqual(expect.arrayContaining(["first-day", "full-day", "hour-1"]));
    expect(ids(h, p, MON)).not.toContain("streak-3");
    const week = doDays(p, [0, 1, 2, 3, 4]);
    expect(ids(week, p, day(7))).toEqual(expect.arrayContaining(["streak-3", "clean-week", "goal-week"]));
    expect(ids(week, p, day(7))).not.toContain("streak-7");
  });

  it("knows the test, the comeback, the freeze and own tasks", () => {
    const p = base({ placedAt: MON });
    let h = doDays(p, [0, 1, 3]); // Wed frozen
    h = doAll(p, h, day(8)); // Fri + weekend + Mon missed → Tue is soft
    const got = ids(h, p, day(8));
    expect(got).toEqual(expect.arrayContaining(["placement", "freeze", "comeback"]));
    const own = editDay(p, day(9), content, (x) => ({ ...x, items: [...x.items, { activityId: "custom-1", minutes: 5, title: "Podcast" }] }));
    const h2 = { ...h, [day(9)]: { done: { "custom-1": true }, minutes: 5 } };
    expect(ids(h2, own, day(9))).toContain("own-task");
  });

  it("reports progress toward the locked ones", () => {
    const p = base();
    const h = doDays(p, [0, 1]);
    const a = achievements(h, p, content, stats(h, p, content, day(1)), day(1));
    expect(a.find((x) => x.id === "streak-7")!.progress).toEqual([2, 7]);
    expect(a.find((x) => x.id === "hours-10")!.progress).toEqual([120, 600]);
  });
});
