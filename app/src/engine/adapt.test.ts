import { describe, expect, it } from "vitest";
import topics from "../content-stub/topics.json";
import activities from "../content-stub/activities.json";
import stages from "../content-stub/stages.json";
import type { Content, DateKey, History, Profile } from "../types";
import { addDays } from "./date";
import { buildDay, planMinutes } from "./day";
import { ADAPT_LIMIT, adaptationFor, backlogNow, scaleBudget } from "./adapt";
import { applySettings } from "./settings";

const content = { topics, activities, stages } as Content;
const MON = "2027-01-04";
const kindOf = (id: string) => content.activities.find((a) => a.id === id)?.kind;

const base = (p: Partial<Profile> = {}): Profile => ({
  version: 1, id: "test-user", uiLang: "ru",
  level: "B1", targetLevel: "B2", goals: ["speaking", "work-it"], interests: ["it"],
  minutesPerDay: 45, schedule: [1, 2, 3, 4, 5], weekendStyle: "same",
  startDate: MON, tools: ["ai-chat"], ...p,
});
const sum = (p: Profile, from: DateKey, days: number, kind: string, history?: History) => {
  let n = 0;
  for (let i = 0; i < days; i++) for (const it of buildDay(p, addDays(from, i), content, history).items) if (kindOf(it.activityId) === kind) n += it.minutes;
  return n;
};
/** Practise the first `days` weeks from MON, marking every item except the kinds in `skip`. */
function practise(p: Profile, weeks: number, skip: string[] = [], keep = 1): History {
  const h: History = {};
  for (let i = 0; i < weeks * 7; i++) {
    const k = addDays(MON, i);
    const plan = buildDay(p, k, content, h);
    if (plan.kind === "rest" || !plan.items.length) continue;
    const done: Record<string, boolean> = {};
    for (const it of plan.items) if (!skip.includes(kindOf(it.activityId) ?? "")) done[it.activityId] = true;
    h[k] = { done, minutes: Math.round(plan.items.reduce((s, it) => s + (done[it.activityId] ? it.minutes : 0), 0) * keep) };
  }
  return h;
}

describe("adaptation", () => {
  it("is neutral without signals: same plan as before", () => {
    const p = base();
    const q = base({ adapt: false, skills: { at: MON, weak: ["listening"], strong: [] } });
    expect(adaptationFor(p, addDays(MON, 3), content, {}).mult).toEqual({});
    for (let i = 0; i < 14; i++) expect(buildDay(q, addDays(MON, i), content)).toEqual(buildDay(base({ adapt: false }), addDays(MON, i), content));
  });

  it("gives a weak skill more time, within ±30 %", () => {
    const flat = base();
    const weak = base({ skills: { at: MON, weak: ["listening"], strong: [] } });
    const a = adaptationFor(weak, MON, content);
    expect(a.mult.listen).toBeGreaterThan(1);
    for (const m of Object.values(a.mult)) { expect(m!).toBeLessThanOrEqual(1 + ADAPT_LIMIT); expect(m!).toBeGreaterThanOrEqual(1 - ADAPT_LIMIT); }
    expect(sum(weak, MON, 28, "listen")).toBeGreaterThan(sum(flat, MON, 28, "listen"));
    expect(buildDay(weak, addDays(MON, 14), content)).toEqual(buildDay({ ...weak }, addDays(MON, 14), content));
  });

  it("marks the items that got more", () => {
    const weak = base({ skills: { at: MON, weak: ["grammar"], strong: [] } });
    const items = Array.from({ length: 14 }, (_, i) => buildDay(weak, addDays(MON, i), content).items).flat();
    const tagged = items.filter((i) => i.adapt);
    expect(tagged.length).toBeGreaterThan(0);
    for (const i of tagged) { expect(kindOf(i.activityId)).toBe("grammar"); expect(i.adapt).toEqual({ why: "weak", skill: "grammar" }); }
  });

  it("a long phrase queue means more review", () => {
    const p = base({ skills: { at: MON, weak: [], strong: [], backlog: true } });
    expect(adaptationFor(p, MON, content).tags.review).toEqual({ why: "backlog" });
    expect(backlogNow(20, false)).toBe(true);
    expect(backlogNow(12, false)).toBe(false);
    expect(backlogNow(12, true)).toBe(true);
    expect(backlogNow(8, true)).toBe(false);
  });

  it("skipped kinds get rarer and shorter but never vanish", () => {
    const p = base();
    // the kind the plan offers most often
    const n: Record<string, number> = {};
    for (let i = 0; i < 28; i++) for (const it of buildDay(p, addDays(MON, i), content, {}).items) n[kindOf(it.activityId)!] = (n[kindOf(it.activityId)!] ?? 0) + 1;
    const kind = Object.keys(n).sort((a, b) => n[b] - n[a])[0];
    const h = practise(p, 4, [kind]);
    const day = addDays(MON, 28);
    const a = adaptationFor(p, day, content, h);
    expect(a.mult[kind as "write"]).toBe(0.7);
    expect(a.reasons).toContainEqual({ type: "skipped", kind });
    expect(sum(p, day, 28, kind, h)).toBeLessThan(sum(base({ adapt: false }), day, 28, kind, h));
    expect(sum(p, day, 28, kind, h)).toBeGreaterThan(0);
  });

  it("shrinks the day after weeks of doing less, and says so", () => {
    const p = base();
    const h = practise(p, 4, [], 0.6);
    const day = addDays(MON, 28);
    const a = adaptationFor(p, day, content, h);
    expect(a.scale).toBeLessThan(1);
    expect(a.scale).toBeGreaterThanOrEqual(1 - ADAPT_LIMIT);
    expect(a.reasons.some((r) => r.type === "short")).toBe(true);
    expect(planMinutes(buildDay(p, day, content, h))).toBeLessThan(planMinutes(buildDay(base({ adapt: false }), day, content, h)));
  });

  it("does not shrink for one short week", () => {
    const p = base();
    const h = practise(p, 1, [], 0.5);
    expect(adaptationFor(p, addDays(MON, 14), content, h).scale).toBe(1);
  });

  it("holds for the whole week: ticking today does not reshuffle it", () => {
    const p = base();
    const h = practise(p, 3, ["write"]);
    const day = addDays(MON, 23);
    const before = buildDay(p, day, content, h);
    const after = buildDay(p, day, content, { ...h, [day]: { done: { [before.items[0].activityId]: true }, minutes: 10 } });
    expect(after).toEqual(before);
  });

  it("is off with the switch, and before adaptSince", () => {
    const p = base({ skills: { at: MON, weak: ["listening"], strong: [] } });
    expect(adaptationFor({ ...p, adapt: false }, MON, content).mult).toEqual({});
    expect(adaptationFor({ ...p, adaptSince: addDays(MON, 10) }, addDays(MON, 9), content).mult).toEqual({});
    expect(adaptationFor({ ...p, adaptSince: addDays(MON, 10) }, addDays(MON, 10), content).mult.listen).toBeGreaterThan(1);
  });

  it("past days keep their plan when the skills or the switch change", () => {
    const p = base();
    const today = addDays(MON, 10);
    const past = Array.from({ length: 10 }, (_, i) => buildDay(p, addDays(MON, i), content));
    const q = applySettings(applySettings(p, { skills: { at: today, weak: ["reading", "grammar"], strong: [] } }, today), { adapt: false }, addDays(today, 5));
    expect(Array.from({ length: 10 }, (_, i) => buildDay(q, addDays(MON, i), content))).toEqual(past);
    expect(adaptationFor(q, addDays(today, 2), content).mult.read).toBeGreaterThan(1);
    expect(adaptationFor(q, addDays(today, 6), content).mult).toEqual({});
  });

  it("keeps manual edits and soft returns", () => {
    const p = base({ skills: { at: MON, weak: ["listening"], strong: [] } });
    const own = { date: addDays(MON, 2), kind: "light" as const, topicId: "", items: [{ activityId: "custom-x", minutes: 10, title: "mine" }] };
    expect(buildDay({ ...p, overrides: { [own.date]: own } }, own.date, content, {})).toEqual(own);
    const soft = buildDay(p, addDays(MON, 9), content, {});
    expect(soft.soft).toBe(true);
    expect(soft.items.length).toBeGreaterThan(0);
  });

  it("scaleBudget rounds to 5 and keeps a floor", () => {
    expect(scaleBudget(45, 1)).toBe(45);
    expect(scaleBudget(45, 0.7)).toBe(30);
    expect(scaleBudget(15, 0.7)).toBe(10);
    expect(scaleBudget(10, 0.7)).toBe(10);
  });
});
