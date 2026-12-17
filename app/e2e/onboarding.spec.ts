import { dayPlan, expect, plannedMinutes, stored, test, TODAY } from "./fixtures";

test("full onboarding: every step, the plan follows the choices", async ({ page }) => {
  await page.goto("./#start");
  const ob = page.getByTestId("onboarding");
  const next = page.getByTestId("ob-next");

  // 1. language
  await expect(ob).toHaveAttribute("data-step", "lang");
  await page.getByTestId("lang-ru").click();
  await expect(page.getByTestId("lang-ru")).toHaveAttribute("aria-pressed", "true");
  await next.click();

  // 2. goals: nothing chosen yet → «Дальше» is off
  await expect(ob).toHaveAttribute("data-step", "goals");
  await expect(next).toBeDisabled();
  await page.getByTestId("goal-work-it").click();
  await page.getByTestId("goal-travel").click();
  await expect(next).toBeEnabled();
  await next.click();

  // 3. level by hand, then the target
  await expect(ob).toHaveAttribute("data-step", "level");
  await expect(next).toBeDisabled();
  await page.getByTestId("level-mode-self").click();
  await page.getByTestId("level-B1").click();
  await page.getByTestId("target-C1").click();
  await expect(page.getByTestId("target-C1")).toHaveAttribute("aria-pressed", "true");
  await next.click();

  // 4. time: 15 minutes, weekdays only (the weekend style question goes away)
  await expect(ob).toHaveAttribute("data-step", "time");
  await page.getByTestId("minutes-15").click();
  await expect(page.getByTestId("weekend-light")).toBeVisible();
  await page.getByTestId("dow-6").click();
  await page.getByTestId("dow-0").click();
  await expect(page.getByTestId("dow-6")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("weekend-light")).toBeHidden();
  await next.click();

  // 5. interests: the goals preselected their topics
  await expect(ob).toHaveAttribute("data-step", "interests");
  await expect(page.getByTestId("interest-work-it")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("interest-travel")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("tool-podcasts").click();
  await next.click();

  // 6. start: today by default
  await expect(ob).toHaveAttribute("data-step", "start");
  await expect(page.getByTestId("start-today")).toHaveAttribute("aria-pressed", "true");
  await next.click();

  // 7. first week: 7 days, 15 min on study days, nothing on Saturday and Sunday
  await expect(ob).toHaveAttribute("data-step", "preview");
  const days = page.getByTestId("preview-day");
  await expect(days).toHaveCount(7);
  await expect(days.first()).toHaveAttribute("data-date", TODAY);
  await expect(days.first()).toHaveAttribute("data-minutes", "15");
  await expect(page.locator('[data-testid="preview-day"][data-date="2026-12-19"]')).toHaveAttribute("data-minutes", "0");
  await expect(page.locator('[data-testid="preview-day"][data-date="2026-12-20"]')).toHaveAttribute("data-minutes", "0");
  await page.getByTestId("ob-finish").click();

  // Today: the plan adds up to the chosen 15 minutes
  await expect(page.getByTestId("screen-today")).toBeVisible();
  const plan = dayPlan(page);
  await expect(plan.getByTestId("task").first()).toBeVisible();
  expect(await plannedMinutes(plan)).toBe(15);

  const { profile } = await stored(page);
  expect(profile).toMatchObject({
    uiLang: "ru", goals: ["work-it", "travel"], level: "B1", targetLevel: "C1",
    minutesPerDay: 15, schedule: [1, 2, 3, 4, 5], startDate: TODAY, tools: ["podcasts"],
  });
  expect(profile.interests).toEqual(expect.arrayContaining(["work-it", "tech", "travel"]));
});

test("«Пропустить» gives the recommended plan", async ({ page }) => {
  await page.goto("./#start");
  await page.getByTestId("ob-skip").click();
  await expect(page.getByTestId("screen-today")).toBeVisible();
  const plan = dayPlan(page);
  await expect(plan.getByTestId("task").first()).toBeVisible();
  expect(await plannedMinutes(plan)).toBe(30);
  const { profile } = await stored(page);
  expect(profile).toMatchObject({ minutesPerDay: 30, level: "A2", targetLevel: "B1", startDate: TODAY });
});

test("placement test: answer to the end, the result becomes the level", async ({ page }) => {
  await page.goto("./#start");
  await page.getByTestId("ob-next").click();
  await page.getByTestId("goal-speaking").click();
  await page.getByTestId("ob-next").click();
  await page.getByTestId("level-mode-test").click();
  await expect(page.getByTestId("placement")).toBeVisible();

  const result = page.getByTestId("pt-result");
  const answer = page.getByTestId("pt-answer").first();
  for (let i = 0; i < 60; i++) {
    await expect(answer.or(result)).toBeVisible();
    if (await result.isVisible()) break;
    // mix real answers and «Не знаю»: both have to move the test on
    if (i % 4 === 3) await page.getByTestId("pt-dont-know").click();
    else await answer.click();
  }
  await expect(result).toBeVisible();
  const level = await result.getAttribute("data-level");
  expect(level).toMatch(/^(A1|A2|B1|B2|C1)$/);

  await page.getByTestId("pt-accept").click();
  await expect(page.getByTestId("level-mode-test")).toContainText(level!);
  for (const step of ["time", "interests", "start", "preview"]) {
    await page.getByTestId("ob-next").click();
    await expect(page.getByTestId("onboarding")).toHaveAttribute("data-step", step);
  }
  await page.getByTestId("ob-finish").click();
  await expect(page.getByTestId("screen-today")).toBeVisible();
  expect((await stored(page)).profile.level).toBe(level);
});
