import { test as base, expect, type BrowserContext, type Locator, type Page } from "@playwright/test";

/**
 * Every test runs on a pinned date, so plans (which depend on the weekday and the
 * profile's start) are the same on any machine and on any day the CI runs.
 * 2026-12-16 is a Wednesday: a study day in every schedule the tests use.
 */
export const TODAY = "2026-12-16";

/** Noon UTC of a date (the config pins the browser to UTC): no midnight edge cases. */
export const at = (day: string) => new Date(`${day}T12:00:00Z`);

/**
 * Silent speech: on macOS speechSynthesis speaks through the system voice even headless.
 * speak() fires onstart/onend at once and records the text in window.__spoken, so a test
 * can still check that something was read aloud.
 */
export async function muteSpeech(context: BrowserContext) {
  await context.addInitScript(() => {
    const w = window as unknown as { __spoken: string[] };
    w.__spoken = [];
    const fake = {
      speaking: false, pending: false, paused: false, onvoiceschanged: null,
      speak(u: SpeechSynthesisUtterance) {
        w.__spoken.push(u.text);
        setTimeout(() => {
          u.onstart?.(new Event("start") as SpeechSynthesisEvent);
          u.onend?.(new Event("end") as SpeechSynthesisEvent);
        }, 0);
      },
      cancel() {}, pause() {}, resume() {},
      getVoices: () => [],
      addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true,
    };
    Object.defineProperty(window, "speechSynthesis", { value: fake, configurable: true });
  });
}

export const test = base.extend({
  context: async ({ context }, use) => {
    await muteSpeech(context);
    await use(context);
  },
  page: async ({ page }, use) => {
    await page.clock.setFixedTime(at(TODAY));
    // «Новая станция» and other awards pop up over the screen when earned: accept them and go on
    await page.addLocatorHandler(page.getByTestId("award-ok"), (ok) => ok.click());
    await use(page);
  },
});
export { expect };

export type View = "today" | "phrases" | "calendar" | "plan" | "settings";

/** The plan block of one day (Today screen, or the day sheet in the calendar). */
export const dayPlan = (scope: Page | Locator, day = TODAY) => scope.locator(`[data-testid="day-plan"][data-date="${day}"]`);

/** Sum of the planned minutes of the tasks inside `plan`. */
export async function plannedMinutes(plan: Locator): Promise<number> {
  const values = await plan.getByTestId("task").evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-minutes"))));
  return values.reduce((s, n) => s + n, 0);
}

export async function taskIds(plan: Locator): Promise<string[]> {
  return plan.getByTestId("task").evaluateAll((els) => els.map((e) => e.getAttribute("data-id") ?? ""));
}

/** First run with «Пропустить»: the recommended profile (30 min, every day, light weekends). */
export async function skipOnboarding(page: Page, day = TODAY) {
  await page.goto("./#start");
  await page.getByTestId("ob-skip").click();
  await expect(page.getByTestId("screen-today")).toBeVisible();
  await expect(dayPlan(page, day).getByTestId("task").first()).toBeVisible();
}

/** Ticks every task of the day. */
export async function markAll(plan: Locator) {
  const boxes = plan.getByTestId("task").getByRole("checkbox");
  const n = await boxes.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) await boxes.nth(i).check();
}

/** Opens a screen through its tab / header link, as a user would. */
export async function open(page: Page, view: View) {
  await page.getByTestId(`nav-${view}`).click();
  await expect(page.getByTestId(`screen-${view}`)).toBeVisible();
}

/** What the app keeps in localStorage. */
export async function stored(page: Page) {
  return page.evaluate(() => ({
    profile: JSON.parse(localStorage.getItem("english-daily:profile") ?? "null"),
    history: JSON.parse(localStorage.getItem("english-daily:history") ?? "null"),
    phrases: JSON.parse(localStorage.getItem("english-daily:phrases") ?? "null"),
  }));
}
