import { dayPlan, expect, markAll, skipOnboarding, test } from "./fixtures";

test("a direct link to #calendar opens the calendar", async ({ page }) => {
  await skipOnboarding(page);
  await page.goto("./#calendar");
  await expect(page.getByTestId("screen-calendar")).toBeVisible();
  await expect(page.getByTestId("nav-calendar")).toHaveAttribute("aria-current", "page");
});

test.describe("first visit, before the service worker", () => {
  test.use({ serviceWorkers: "block" });

  test("Pages 404 page sends a deep link back to the app with its hash", async ({ page }) => {
  // GitHub Pages answers an unknown path such as /english-daily/calendar with 404.html
  // (later visits never see it: the service worker answers navigations itself)
  await page.goto("./#start");
  await page.getByTestId("ob-skip").click();
  await page.goto("./404.html#calendar");
  await expect(page).toHaveURL(new URL("./#calendar", test.info().project.use.baseURL).href);
  await expect(page.getByTestId("screen-calendar")).toBeVisible();
  });
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("the interface works without animations", async ({ page }) => {
    await page.goto("./#start");
    await page.getByTestId("ob-next").click();
    await page.getByTestId("goal-fun").click();
    await page.getByTestId("ob-next").click();
    await expect(page.getByTestId("onboarding")).toHaveAttribute("data-step", "level");
    await page.getByTestId("ob-skip").click();
    await markAll(dayPlan(page));
    await expect(page.getByTestId("day-done")).toBeVisible();
    await expect(page.getByTestId("streak")).toHaveAttribute("data-count", "1");
    // nothing keeps running: every animation is cut to ~1 ms
    await expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length)).toBe(0);
  });
});

test("after the first visit the app opens offline", async ({ page, context, browserName }) => {
  test.skip(browserName === "webkit", "Playwright's WebKit does not run service workers reliably offline");
  await skipOnboarding(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId("screen-today")).toBeVisible();
  await expect(dayPlan(page).getByTestId("task").first()).toBeVisible();
  await context.setOffline(false);
});
