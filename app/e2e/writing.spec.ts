import { expect, skipOnboarding, stored, test, TODAY } from "./fixtures";

const TEXT = "I has a apple. She goes home.";

test("writing check: consent, LanguageTool (mocked), apply a fix, draft survives a reload", async ({ page }) => {
  let calls = 0;
  await page.route("https://api.languagetool.org/v2/check", async (route) => {
    calls++;
    const req = route.request();
    expect(Object.keys(req.headers()).join()).not.toMatch(/x-api-key|authorization/i); // no key goes to LanguageTool
    await route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify({ matches: [
        { message: "Use «have» with «I».", offset: 2, length: 3, replacements: [{ value: "have" }], rule: { category: { id: "GRAMMAR" }, issueType: "grammar" } },
        { message: "Use «an» before a vowel.", offset: 6, length: 1, replacements: [{ value: "an" }], rule: { category: { id: "GRAMMAR" }, issueType: "grammar" } },
      ] }),
    });
  });
  await skipOnboarding(page);
  await page.getByTestId("write-link").click();
  await expect(page.getByTestId("screen-write")).toBeVisible();

  await page.getByTestId("wr-text").fill(TEXT);
  await expect(page.getByTestId("wr-count")).toHaveAttribute("data-words", "7");
  await page.getByTestId("wr-check").click();

  // one-time consent first: nothing is sent before «agree»
  await expect(page.getByTestId("wr-consent")).toBeVisible();
  expect(calls).toBe(0);
  await page.getByTestId("wr-consent-yes").click();

  await expect(page.getByTestId("wr-issue")).toHaveCount(2);
  expect(calls).toBe(1);
  await page.getByTestId("wr-issue").first().click();
  await expect(page.getByTestId("wr-issue-card")).toContainText("Use «have»");
  await page.getByTestId("wr-apply").click();
  await expect(page.getByTestId("wr-issue")).toHaveCount(1);
  await expect(page.getByTestId("wr-marked")).toContainText("I have a apple.");

  // the text is saved in the day's record, with the result
  await expect.poll(async () => {
    return (await stored(page)).history?.[TODAY]?.writing?.text;
  }).toContain("I have a apple.");

  await page.reload();
  await expect(page.getByTestId("wr-issue")).toHaveCount(1);
  // no second consent, and the offline draft is not lost
  await page.context().setOffline(true);
  await page.getByTestId("wr-edit").click();
  await page.getByTestId("wr-check").click();
  await expect(page.getByTestId("wr-error")).toBeVisible();
  await expect(page.getByTestId("wr-text")).toHaveValue(/I have a apple/);
  await page.context().setOffline(false);
});
