// First phrases in the app (UX audit, proposal 2): the starter task in the first days.
import { describe, expect, it } from "vitest";
import topics from "../../../content/topics.json";
import activities from "../../../content/activities.json";
import stages from "../../../content/stages.json";
import { adaptContent } from "../content";
import type { DayRecord, History, Profile } from "../types";
import { addDays } from "./date";
import { buildDay, eligible, planMinutes, STARTER_DECK_MAX, STARTER_ID, withStarter } from "./day";
import { editDay, libraryFor, removeItem } from "./edits";
import { applySettings } from "./settings";

const content = adaptContent({ topics, activities, stages });
const MON = "2027-01-04";
const base = (p: Partial<Profile> = {}): Profile => ({
  version: 1, id: "starter-user", uiLang: "ru",
  level: "A1", targetLevel: "A2", goals: ["travel"], interests: [],
  minutesPerDay: 20, schedule: [1, 2, 3, 4, 5], weekendStyle: "off",
  startDate: MON, tools: [], adaptSince: MON, ...p,
});
const fresh = () => withStarter(base(), 0);
const done = (ids: string[], minutes = 20): DayRecord => ({ done: Object.fromEntries(ids.map((i) => [i, true])), minutes });

describe("withStarter", () => {
  it("opens a 3-day window from the start when the deck is (almost) empty", () => {
    expect(fresh().starterUntil).toBe(addDays(MON, 2));
    expect(withStarter(base(), STARTER_DECK_MAX - 1).starterUntil).toBe(addDays(MON, 2));
    expect(withStarter(base({ startDate: "2027-01-11" }), 0).starterUntil).toBe("2027-01-13");
  });
  it("leaves a profile with a real deck, or one already marked, as it is", () => {
    const p = base();
    expect(withStarter(p, STARTER_DECK_MAX)).toBe(p);
    const q = fresh();
    expect(withStarter(q, 0)).toBe(q);
  });
});

describe("buildDay with the starter window", () => {
  it("puts the starter task first on the first study days, then stops", () => {
    const p = fresh();
    for (let i = 0; i < 3; i++) expect(buildDay(p, addDays(MON, i), content).items[0]).toEqual({ activityId: STARTER_ID, minutes: 5 });
    for (let i = 3; i < 14; i++) expect(buildDay(p, addDays(MON, i), content).items.map((x) => x.activityId)).not.toContain(STARTER_ID);
  });

  it("keeps the minute budget and no other task of the same kind", () => {
    const p = fresh();
    for (let i = 0; i < 3; i++) {
      const d = buildDay(p, addDays(MON, i), content);
      expect(planMinutes(d)).toBe(planMinutes(buildDay(base(), addDays(MON, i), content)));
      const kinds = d.items.map((x) => content.activities.find((a) => a.id === x.activityId)!.kind);
      expect(kinds.filter((k) => k === "vocab")).toHaveLength(1);
    }
  });

  it("is deterministic and does not touch other days", () => {
    const p = fresh();
    for (let i = 0; i < 21; i++) {
      const d = addDays(MON, i);
      expect(buildDay(p, d, content)).toEqual(buildDay({ ...p }, d, content));
      if (i >= 3) expect(buildDay(p, d, content)).toEqual(buildDay(base(), d, content));
    }
  });

  it("changes nothing for profiles made before it (no starterUntil)", () => {
    for (let i = 0; i < 7; i++) expect(buildDay(base(), addDays(MON, i), content).items.map((x) => x.activityId)).not.toContain(STARTER_ID);
  });

  it("skips rest days and days before the start", () => {
    const sat = withStarter(base({ startDate: "2027-01-09" }), 0); // Saturday, weekends off
    expect(buildDay(sat, "2027-01-09", content).items).toEqual([]);
    expect(buildDay(sat, "2027-01-11", content).items[0].activityId).toBe(STARTER_ID);
    expect(buildDay(sat, "2027-01-12", content).items.map((x) => x.activityId)).not.toContain(STARTER_ID);
    expect(buildDay(fresh(), addDays(MON, -1), content).items).toEqual([]);
  });

  it("is never picked at random, offered in the library or counted as eligible", () => {
    const p = base({ goals: ["speaking", "work-it", "travel", "exam"] });
    expect(eligible(p, content, "A1").some((a) => a.id === STARTER_ID)).toBe(false);
    for (let i = 0; i < 60; i++) expect(buildDay(p, addDays(MON, i), content).items.map((x) => x.activityId)).not.toContain(STARTER_ID);
    expect(libraryFor(p, buildDay(p, MON, content), content).some((a) => a.id === STARTER_ID)).toBe(false);
  });

  it("works with overrides: an edited day stays as it was edited", () => {
    const p = fresh();
    const edited = editDay(p, MON, content, (d) => removeItem(d, STARTER_ID));
    expect(buildDay(edited, MON, content).items.map((x) => x.activityId)).not.toContain(STARTER_ID);
    expect(buildDay(edited, addDays(MON, 1), content).items[0].activityId).toBe(STARTER_ID);
    const kept = editDay(p, MON, content, (d) => d);
    expect(buildDay(kept, MON, content).items[0].activityId).toBe(STARTER_ID);
  });

  it("keeps past days after a settings change, and stays in the window with new settings", () => {
    const p = fresh();
    const before = buildDay(p, MON, content);
    const q = applySettings(p, { minutesPerDay: 45 }, addDays(MON, 1));
    expect(buildDay(q, MON, content)).toEqual(before);
    const d2 = buildDay(q, addDays(MON, 1), content);
    expect(d2.items[0].activityId).toBe(STARTER_ID);
    expect(planMinutes(d2)).toBeGreaterThan(planMinutes(buildDay(p, addDays(MON, 1), content)));
  });

  it("opens a soft-return day too, and adapts the rest of it", () => {
    const p = withStarter(base({ schedule: [0, 1, 2, 3, 4, 5, 6] }), 0);
    // two study days missed → day 3 is a soft return, still in the window
    const h: History = {};
    const d3 = buildDay(p, addDays(MON, 2), content, h);
    expect(d3.soft).toBe(true);
    expect(d3.items[0].activityId).toBe(STARTER_ID);
    // a day with a mark is a normal day, and the adaptation still leaves the starter task alone
    const h2: History = { [MON]: done([STARTER_ID]) };
    const d2 = buildDay({ ...p, skills: { at: MON, weak: ["vocab"], strong: [] } }, addDays(MON, 1), content, h2);
    expect(d2.soft).toBeUndefined();
    expect(d2.items[0]).toEqual({ activityId: STARTER_ID, minutes: 5 });
  });
});
