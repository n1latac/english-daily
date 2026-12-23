import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests against the production build, served the way GitHub Pages serves it:
 * from the /english-daily/ sub-folder (BASE_PATH). `npm run e2e` builds first; in CI the build step
 * of the workflow has already made app/dist with the same BASE_PATH.
 *
 * Projects: desktop Chromium and a phone (Pixel 7, also Chromium) by default; desktop WebKit
 * (Safari) on request: E2E_PROJECTS=chromium,mobile,webkit. WebKit is opt-in because Playwright's
 * WebKit is frozen on older macOS and doubles the CI time.
 * Checked on macOS 14 (2026-12-17): the bundled WebKit fails before any test body runs, with
 * "Page.overrideSetting: Unknown setting: PushAPIEnabled" (browserContext.newPage). So WebKit stays
 * off until a run of it is green on a supported OS.
 */
// E2E_PORT: another port when 4173 is taken by someone else's preview (it would be reused and tested instead)
const PORT = Number(process.env.E2E_PORT) || 4173;
// the sub-folder the build was made for (CI passes the Pages one); "/english-daily/" by default
const BASE = `/${(process.env.BASE_PATH ?? "/english-daily/").replace(/^\/+|\/+$/g, "")}/`.replace(/^\/\/$/, "/");
const only = (process.env.E2E_PROJECTS ?? "chromium,mobile").split(",").map((s) => s.trim()).filter(Boolean);

const projects = [
  // --mute-audio: a second guard after the speechSynthesis stub in e2e/fixtures.ts
  { name: "chromium", use: { ...devices["Desktop Chrome"], launchOptions: { args: ["--mute-audio"] } } },
  { name: "mobile", use: { ...devices["Pixel 7"], launchOptions: { args: ["--mute-audio"] } } },
  { name: "webkit", use: { ...devices["Desktop Safari"] } },
].filter((p) => only.includes(p.name));

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  reporter: process.env.CI ? [["github"], ["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}${BASE}`,
    // the app guesses its language from the browser; dates are pinned per test (see e2e/fixtures.ts)
    locale: "ru-RU",
    timezoneId: "UTC",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects,
  webServer: {
    command: `npx vite preview --port ${PORT} --strictPort`,
    env: { BASE_PATH: BASE },
    url: `http://localhost:${PORT}${BASE}`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
