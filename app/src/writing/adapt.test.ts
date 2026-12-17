// The writing check feeds the adaptive plan (P3-3): frequent grammar mistakes lean the plan towards grammar, within ±30 %.
import { describe, expect, it } from "vitest";
import topics from "../content-stub/topics.json";
import activities from "../content-stub/activities.json";
import stages from "../content-stub/stages.json";
import type { Content, History, Profile } from "../types";
import { ADAPT_LIMIT, adaptationFor, WRITE_BOOST } from "../engine/adapt";
import { addDays } from "../engine/date";
import { writingStats } from "./stats";

const content = { topics, activities, stages } as Content;
const MON = "2027-01-04";
const profile: Profile = {
  version: 1, id: "t", uiLang: "ru", level: "B1", targetLevel: "B2", goals: ["speaking"], interests: [], minutesPerDay: 45,
  schedule: [1, 2, 3, 4, 5], weekendStyle: "same", startDate: MON, tools: [],
};
const text = "word ".repeat(60).trim();
const checked = (n: number): History[string] => ({
  done: {}, minutes: 0,
  writing: { text, checkedText: text, result: { issues: Array.from({ length: n }, (_, i) => ({ offset: i * 5, length: 4, message: "", replacements: [], category: "grammar" as const })) } },
});
const week = (n: number): History => ({ [addDays(MON, 14)]: checked(n), [addDays(MON, 16)]: checked(n) });
const at = addDays(MON, 28);

describe("writing → adaptive plan", () => {
  it("counts only checked texts before the week", () => {
    const s = writingStats(week(6), at, 28);
    expect(s).toMatchObject({ texts: 2, words: 120 });
    expect(s.counts.grammar).toBe(12);
    expect(writingStats({ [at]: checked(6) }, at, 28).texts).toBe(0);
  });
  it("many grammar mistakes lean the plan to grammar, slightly and within the limit", () => {
    const a = adaptationFor(profile, at, content, week(8));
    expect(a.mult.grammar).toBeGreaterThan(1);
    expect(a.mult.grammar!).toBeLessThanOrEqual(1 + WRITE_BOOST + 0.001);
    expect(a.mult.grammar!).toBeLessThanOrEqual(1 + ADAPT_LIMIT);
    expect(a.reasons).toContainEqual({ type: "writing", category: "grammar" });
    expect(a.tags.grammar).toEqual({ why: "writing" });
  });
  it("stacks with a weak grammar skill but never passes +30 %", () => {
    const weak = { ...profile, skills: { at: MON, weak: ["grammar" as const], strong: [] } };
    expect(adaptationFor(weak, at, content, week(12)).mult.grammar).toBeLessThanOrEqual(1 + ADAPT_LIMIT);
  });
  it("does nothing for a clean text, a single text, off, or non-grammar mistakes", () => {
    expect(adaptationFor(profile, at, content, week(1)).mult.grammar).toBeUndefined();
    expect(adaptationFor(profile, at, content, { [addDays(MON, 14)]: checked(12) }).mult.grammar).toBeUndefined();
    expect(adaptationFor({ ...profile, adapt: false }, at, content, week(12)).mult).toEqual({});
    const spelling = week(10);
    for (const r of Object.values(spelling)) r.writing!.result!.issues.forEach((i) => (i.category = "spelling"));
    expect(adaptationFor(profile, at, content, spelling).mult.grammar).toBeUndefined();
  });
});
