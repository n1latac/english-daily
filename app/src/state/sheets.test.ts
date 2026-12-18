import { beforeEach, describe, expect, it } from "vitest";
import { addPending, nextSheet, SHEET_ORDER, sheetOpen } from "./sheets";

describe("one sheet per open", () => {
  beforeEach(() => sheetOpen.reset());

  it("picks the first due sheet by priority: the report before an award", () => {
    expect(SHEET_ORDER).toEqual(["report", "award"]);
    expect(nextSheet(["award", "report"], false)).toBe("report");
    expect(nextSheet(["award"], false)).toBe("award");
    expect(nextSheet([], false)).toBeNull();
  });

  it("shows nothing more once this open had a sheet", () => {
    expect(nextSheet(["report", "award"], true)).toBeNull();
    sheetOpen.take("report");
    expect(nextSheet(["award"], sheetOpen.get() !== null)).toBeNull();
    sheetOpen.reset();
    expect(nextSheet(["award"], sheetOpen.get() !== null)).toBe("award");
  });

  it("keeps waiting awards in order, each once", () => {
    expect(addPending([], ["first-day"])).toEqual(["first-day"]);
    expect(addPending(["first-day"], ["clean-week", "first-day"])).toEqual(["first-day", "clean-week"]);
  });
});
