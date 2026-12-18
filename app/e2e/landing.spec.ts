import { expect, skipOnboarding, test } from "./fixtures";

test("a new visitor sees the landing; «Составить мой план» opens the onboarding", async ({ page }) => {
  await page.goto("./");
  const landing = page.getByTestId("landing");
  await expect(landing).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Английский");
  await expect(page).toHaveTitle(/бесплатный план английского/);
  await expect(page.getByTestId("onboarding")).toHaveCount(0);

  await page.getByTestId("landing-cta").first().click();
  await expect(page).toHaveURL(/#start$/);
  await expect(page.getByTestId("onboarding")).toHaveAttribute("data-step", "goals");
  await expect(landing).toHaveCount(0);
  // back in history: the landing again
  await page.goBack();
  await expect(page.getByTestId("landing")).toBeVisible();
});

test("the live demo counts the day", async ({ page }) => {
  await page.goto("./");
  const demo = page.getByTestId("ln-demo");
  await demo.scrollIntoViewIfNeeded();
  for (const box of await demo.getByTestId("ln-demo-task").all()) await box.check({ force: true });
  await expect(demo).toContainText("День засчитан!");
  await expect(demo).toContainText("7 дней подряд");
});

test("English landing at /en/, and the onboarding starts in English", async ({ page }) => {
  await page.goto("./en/");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("English");
  await page.getByTestId("landing-cta").first().click();
  await expect(page.getByTestId("onboarding")).toBeVisible();
  // the language was chosen by the address: no language step, the header switch shows it
  await expect(page.getByTestId("onboarding")).toHaveAttribute("data-step", "goals");
  await expect(page.getByTestId("ob-lang-en")).toHaveAttribute("aria-pressed", "true");
});

test("privacy page from the landing", async ({ page }) => {
  await page.goto("./");
  await page.getByTestId("privacy-link").click();
  await expect(page.getByTestId("privacy")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Конфиденциальность");
});

test("a visitor with a profile goes straight to Today; the landing is in settings", async ({ page }) => {
  await skipOnboarding(page);
  await page.goto("./");
  await expect(page.getByTestId("screen-today")).toBeVisible();
  await expect(page.getByTestId("landing")).toHaveCount(0);
  await page.getByTestId("nav-settings").click();
  await page.getByTestId("about-link").click();
  await expect(page.getByTestId("landing")).toBeVisible();
  await page.getByTestId("landing-open").first().click();
  await expect(page.getByTestId("screen-today")).toBeVisible();
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false, serviceWorkers: "block" });

  test("the prerendered landing is in the HTML, with meta for search and previews", async ({ page }) => {
    for (const [path, lang, h1] of [["./", "ru", "Английский"], ["./uk/", "uk", "Англійська"], ["./en/", "en", "English"]]) {
      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await expect(page.getByRole("heading", { level: 1 })).toContainText(h1);
      await expect(page.locator('link[rel="alternate"][hreflang]')).toHaveCount(4);
      await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /.{60,}/);
      const ld = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent())!);
      expect(ld).toMatchObject({ "@type": "WebApplication", inLanguage: lang, offers: { price: "0" } });
    }
  });
});
