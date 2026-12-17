import { describe, expect, it } from "vitest";
import topics from "../content-stub/topics.json";
import activities from "../content-stub/activities.json";
import stages from "../content-stub/stages.json";
import type { Activity, Content, History, Profile } from "../types";
import { addDays } from "./date";
import { buildDay, planMinutes } from "./day";
import { addActivity, addItem, autoDay, customItem, editDay, excuse, libraryFor, removeItem, replaceItem, resetDay } from "./edits";
import { applySettings, profileOn } from "./settings";
import { stageFor } from "./stage";
import { dayStatus, stats } from "./stats";

const content = { topics, activities, stages } as Content;
const MON = "2027-01-04";
const base = (p: Partial<Profile> = {}): Profile => ({
  version: 1, id: "edit-user", uiLang: "ru",
  level: "A2", targetLevel: "B2", goals: ["speaking", "work-it"], interests: ["it"],
  minutesPerDay: 60, schedule: [0, 1, 2, 3, 4, 5, 6], weekendStyle: "same",
  startDate: MON, tools: ["ai-chat"], ...p,
});
const days = (from: string, n: number) => Array.from({ length: n }, (_, i) => addDays(from, i));
const doneAll = (p: Profile, d: string) => {
  const plan = buildDay(p, d, content);
  return { done: Object.fromEntries(plan.items.map((i) => [i.activityId, true])), minutes: planMinutes(plan) };
};
const act = (id: string) => content.activities.find((a) => a.id === id) as Activity;

describe("applySettings: the plan changes from today, the past stays", () => {
  const today = addDays(MON, 10);

  it("keeps every past day and rebuilds today and later", () => {
    const p = base();
    const q = applySettings(p, { minutesPerDay: 30, schedule: [1, 3, 5] }, today);
    for (const d of days(MON, 10)) expect(buildDay(q, d, content)).toEqual(buildDay(p, d, content));
    for (const d of days(today, 14)) {
      const plan = buildDay(q, d, content);
      if (plan.kind !== "rest") expect(planMinutes(plan)).toBe(30);
      expect(buildDay(q, d, content)).toEqual(buildDay(base({ minutesPerDay: 30, schedule: [1, 3, 5] }), d, content));
    }
    expect(q.past).toHaveLength(1);
    expect(q.past![0].until).toBe(today);
    expect(profileOn(q, addDays(today, -1)).minutesPerDay).toBe(60);
    expect(profileOn(q, today).minutesPerDay).toBe(30);
  });

  it("keeps past marks and the streak valid after a change", () => {
    const p = base();
    const h: History = {};
    for (const d of days(MON, 10)) h[d] = doneAll(p, d);
    const before = stats(h, p, content, today);
    const q = applySettings(p, { minutesPerDay: 15, goals: ["travel"], tools: [] }, today);
    const after = stats(h, q, content, today);
    expect(after.streak).toBe(10);
    expect(after.fullDays).toBe(before.fullDays);
    expect(after.totalMinutes).toBe(before.totalMinutes);
    expect(after.weeks[0].plannedMinutes).toBe(before.weeks[0].plannedMinutes);
  });

  it("snapshots once per day and stacks changes on different days", () => {
    let q = applySettings(base(), { minutesPerDay: 30 }, today);
    q = applySettings(q, { minutesPerDay: 45 }, today);
    expect(q.past).toHaveLength(1);
    expect(q.past![0].settings.minutesPerDay).toBe(60);
    q = applySettings(q, { minutesPerDay: 90 }, addDays(today, 5));
    expect(q.past!.map((s) => s.settings.minutesPerDay)).toEqual([60, 45]);
    expect(planMinutes(buildDay(q, addDays(today, 2), content))).toBe(45);
    expect(planMinutes(buildDay(q, addDays(today, -2), content))).toBe(60);
  });

  it("does not snapshot before the start or for language and name", () => {
    expect(applySettings(base(), { minutesPerDay: 30 }, MON).past).toBeUndefined();
    expect(applySettings(base(), { uiLang: "en", name: "Vlad" }, today).past).toBeUndefined();
  });

  it("starts a new stage route from today when the level changes", () => {
    const q = applySettings(base(), { level: "B1" }, today);
    expect(q.stageStart).toBe(today);
    const s = stageFor(q, today, content);
    expect(s.dayIndex).toBe(0);
    expect(s.stages.map((x) => x.stage.from)).toEqual(["B1"]);
    expect(stageFor(q, addDays(today, -3), content).index).toBe(-1);
    // past days were still planned at A2
    expect(profileOn(q, addDays(today, -1)).level).toBe("A2");
  });

  it("moving the start date later keeps the days already done in stats", () => {
    const p = base();
    const h: History = { [MON]: doneAll(p, MON), [addDays(MON, 1)]: doneAll(p, addDays(MON, 1)) };
    const q = applySettings(p, { startDate: addDays(MON, 20) }, addDays(MON, 2));
    const s = stats(h, q, content, addDays(MON, 2));
    expect(s.activeDays).toBe(2);
    expect(s.planDay).toBe(0);
  });
});

describe("day edits (overrides)", () => {
  const d = addDays(MON, 2);

  it("replaces, removes and adds tasks only on that day", () => {
    const p = base();
    const plan = buildDay(p, d, content);
    const first = plan.items[0];
    const lib = libraryFor(p, plan, content);
    expect(lib.every((a) => !plan.items.some((i) => i.activityId === a.id))).toBe(true);
    const other = lib[0];
    let q = editDay(p, d, content, (x) => replaceItem(x, first.activityId, other));
    const replaced = buildDay(q, d, content).items;
    expect(replaced[0].activityId).toBe(other.id);
    expect(replaced[0].minutes).toBeGreaterThanOrEqual(other.minutes.min);
    expect(replaced[0].minutes).toBeLessThanOrEqual(other.minutes.max);
    expect(replaced.slice(1)).toEqual(plan.items.slice(1));

    q = editDay(q, d, content, (x) => removeItem(x, plan.items[1].activityId));
    expect(buildDay(q, d, content).items).toHaveLength(plan.items.length - 1);

    const own = customItem("Podcast with Anna", 25, "example.com/ep1", "custom-1");
    expect(own.url).toBe("https://example.com/ep1");
    q = editDay(q, d, content, (x) => addItem(x, own));
    const last = buildDay(q, d, content).items.at(-1)!;
    expect(last).toEqual({ activityId: "custom-1", title: "Podcast with Anna", minutes: 25, url: "https://example.com/ep1" });

    // neighbours untouched; reset brings the engine plan back
    expect(buildDay(q, addDays(d, 1), content)).toEqual(buildDay(p, addDays(d, 1), content));
    expect(buildDay(resetDay(q, d), d, content)).toEqual(plan);
    expect(autoDay(q, d, content)).toEqual(plan);
  });

  it("counts custom tasks in status, minutes and weekly stats", () => {
    const p = base();
    const own = customItem("Call with a friend", 20, undefined, "custom-call");
    const q = editDay(p, d, content, (x) => addItem({ ...x, items: [] }, own));
    const plan = buildDay(q, d, content);
    expect(dayStatus(plan, { done: { "custom-call": true }, minutes: 20 })).toBe("full");
    const h: History = { [d]: { done: { "custom-call": true }, minutes: 20 } };
    const s = stats(h, q, content, d);
    expect(s.totalMinutes).toBe(20);
    expect(s.fullDays).toBe(1);
  });

  it("an added task turns a rest day into a planned light day", () => {
    const p = base({ schedule: [1, 2, 3, 4, 5] });
    const sat = addDays(MON, 5);
    const q = editDay(p, sat, content, (x) => addActivity(x, act(content.activities[0].id)));
    expect(buildDay(q, sat, content).kind).toBe("light");
  });

  it("sick and vacation days don't break the streak and can be undone", () => {
    const p = base();
    const h: History = {};
    for (const x of [MON, addDays(MON, 1), addDays(MON, 3)]) h[x] = doneAll(p, x);
    // the missed Wednesday eats the week's freeze…
    const s0 = stats(h, p, content, addDays(MON, 3));
    expect(s0.streak).toBe(3);
    expect(s0.frozen).toEqual([d]);

    const q = editDay(p, d, content, (x) => excuse(x, "sick"));
    const off = buildDay(q, d, content);
    expect(off).toMatchObject({ kind: "rest", excused: "sick", items: [] });
    expect(dayStatus(off, undefined)).toBe("rest");
    // …a sick day doesn't need one
    const s = stats(h, q, content, addDays(MON, 3));
    expect(s.streak).toBe(3);
    expect(s.frozen).toEqual([]);
    expect(s.freezes).toBe(1);
    expect(s.weeks[0].plannedDays).toBe(3);

    const back = editDay(q, d, content, (x) => excuse(x, null));
    expect(buildDay(back, d, content)).toEqual(buildDay(p, d, content));
    // switching reason keeps the original plan to return to
    const v = editDay(q, d, content, (x) => excuse(x, "vacation"));
    expect(buildDay(editDay(v, d, content, (x) => excuse(x, null)), d, content).items).toEqual(buildDay(p, d, content).items);
  });

  it("overrides win over a later settings change", () => {
    const p = editDay(base(), addDays(MON, 12), content, (x) => excuse(x, "vacation"));
    const q = applySettings(p, { minutesPerDay: 30 }, addDays(MON, 10));
    expect(buildDay(q, addDays(MON, 12), content).excused).toBe("vacation");
  });
});
