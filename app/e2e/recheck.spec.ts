import { dayPlan, expect, stored, test, TODAY } from "./fixtures";

// A profile that started in October and has had no level check since: the monthly offer is due.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem("english-daily:profile")) return;
    // the weekly report of the first open of a week is not what this test is about
    localStorage.setItem("english-daily:week-seen", JSON.stringify("2026-12-14"));
    localStorage.setItem("english-daily:profile", JSON.stringify({
      version: 1, id: "e2e-recheck", uiLang: "en", level: "B1", targetLevel: "B2", goals: ["speaking"], interests: [],
      minutesPerDay: 30, schedule: [0, 1, 2, 3, 4, 5, 6], weekendStyle: "same", startDate: "2026-10-01", tools: [],
      adaptSince: "2026-10-01",
    }));
    // practised yesterday: a soft-return day would hold the offer back and show the plan alone
    localStorage.setItem("english-daily:history", JSON.stringify({ "2026-12-15": { done: { x: true }, minutes: 10, phrases: "" } }));
  });
});

test("monthly level check: later, then the short test; the level stays the learner's choice", async ({ page }) => {
  await page.goto("./#today");
  await expect(dayPlan(page).getByTestId("task").first()).toBeVisible();

  // not intrusive: a card, and «Later» puts it off for a week
  await expect(page.getByTestId("recheck-offer")).toBeVisible();
  await page.getByTestId("recheck-later").click();
  await expect(page.getByTestId("recheck-offer")).toBeHidden();
  expect((await stored(page)).profile.recheck.snooze).toBe("2026-12-23");
  await page.reload();
  await expect(dayPlan(page).getByTestId("task").first()).toBeVisible();
  await expect(page.getByTestId("recheck-offer")).toBeHidden();

  // the test itself: 10–12 questions around B1; «I don't know» all the way down
  await page.goto("./#recheck");
  await page.getByTestId("recheck-go").click();
  await expect(page.getByTestId("placement")).toBeVisible();
  const result = page.getByTestId("recheck-result");
  let asked = 0;
  const dontKnow = page.getByTestId("pt-dont-know");
  for (;;) {
    await expect(dontKnow.or(result)).toBeVisible();
    if (await result.isVisible()) break;
    await dontKnow.click();
    asked++;
    expect(asked).toBeLessThanOrEqual(12);
  }
  expect(asked).toBeGreaterThanOrEqual(10);

  // a lower result is told calmly and proposes; the level does not move on its own
  await expect(result).toHaveAttribute("data-verdict", "down");
  const s = (await stored(page)).profile;
  expect(s.level).toBe("B1");
  expect(s.recheck.last).toBe(TODAY);
  expect(s.skills.at).toBe(TODAY);
  await page.getByTestId("recheck-keep").click();
  await expect(page.getByTestId("screen-today")).toBeVisible();
  await expect(page.getByTestId("recheck-offer")).toBeHidden();
  expect((await stored(page)).profile.level).toBe("B1");
});
