// The AI conversation (P3-1). The server path runs the real Edge Function code in Node against a pretend
// Supabase and Claude (src/talk/testing.ts); the own-key path answers for api.anthropic.com. No network.
import type { Page } from "@playwright/test";
import { claudeAnswer, USER, world, type World } from "../src/talk/testing";
import { at, dayPlan, expect, skipOnboarding, stored, test, TODAY } from "./fixtures";

const KEY = "sk-ant-api03-E2E-TALK-KEY-000000";
const SUPABASE = "https://crrtlvzrtfxsnejbbftv.supabase.co";
const b64 = (x: object) => Buffer.from(JSON.stringify(x)).toString("base64url");
const exp = Math.floor(at(TODAY).getTime() / 1000) + 3600;
const jwt = [b64({ alg: "HS256", typ: "JWT" }), b64({ sub: USER, role: "authenticated", aud: "authenticated", exp }), "sig"].join(".");

/** Our server is on in this browser, answered by the function itself. */
async function server(page: Page, signedIn: boolean, env: Record<string, string | undefined> = {}): Promise<World> {
  const w = world(env);
  w.now = at(TODAY);
  w.auth = (t) => new Response(JSON.stringify(t === jwt ? { id: USER } : {}), { status: t === jwt ? 200 : 401 });
  const user = { id: USER, email: "learner@example.com", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-12-01T00:00:00Z" };
  await page.route(`${SUPABASE}/**`, async (route, req) => {
    const path = new URL(req.url()).pathname;
    if (path === "/functions/v1/talk") {
      const res = await w.handle(new Request(req.url(), { method: req.method(), headers: await req.allHeaders(), body: req.postData() ?? undefined }));
      return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() });
    }
    if (path === "/auth/v1/user") return route.fulfill({ json: user });
    return route.fulfill(req.method() === "GET" ? { json: [] } : { status: 201, body: "" });
  });
  await page.addInitScript(([session]) => {
    localStorage.setItem("english-daily:talk-server", "1");
    if (session) localStorage.setItem("english-daily:auth", session);
  }, [signedIn ? JSON.stringify({ access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: exp, user }) : ""]);
  return w;
}
async function anthropic(page: Page) {
  const seen: { key?: string }[] = [];
  await page.route("https://api.anthropic.com/**", async (route, req) => {
    seen.push({ key: req.headers()["x-api-key"] });
    await route.fulfill({ json: claudeAnswer(req.postDataJSON()) });
  });
  return seen;
}
async function answer(page: Page, text: string, n: number) {
  await page.getByTestId("talk-input").fill(text);
  await page.getByTestId("talk-send").click();
  await expect(page.getByTestId("talk-ai")).toHaveCount(n + 1);
}
const SAID = ["I go to market yesterday with my sister", "I bought very tasty bread fresh and cherries", "I like to cook for my family"];

test("own key: from the task of the day to the review, the deck and a marked task; nothing private is shared", async ({ page }) => {
  const seen = await anthropic(page);
  await skipOnboarding(page);
  await page.evaluate((k) => localStorage.setItem("english-daily:claude-key", k), KEY);
  await page.reload();
  // a day with a speaking task: the first one of the week
  const link = page.getByTestId("talk-open");
  if (!(await link.count())) await page.goto("./#talk"); else await link.first().click();

  await expect(page.getByTestId("talk-own")).toBeVisible();
  await page.getByTestId("talk-scene-smalltalk").click();
  await expect(page.getByTestId("talk-ai")).toHaveCount(1);
  await page.getByTestId("talk-help").click();
  await page.getByTestId("talk-hints").getByRole("button").first().click();
  await expect(page.getByTestId("talk-input")).toHaveValue("I usually go to ");
  await answer(page, SAID[0], 1);

  // a reload in the middle loses nothing
  await page.reload();
  await expect(page.getByTestId("talk-me")).toContainText(SAID[0]);
  await answer(page, SAID[1], 2);
  await answer(page, SAID[2], 3);
  // the newest question is on screen, not under the input
  await expect.poll(async () => {
    const [q, f] = [await page.getByTestId("talk-ai").last().boundingBox(), await page.locator(".tk-foot-stage").boundingBox()];
    return q!.y >= 0 && q!.y + q!.height <= f!.y + 14;
  }).toBe(true);
  await page.getByTestId("talk-finish").click();

  await expect(page.getByTestId("talk-good")).toBeVisible();
  await expect(page.getByTestId("talk-fix")).toHaveCount(2); // the invented quote is dropped
  await expect(page.getByTestId("talk-fix").first()).toContainText("I went to the market yesterday");
  await page.getByTestId("talk-phrase").first().click();
  await expect(page.getByTestId("talk-phrase").first()).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("talk-add-all").click();
  const s = await stored(page);
  expect(JSON.stringify(s.phrases)).toContain("home-made");
  expect(s.history[TODAY].talk).toMatchObject({ texts: 1, counts: { grammar: 3 } });
  // the words of the conversation stay out of everything that syncs or is shared
  expect(JSON.stringify(s)).not.toContain("market yesterday");
  expect(seen.every((x) => x.key === KEY)).toBe(true);
  expect(seen).toHaveLength(5);
  expect(await page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken)).toEqual([]);

  await page.locator(".tk-all summary").click();
  await page.getByTestId("talk-delete").click();
  expect(await page.evaluate(() => localStorage.getItem("english-daily:talk"))).toBeNull();
});

test("a speaking task opens the conversation and is marked by it", async ({ page }) => {
  await anthropic(page);
  await skipOnboarding(page);
  await page.evaluate((k) => localStorage.setItem("english-daily:claude-key", k), KEY);
  // the task of the day is put in by hand: which day has one depends on the plan
  const id = await page.evaluate((day) => {
    const h = JSON.parse(localStorage.getItem("english-daily:history") ?? "{}");
    return Object.keys(h[day]?.done ?? {}).join();
  }, TODAY);
  expect(id).toBe("");
  for (const day of ["2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22"]) {
    await page.clock.setFixedTime(at(day));
    await page.reload();
    await expect(dayPlan(page, day)).toBeVisible();
    if (await page.getByTestId("talk-open").count()) break;
  }
  await page.getByTestId("talk-open").first().click();
  await page.locator('[data-testid^="talk-scene-"]').first().click();
  for (const [i, x] of SAID.entries()) await answer(page, x, i + 1);
  await page.getByTestId("talk-finish").click();
  await expect(page.getByTestId("talk-marked")).toBeVisible();
  await page.getByTestId("talk-today").click();
  await expect(page.getByTestId("talk-open").first()).not.toHaveClass(/has-due/);
});

test("server: a signed-in learner talks to the very end, then meets the daily limit and can use a key", async ({ page }) => {
  const w = await server(page, true, { TALK_PER_DAY: "1" });
  await anthropic(page);
  await skipOnboarding(page);
  await page.goto("./#talk");
  await expect(page.getByTestId("talk-left")).toContainText("1");
  await page.getByTestId("talk-scene-topic").click();
  for (let i = 1; i <= 10; i++) await answer(page, SAID[i % 3], i);
  await expect(page.getByTestId("talk-ended")).toBeVisible(); // the partner has said goodbye
  await page.getByTestId("talk-review").click();
  await expect(page.getByTestId("talk-done")).toBeVisible();
  expect(w.daily).toMatchObject({ calls: 12, failed: 0 });
  expect(w.logs.join()).toBe("");

  await page.getByTestId("talk-new").click();
  const err = page.getByTestId("talk-error");
  await expect(err).toHaveAttribute("data-code", "daily");
  await expect(page.getByTestId("talk-scene-cafe")).toBeDisabled();
  await page.getByTestId("talk-key").fill(KEY);
  await page.getByTestId("talk-key-save").click();
  await page.getByTestId("talk-scene-cafe").click();
  await expect(page.getByTestId("talk-ai")).toHaveCount(1);
  expect(w.daily.calls).toBe(12);
});

test("signed out: sign in or use a key", async ({ page }) => {
  await server(page, false);
  await skipOnboarding(page);
  await page.goto("./#talk");
  await expect(page.getByTestId("talk-gate")).toHaveAttribute("data-free", "true");
  await expect(page.getByTestId("talk-signin")).toHaveAttribute("href", "#account");
  await expect(page.getByTestId("talk-key-form")).toBeVisible();
  await expect(page.getByTestId("talk-scene-topic")).toBeDisabled();
});

test("server trouble: not configured, a failed answer is kept and sent again, offline", async ({ page, context }) => {
  const w = await server(page, true);
  await skipOnboarding(page);
  await page.goto("./#talk");
  await page.getByTestId("talk-scene-cafe").click();
  await expect(page.getByTestId("talk-ai")).toHaveCount(1);
  const good = w.answer;
  w.answer = () => new Response("{}", { status: 529 });
  await page.getByTestId("talk-input").fill(SAID[0]);
  await page.getByTestId("talk-send").click();
  await expect(page.getByTestId("talk-error")).toHaveAttribute("data-code", "busy");
  w.answer = good;
  await page.getByTestId("talk-retry").click();
  await expect(page.getByTestId("talk-ai")).toHaveCount(2);
  await expect(page.getByTestId("talk-me")).toHaveCount(1);

  await context.setOffline(true);
  await page.getByTestId("talk-input").fill(SAID[1]);
  await page.getByTestId("talk-send").click();
  await expect(page.getByTestId("talk-error")).toHaveAttribute("data-code", "offline");
  await context.setOffline(false); // comes back by itself
  await expect(page.getByTestId("talk-ai")).toHaveCount(3);

  w.env.ANTHROPIC_API_KEY = "";
  await page.getByTestId("talk-input").fill(SAID[2]);
  await page.getByTestId("talk-send").click();
  await expect(page.getByTestId("talk-error")).toHaveAttribute("data-code", "setup");
  await expect(page.getByTestId("talk-key-form")).toBeVisible();
});

test("voice: only after a tap and a plain word about where the sound goes; the text is not sent by itself", async ({ page }) => {
  await anthropic(page);
  // never the real microphone: a pretend recogniser that «hears» one phrase
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__mic = 0;
    class Fake {
      onresult?: (e: unknown) => void; onend?: () => void;
      start() { w.__mic = (w.__mic as number) + 1; setTimeout(() => { this.onresult?.({ results: [[{ transcript: "I love fresh bread" }]] }); this.onend?.(); }, 30); }
      stop() {} abort() {}
    }
    w.SpeechRecognition = Fake; w.webkitSpeechRecognition = Fake;
  });
  await skipOnboarding(page);
  await page.evaluate((k) => localStorage.setItem("english-daily:claude-key", k), KEY);
  await page.goto("./#talk");
  await page.getByTestId("talk-scene-free").click();
  await expect(page.getByTestId("talk-ai")).toHaveCount(1);
  await page.getByTestId("talk-mic").click();
  await expect(page.getByTestId("talk-mic-ask")).toContainText("Google");
  expect(await page.evaluate(() => (window as unknown as { __mic: number }).__mic)).toBe(0);
  await page.getByTestId("talk-mic-yes").click();
  await expect(page.getByTestId("talk-input")).toHaveValue("I love fresh bread");
  await expect(page.getByTestId("talk-me")).toHaveCount(0);
});

test("writing check on our server: free for the signed-in, then the daily limit with LanguageTool and a key as ways out", async ({ page, context }) => {
  const w = await server(page, true, { WRITE_PER_DAY: "2" });
  await page.route("https://api.languagetool.org/**", (r) => r.fulfill({ json: { matches: [] } }));
  await skipOnboarding(page);
  await page.goto("./#write");
  await expect(page.getByTestId("wr-prov-proxy")).toHaveAttribute("aria-pressed", "true"); // the default for the signed-in
  await expect(page.getByTestId("wr-left")).toContainText("2");
  await page.getByTestId("wr-text").fill("I has a apple. She goes home.");

  // offline: said plainly, the text stays, nothing is spent
  await context.setOffline(true);
  await page.getByTestId("wr-check").click();
  await expect(page.getByTestId("wr-error")).toBeVisible();
  await context.setOffline(false);

  await page.getByTestId("wr-check").click();
  await expect(page.getByTestId("wr-issue")).toHaveCount(2);
  await expect(page.getByTestId("wr-left")).toContainText("1");
  await page.getByTestId("wr-edit").click();
  await page.getByTestId("wr-check").click();
  await expect(page.getByTestId("wr-wall")).toHaveAttribute("data-code", "daily");
  await expect(page.getByTestId("wr-check")).toBeDisabled();

  await page.getByTestId("wr-to-lt").click();
  await expect(page.getByTestId("wr-wall")).toHaveCount(0);
  await expect(page.getByTestId("wr-prov-languagetool")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("wr-check")).toBeEnabled();

  // not set up yet: a wall, not a broken screen
  w.env.ANTHROPIC_API_KEY = ""; w.env.WRITE_PER_DAY = "9";
  await page.getByTestId("wr-prov-proxy").click();
  await page.reload();
  await expect(page.getByTestId("wr-wall")).toHaveAttribute("data-code", "setup");
});

test("writing check signed out: sign in, or LanguageTool", async ({ page }) => {
  await server(page, false);
  await skipOnboarding(page);
  await page.goto("./#write");
  await expect(page.getByTestId("wr-prov-languagetool")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("wr-prov-proxy").click();
  await expect(page.getByTestId("wr-wall")).toHaveAttribute("data-code", "signin");
  await page.getByTestId("wr-signin").click();
  await expect(page).toHaveURL(/#account/);
});

test("a phone keyboard that covers the page: the input stands above it, the question is seen", async ({ page }) => {
  await server(page, true);
  await page.setViewportSize({ width: 320, height: 568 });
  await skipOnboarding(page);
  await page.goto("./#talk");
  await page.getByTestId("talk-scene-topic").click();
  await expect(page.getByTestId("talk-ai")).toHaveCount(1);
  await answer(page, SAID[0], 1);
  await page.evaluate(() => {
    Object.defineProperty(visualViewport!, "height", { get: () => innerHeight - 240, configurable: true });
    visualViewport!.dispatchEvent(new Event("resize"));
  });
  await expect.poll(async () => {
    const [q, i] = [await page.getByTestId("talk-ai").last().boundingBox(), await page.locator(".tk-input").boundingBox()];
    return i!.y + i!.height <= 568 - 240 && q!.y + q!.height <= i!.y;
  }).toBe(true);
});
