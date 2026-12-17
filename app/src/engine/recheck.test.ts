import { describe, expect, it } from "vitest";
import type { Profile } from "../types";
import { proposed, recheckDue, skillsFrom, verdict } from "./recheck";

const p = (x: Partial<Profile> = {}): Profile => ({
  version: 1, id: "u", uiLang: "en", level: "B1", targetLevel: "B2", goals: ["fun"], interests: [], minutesPerDay: 30,
  schedule: [1, 2, 3, 4, 5], weekendStyle: "same", startDate: "2027-01-04", tools: [], ...x,
});

describe("recheck", () => {
  it("is due about 30 days after the last check, and can be snoozed", () => {
    expect(recheckDue(p(), "2027-02-02")).toBe(false);
    expect(recheckDue(p(), "2027-02-03")).toBe(true);
    expect(recheckDue(p({ placedAt: "2027-01-20" }), "2027-02-03")).toBe(false);
    expect(recheckDue(p({ recheck: { last: "2027-03-01" } }), "2027-03-20")).toBe(false);
    expect(recheckDue(p({ recheck: { last: "2027-01-04", snooze: "2027-02-10" } }), "2027-02-09")).toBe(false);
    expect(recheckDue(p({ recheck: { last: "2027-01-04", snooze: "2027-02-10" } }), "2027-02-10")).toBe(true);
    expect(recheckDue(p({ startDate: "2027-06-01" }), "2027-05-01")).toBe(false);
  });
  it("proposes a change only when sure, one step at a time", () => {
    expect(verdict("B1", { level: "B2", confidence: 0.8 })).toBe("up");
    expect(verdict("B1", { level: "A2", confidence: 0.8 })).toBe("down");
    expect(verdict("B1", { level: "C1", confidence: 0.3 })).toBe("same");
    expect(proposed("B1", { level: "C1", confidence: 0.9 })).toBe("B2");
    expect(proposed("B1", { level: "A1", confidence: 0.9 })).toBe("A2");
    expect(proposed("A1", { level: "A1", confidence: 0.9 })).toBe("A1");
  });
  it("turns a result into skills and keeps the backlog flag", () => {
    expect(skillsFrom({ weakSpots: ["vocab"], strongSpots: [] }, "2027-02-03", { at: "x", weak: [], strong: [], backlog: true }))
      .toEqual({ at: "2027-02-03", weak: ["vocab"], strong: [], backlog: true });
  });
});
