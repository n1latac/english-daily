import { readFile } from "node:fs/promises";
import { at, dayPlan, muteSpeech, expect, markAll, open, plannedMinutes, skipOnboarding, stored, taskIds, test, TODAY } from "./fixtures";

const YESTERDAY = "2026-12-15";

test("minutes in Settings change the plan from today, past days stay", async ({ page }) => {
  // start yesterday with the recommended 30 min and do the whole day (a missed day would
  // bring a lighter «soft return» plan today), then come back today
  await page.clock.setFixedTime(at(YESTERDAY));
  await skipOnboarding(page, YESTERDAY);
  await markAll(dayPlan(page, YESTERDAY));
  await page.clock.setFixedTime(at(TODAY));
  await page.reload();
  await expect(dayPlan(page).getByTestId("task").first()).toBeVisible();
  expect(await plannedMinutes(dayPlan(page))).toBe(30);

  const pastPlan = async () => {
    await open(page, "calendar");
    await page.locator(`[data-date="${YESTERDAY}"]`).click();
    const plan = dayPlan(page.getByRole("dialog"), YESTERDAY);
    await expect(plan.getByTestId("task").first()).toBeVisible();
    const res = { ids: await taskIds(plan), minutes: await plannedMinutes(plan) };
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    return res;
  };
  const before = await pastPlan();
  expect(before.minutes).toBe(30);

  await open(page, "settings");
  await page.getByTestId("minutes-15").click();
  await expect(page.getByTestId("minutes-15")).toHaveAttribute("aria-pressed", "true");

  await open(page, "today");
  await expect(dayPlan(page).getByTestId("task").first()).toBeVisible();
  expect(await plannedMinutes(dayPlan(page))).toBe(15);
  expect(await pastPlan()).toEqual(before);

  await page.reload();
  await expect(page.getByTestId("screen-calendar")).toBeVisible();
  expect(await pastPlan()).toEqual(before);
});

test("export to a file, then import it into a fresh browser", async ({ page }) => {
  await skipOnboarding(page);
  await markAll(dayPlan(page));
  await expect(page.getByTestId("streak")).toHaveAttribute("data-count", "1");
  const original = await stored(page);

  await open(page, "settings");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export").click()]);
  expect(download.suggestedFilename()).toMatch(/\.json$/);
  const file = await download.path();
  expect(JSON.parse(await readFile(file, "utf8"))).toBeTruthy();

  // a fresh browser: nothing stored, a new profile from «Пропустить»
  await page.evaluate(() => localStorage.clear());
  await page.goto("about:blank"); // ./#start from #settings would only change the hash, not reload
  await skipOnboarding(page);
  await expect(page.getByTestId("streak")).toHaveAttribute("data-count", "0");

  await open(page, "settings");
  await page.getByTestId("import-file").setInputFiles(file);
  const sheet = page.getByRole("dialog");
  await sheet.getByTestId("import-mode-replace").click();
  await sheet.getByTestId("import-confirm").click();

  // the app reloads on #today with the restored data
  await expect(page).toHaveURL(/#today$/);
  await expect(page.getByTestId("streak")).toHaveAttribute("data-count", "1");
  await expect(page.getByTestId("day-done")).toBeVisible();
  const restored = await stored(page);
  expect(restored.profile.id).toBe(original.profile.id);
  expect(restored.history[TODAY].done).toEqual(original.history[TODAY].done);
});

test("interface language switches and is kept", async ({ page }) => {
  await skipOnboarding(page);
  await expect(page.getByTestId("nav-today")).toHaveText("Сегодня");
  await open(page, "settings");
  await page.getByTestId("lang-en").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByTestId("nav-today")).toHaveText("Today");
  await page.reload();
  await expect(page.getByTestId("nav-today")).toHaveText("Today");
  await page.getByTestId("lang-uk").click();
  await expect(page.getByTestId("nav-today")).toHaveText("Сьогодні");
});

test("theme switches and is kept after a reload", async ({ page }) => {
  await skipOnboarding(page);
  const html = page.locator("html");
  const first = await html.evaluate((el) => el.dataset.theme ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  const other = first === "dark" ? "light" : "dark";
  await page.getByTestId("theme-toggle").click();
  await expect(html).toHaveAttribute("data-theme", other);
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", other);
  await page.getByTestId("theme-toggle").click();
  await expect(html).toHaveAttribute("data-theme", first);
});

test("a «Поделиться» link opens the progress page in a browser without a profile", async ({ page, browser }) => {
  await skipOnboarding(page);
  await markAll(dayPlan(page));
  await open(page, "settings");
  await page.getByTestId("share-button").click();
  const link = page.getByTestId("share-link");
  await expect(link).toBeVisible();
  const url = await link.getAttribute("href");
  expect(url).toMatch(/#\/p\//);

  const other = await browser.newContext({ locale: "ru-RU", timezoneId: "UTC" });
  await muteSpeech(other);
  try {
    const fresh = await other.newPage();
    await fresh.goto(url!);
    await expect(fresh.getByTestId("progress-page")).toBeVisible();
    await expect(fresh.getByTestId("onboarding")).toHaveCount(0);
    // nothing was written: the viewer still has no profile
    expect(await fresh.evaluate(() => localStorage.getItem("english-daily:profile"))).toBeNull();
  } finally {
    await other.close();
  }
});
