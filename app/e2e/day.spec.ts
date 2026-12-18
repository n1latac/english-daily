import { dayPlan, expect, markAll, open, skipOnboarding, taskIds, test, TODAY } from "./fixtures";

test("marking every task completes the day: streak 1, the calendar shows it", async ({ page }) => {
  await skipOnboarding(page);
  const plan = dayPlan(page);
  await expect(page.getByTestId("streak")).toHaveAttribute("data-count", "0");
  await expect(page.getByTestId("day-done")).toBeHidden();

  await markAll(plan);
  await expect(plan).toHaveAttribute("data-status", "full");
  await expect(page.getByTestId("day-done")).toBeVisible();
  await expect(page.getByTestId("streak")).toHaveAttribute("data-count", "1");

  await page.reload();
  await expect(page.getByTestId("streak")).toHaveAttribute("data-count", "1");

  await open(page, "calendar");
  const cell = page.locator(`[data-date="${TODAY}"]`);
  await expect(cell).toHaveAttribute("data-status", "full");
  await cell.click();
  const sheet = page.getByRole("dialog");
  const boxes = dayPlan(sheet).getByTestId("task").getByRole("checkbox");
  await expect(boxes.first()).toBeChecked();
  for (const box of await boxes.all()) await expect(box).toBeChecked();
});

test("editing a day: replace a task, then mark the day as sick", async ({ page }) => {
  await skipOnboarding(page);
  const plan = dayPlan(page);
  const before = await taskIds(plan);

  await page.getByTestId("day-edit").click();
  await plan.getByTestId("task-replace").first().click();
  const pick = plan.getByTestId("picker-item").first();
  const replacement = await pick.getAttribute("data-id");
  expect(replacement).toBeTruthy();
  expect(before).not.toContain(replacement);
  await pick.click();

  await expect(plan.locator(`[data-testid="task"][data-id="${replacement}"]`)).toBeVisible();
  await expect(plan.locator(`[data-testid="task"][data-id="${before[0]}"]`)).toHaveCount(0);
  expect(await taskIds(plan)).toHaveLength(before.length);

  // «Болезнь»: the day is off, not a miss
  await page.getByTestId("day-sick").click();
  await expect(page.getByTestId("day-excused")).toHaveAttribute("data-reason", "sick");
  await expect(plan.getByTestId("task")).toHaveCount(0);

  await open(page, "calendar");
  await expect(page.locator(`[data-date="${TODAY}"]`)).toHaveAttribute("data-status", "off");
});

test("a phrase of the day becomes a card that can be graded", async ({ page }) => {
  await skipOnboarding(page);
  await page.getByTestId("day-phrases").fill("to get the hang of it");

  await open(page, "phrases");
  const card = page.getByTestId("phrase-card");
  await expect(card).toContainText("to get the hang of it");
  await page.getByTestId("card-show").click();
  await page.getByTestId("grade-3").click();
  await expect(page.getByTestId("phrases-done")).toBeVisible();

  // the answer is saved: after a reload the card is not due again today
  await page.reload();
  await expect(page.getByTestId("phrases-done")).toBeVisible();
});

test("speech is stubbed: nothing is played, the request is recorded", async ({ page }) => {
  await page.goto("./");
  const spoken = await page.evaluate(() => {
    const u = new SpeechSynthesisUtterance("hello");
    let ended = false;
    u.onend = () => { ended = true; };
    speechSynthesis.speak(u);
    return new Promise<[string[], boolean]>((r) => setTimeout(() => r([(window as unknown as { __spoken: string[] }).__spoken, ended]), 50));
  });
  expect(spoken).toEqual([["hello"], true]);
});

test("the review hints match the device: keys on a mouse, swipes on a touch screen; grades say when they come back", async ({ page, isMobile }) => {
  await skipOnboarding(page);
  await page.getByTestId("day-phrases").fill("to get the hang of it");
  await open(page, "phrases");
  const hint = page.getByTestId("review-hint");
  await expect(hint).toContainText(isMobile ? "Нажми" : "Пробел");
  await page.getByTestId("card-show").click();
  await expect(page.getByText("Насколько легко вспомнилось?")).toBeVisible();
  await expect(hint).toContainText(isMobile ? "Свайп" : "Клавиши 1–4");
  await expect(page.getByTestId("grade-3")).toHaveAttribute("aria-label", "Хорошо, повтор через 2 дня");
  await expect(page.locator(".grade kbd")).toHaveCount(isMobile ? 0 : 4);

  // another mode: the card is back on its front, nothing answered
  await page.locator(".ph-settings summary").click();
  await page.getByRole("button", { name: /Перевод → английский вслух/ }).click();
  await expect(page.getByTestId("grade-3")).toHaveCount(0);
  await expect(page.getByTestId("card-show")).toBeVisible();
});
