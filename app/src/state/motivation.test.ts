import { describe, expect, it } from "vitest";
import type { Achievement, AchievementId } from "../engine";
import { settleAwards } from "./motivation";

const ach = (id: AchievementId, earned: boolean): Achievement => ({ id, earned, progress: [earned ? 1 : 0, 1] });

describe("settleAwards", () => {
  const today = "2027-02-10";

  it("dates a placement station from an old test without celebrating it", () => {
    const r = settleAwards([ach("placement", true)], {}, today, "2027-01-20");
    expect(r.dates).toEqual({ placement: "2027-01-20" });
    expect(r.fresh).toEqual([]);
  });

  it("celebrates a placement station earned by a test taken today", () => {
    const r = settleAwards([ach("placement", true)], {}, today, today);
    expect(r.dates).toEqual({ placement: today });
    expect(r.fresh).toEqual(["placement"]);
  });

  it("falls back to today when the test day is unknown", () => {
    const r = settleAwards([ach("placement", true)], {}, today, undefined);
    expect(r.dates).toEqual({ placement: today });
    expect(r.fresh).toEqual(["placement"]);
  });

  it("keeps the date of an award already stored and skips locked ones", () => {
    const r = settleAwards([ach("placement", true), ach("first-day", false)], { placement: "2027-01-20" }, today, "2027-01-20");
    expect(r.dates).toEqual({ placement: "2027-01-20" });
    expect(r.fresh).toEqual([]);
  });

  it("celebrates other new awards as before", () => {
    const r = settleAwards([ach("first-day", true)], {}, today, "2027-01-20");
    expect(r.dates).toEqual({ "first-day": today });
    expect(r.fresh).toEqual(["first-day"]);
  });
});
