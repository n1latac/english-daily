// Account and sync (P2-2) against a fake Supabase: every request to the project is answered by
// page.route, nothing goes to the network.
import type { Page, Request } from "@playwright/test";
import { at, dayPlan, expect, open, skipOnboarding, stored, test, TODAY } from "./fixtures";

const SUPABASE = "https://crrtlvzrtfxsnejbbftv.supabase.co";
const USER = "11111111-2222-3333-4444-555555555555";
const CLAUDE_KEY = "sk-ant-api03-E2E-TEST-KEY-NEVER-SYNCED-000000";

const b64 = (x: object) => Buffer.from(JSON.stringify(x)).toString("base64url");
/** An unsigned JWT that supabase-js can read (it does not check the signature on the client). */
const jwt = () => [b64({ alg: "HS256", typ: "JWT" }), b64({
  sub: USER, email: "learner@example.com", role: "authenticated", aud: "authenticated",
  exp: Math.floor(at(TODAY).getTime() / 1000) + 3600, iat: Math.floor(at(TODAY).getTime() / 1000),
}), "sig"].join(".");

interface Fake { otp: Record<string, unknown>[]; verify: Record<string, unknown>[]; upserts: Record<string, Record<string, unknown>[]>; logout: number; otpStatus?: number }
const CODE = "482913";
const userJson = { id: USER, email: "learner@example.com", aud: "authenticated", role: "authenticated", app_metadata: { provider: "email" }, user_metadata: {}, created_at: "2026-12-01T00:00:00Z" };

async function fakeSupabase(page: Page): Promise<Fake> {
  const fake: Fake = { otp: [], verify: [], upserts: {}, logout: 0 };
  const cloud: Record<string, Record<string, unknown>[]> = {
    profiles: [{ user_id: USER, data: { version: 1, id: "cloud-profile", uiLang: "ru", level: "B1", targetLevel: "B2", goals: [], interests: [], minutesPerDay: 30, schedule: [1, 2, 3, 4, 5], weekendStyle: "off", startDate: "2026-11-01", tools: [] }, updated_at: "2026-12-10T10:00:00Z", server_at: "2026-12-10T10:00:00Z" }],
    days: [{ user_id: USER, day: "2026-12-15", data: { done: { "from-cloud": true }, minutes: 20, updatedAt: "2026-12-15T10:00:00Z" }, updated_at: "2026-12-15T10:00:00Z", server_at: "2026-12-15T10:00:00Z" }],
    cards: [], app_state: [],
  };
  const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route(`${SUPABASE}/**`, async (route, req: Request) => {
    const url = new URL(req.url());
    const path = url.pathname;
    if (path === "/auth/v1/otp") {
      fake.otp.push(req.postDataJSON());
      if (fake.otpStatus === 429) return route.fulfill(json({ code: "over_email_send_rate_limit", msg: "email rate limit exceeded" }, 429));
      return route.fulfill(json({}));
    }
    if (path === "/auth/v1/verify") {
      const body = req.postDataJSON() as { token?: string; type?: string; email?: string };
      fake.verify.push(body);
      if (body.type !== "email" || body.token !== CODE) return route.fulfill(json({ code: "otp_expired", msg: "Token has expired or is invalid" }, 403));
      const now = Math.floor(at(TODAY).getTime() / 1000);
      return route.fulfill(json({ access_token: jwt(), refresh_token: "refresh-1", token_type: "bearer", expires_in: 3600, expires_at: now + 3600, user: userJson }));
    }
    if (path === "/auth/v1/user") return route.fulfill(json(userJson));
    if (path === "/auth/v1/logout") { fake.logout++; return route.fulfill({ status: 204 }); }
    const table = /^\/rest\/v1\/(\w+)$/.exec(path)?.[1];
    if (table && req.method() === "GET") return route.fulfill(json(cloud[table] ?? []));
    if (table && req.method() === "POST") {
      const rows = req.postDataJSON() as Record<string, unknown>[];
      (fake.upserts[table] ??= []).push(...rows);
      return route.fulfill({ status: 201, body: "" });
    }
    return route.fulfill(json({ message: `unexpected ${req.method()} ${path}` }, 500));
  });
  return fake;
}

test("sign in with the code from the email, merge with the cloud, keep the Claude key at home, sign out", async ({ page }) => {
  const fake = await fakeSupabase(page);
  await skipOnboarding(page);
  await dayPlan(page).getByTestId("task").first().getByRole("checkbox").check();
  await page.evaluate((k) => localStorage.setItem("english-daily:claude-key", k), CLAUDE_KEY);
  const localId = (await stored(page)).profile.id as string;

  // Settings hold a short card, the form is on its own page: Google first, then the email, no jargon
  await open(page, "settings");
  const card = page.getByTestId("account");
  await expect(card).toContainText("только на этом устройстве", { timeout: 5000 });
  await expect(card.getByTestId("acc-email")).toHaveCount(0);
  await card.getByTestId("acc-open").click();
  await expect(page.getByTestId("account-page")).toBeVisible();
  await expect(page.getByTestId("acc-back")).toHaveAttribute("href", "#settings");
  const acc = page.getByTestId("account");
  await expect(page.getByTestId("account-page")).toContainText("Аккаунт не обязателен");
  await expect(page.getByTestId("account-page")).not.toContainText(/Supabase|magic|OTP/i);
  const [g, e] = [await acc.getByTestId("acc-google").boundingBox(), await acc.getByTestId("acc-send").boundingBox()];
  expect(g!.y).toBeLessThan(e!.y);
  expect(g!.width).toBeCloseTo(e!.width, 0);
  expect(g!.height).toBeGreaterThanOrEqual(44);
  const line = page.getByTestId("hello-line");
  await expect(line).toHaveAttribute("data-at", "6");

  await acc.getByTestId("acc-email").fill("learner@example.com");
  await acc.getByTestId("acc-send").click();
  await expect(acc.getByTestId("acc-sent")).toContainText("Код отправлен на learner@example.com");
  expect(fake.otp[0]).toMatchObject({ email: "learner@example.com", create_user: true });
  await expect(acc.getByTestId("acc-wait")).toContainText("60");

  // a wrong code: said plainly, the field is cleared for another try
  const code = acc.getByTestId("acc-code");
  await expect(code).toHaveAttribute("autocomplete", "one-time-code");
  await expect(code).toHaveAttribute("inputmode", "numeric");
  await expect(line).toHaveAttribute("data-at", "0");
  await code.pressSequentially("00");
  await expect(line).toHaveAttribute("data-at", "2");
  await code.fill("000000");
  await expect(acc.getByTestId("acc-err")).toContainText("Код не подходит");
  await expect(code).toHaveValue("");
  await expect(line).toHaveAttribute("data-at", "0");

  // the right one, pasted whole: it sends itself
  await code.fill(`${CODE.slice(0, 3)} ${CODE.slice(3)}`);
  await expect(acc.getByTestId("acc-arrived")).toContainText("Ты на маршруте!");
  expect(fake.verify.at(-1)).toMatchObject({ email: "learner@example.com", token: CODE, type: "email" });

  // the cloud holds another learner's profile: the app asks which one stays
  const choice = page.getByTestId("acc-choice");
  await expect(choice).toBeVisible({ timeout: 5000 });
  await choice.getByTestId("acc-choice-local").click();
  await expect(page.getByTestId("sync-status")).toHaveAttribute("data-state", "synced");
  await expect(page.getByTestId("sync-status")).toContainText("Всё сохранено в облаке");

  // the arrival stays until the learner presses the button; the status, sign out and delete are in Settings
  await page.waitForTimeout(4000);
  await expect(page.getByTestId("acc-arrived")).toBeVisible();
  await page.getByTestId("acc-go").click({ timeout: 7000 });
  await expect(page.getByTestId("screen-today")).toBeVisible();
  await open(page, "settings");
  await expect(page.getByTestId("account")).toContainText("learner@example.com");

  // merged: the cloud's day came down, this device's day and profile went up
  await expect.poll(async () => Object.keys((await stored(page)).history ?? {}).sort()).toEqual(["2026-12-15", TODAY]);
  const s = await stored(page);
  expect(s.profile.id).toBe(localId);
  expect(s.history["2026-12-15"].done).toEqual({ "from-cloud": true });
  expect(fake.upserts.profiles?.at(-1)).toMatchObject({ user_id: USER, data: { id: localId } });
  expect(fake.upserts.days?.map((r) => r.day)).toContain(TODAY);
  expect(JSON.stringify(fake.upserts)).not.toContain(CLAUDE_KEY);
  expect(await page.evaluate(() => localStorage.getItem("english-daily:claude-key"))).toBe(CLAUDE_KEY);

  // sign out asks first; the data stays on the device
  await page.getByTestId("acc-signout").click();
  await page.getByTestId("acc-signout-yes").click();
  await expect(page.getByTestId("acc-open")).toBeVisible();
  expect(Object.keys((await stored(page)).history)).toContain("2026-12-15");
  expect(await page.evaluate(() => localStorage.getItem("english-daily:auth"))).toBeNull();
});

test("a new device: «Войти» on the landing → email → code → the cloud's progress opens on today", async ({ page }) => {
  await fakeSupabase(page);
  await page.goto("./");
  await page.getByTestId("landing-login").click();
  await expect(page.getByTestId("account-page")).toBeVisible();
  // the keyboard starts from the heading; nothing pops up over Google on a phone
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused({ timeout: 5000 });
  await page.getByTestId("acc-email").focus();
  await page.keyboard.type("learner@example.com");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("acc-code")).toBeFocused({ timeout: 5000 });
  await page.keyboard.type(CODE);
  await page.getByTestId("acc-go").click({ timeout: 7000 });
  await expect(page.getByTestId("screen-today")).toBeVisible();
  await expect.poll(async () => (await stored(page)).profile?.id).toBe("cloud-profile");
});

test("too many emails: a plain message with the wait; the onboarding has a visible way in", async ({ page }) => {
  const fake = await fakeSupabase(page);
  fake.otpStatus = 429;
  await page.goto("./#start");
  await page.getByTestId("ob-signin").click();
  await page.getByTestId("acc-email").fill("learner@example.com");
  await page.getByTestId("acc-send").click();
  await expect(page.getByTestId("acc-err")).toHaveText("Слишком много попыток. Попробуй через 60 мин.");
  await expect(page.getByTestId("acc-email")).toBeVisible();
});

test("an old link from the email still signs in", async ({ page }) => {
  await fakeSupabase(page);
  await skipOnboarding(page);
  await page.goto("about:blank");
  await page.goto(`./#access_token=${jwt()}&expires_in=3600&refresh_token=refresh-1&token_type=bearer&type=magiclink`);
  // the router never sees the tokens: the address becomes #account = the sign-in page
  await expect(page).toHaveURL(/#account$/);
  await expect(page.getByTestId("account-page")).toBeVisible();
  await expect(page.getByTestId("acc-choice")).toBeVisible({ timeout: 5000 });
  await page.getByTestId("acc-choice-remote").click();
  await expect(page.getByTestId("sync-status")).toHaveAttribute("data-state", "synced");
});

test("the Google button leaves for Google through the sign-in server and comes back to the app", async ({ page }) => {
  await fakeSupabase(page);
  await page.route("**/auth/v1/authorize**", (r) => r.fulfill({ contentType: "text/html", body: "<h1>Google</h1>" }));
  await skipOnboarding(page);
  await page.goto("./#account");
  await page.getByTestId("acc-google").click();
  await page.waitForURL(/\/auth\/v1\/authorize/);
  const q = new URL(page.url()).searchParams;
  expect(q.get("provider")).toBe("google");
  expect(q.get("redirect_to")).toContain("/english-daily/");
});

test("back from Google or a link on a slow network: the question about the two profiles still shows", async ({ page }) => {
  await fakeSupabase(page);
  // the section opens while the session is still being checked: no tokens in the tab, no session stored yet
  await page.route("**/auth/v1/user", async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.fallback(); });
  await skipOnboarding(page);
  await page.goto("about:blank");
  await page.goto(`./#access_token=${jwt()}&expires_in=3600&refresh_token=refresh-1&token_type=bearer`);
  await expect(page.getByTestId("account-page")).toBeVisible();
  // the form does not flash while the session is being checked
  await expect(page.getByTestId("acc-email")).toHaveCount(0);
  await page.getByTestId("acc-choice-remote").click({ timeout: 7000 });
  await expect(page.getByTestId("sync-status")).toHaveAttribute("data-state", "synced");
  await page.getByTestId("acc-go").click({ timeout: 7000 });
  await expect(page.getByTestId("screen-today")).toBeVisible();
});

test("back from Google on a new device: the cloud's progress opens on today", async ({ page }) => {
  await fakeSupabase(page);
  await page.goto(`./#access_token=${jwt()}&expires_in=3600&refresh_token=refresh-1&token_type=bearer`);
  await expect(page.getByTestId("acc-arrived")).toBeVisible();
  await page.getByTestId("acc-go").click({ timeout: 7000 });
  await expect(page.getByTestId("screen-today")).toBeVisible();
  expect((await stored(page)).profile?.id).toBe("cloud-profile");
});

test("Google said no or the link is old: the form with a plain message, not an endless wait", async ({ page }) => {
  await fakeSupabase(page);
  await page.goto("./#error=access_denied&error_description=The+user+denied+access");
  await expect(page.getByTestId("acc-note")).toContainText("Вход не завершился");
  await expect(page.getByTestId("acc-google")).toBeVisible();
  await page.goto("about:blank");
  await page.goto("./#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired");
  await expect(page.getByTestId("acc-note")).toContainText("Ссылка из письма устарела");
});

test("already signed in: #account is the account in Settings", async ({ page }) => {
  await fakeSupabase(page);
  await skipOnboarding(page);
  await page.goto("about:blank");
  await page.goto(`./#access_token=${jwt()}&expires_in=3600&refresh_token=refresh-1&token_type=bearer`);
  await page.getByTestId("acc-choice-local").click();
  await page.getByTestId("acc-go").click({ timeout: 7000 });
  await expect(page.getByTestId("screen-today")).toBeVisible();
  await page.goto("./#account");
  await expect(page.getByTestId("screen-settings")).toBeVisible();
  await expect(page.getByTestId("acc-signout")).toBeVisible();
});

test("a phone with the keyboard open: the code field and the first lines stay on screen", async ({ page }) => {
  await fakeSupabase(page);
  await page.setViewportSize({ width: 360, height: 400 });
  await page.goto("./#account");
  await page.getByTestId("acc-email").fill("learner@example.com");
  await expect(page.getByTestId("acc-email")).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("acc-code")).toBeFocused();
  await expect(page.getByTestId("acc-code")).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
