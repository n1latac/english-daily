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

interface Fake { otp: Record<string, unknown>[]; upserts: Record<string, Record<string, unknown>[]>; logout: number }

async function fakeSupabase(page: Page): Promise<Fake> {
  const fake: Fake = { otp: [], upserts: {}, logout: 0 };
  const cloud: Record<string, Record<string, unknown>[]> = {
    profiles: [{ user_id: USER, data: { version: 1, id: "cloud-profile", uiLang: "ru", level: "B1", targetLevel: "B2", goals: [], interests: [], minutesPerDay: 30, schedule: [1, 2, 3, 4, 5], weekendStyle: "off", startDate: "2026-11-01", tools: [] }, updated_at: "2026-12-10T10:00:00Z", server_at: "2026-12-10T10:00:00Z" }],
    days: [{ user_id: USER, day: "2026-12-15", data: { done: { "from-cloud": true }, minutes: 20, updatedAt: "2026-12-15T10:00:00Z" }, updated_at: "2026-12-15T10:00:00Z", server_at: "2026-12-15T10:00:00Z" }],
    cards: [], app_state: [],
  };
  const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route(`${SUPABASE}/**`, async (route, req: Request) => {
    const url = new URL(req.url());
    const path = url.pathname;
    if (path === "/auth/v1/otp") { fake.otp.push(req.postDataJSON()); return route.fulfill(json({})); }
    if (path === "/auth/v1/user") return route.fulfill(json({ id: USER, email: "learner@example.com", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-12-01T00:00:00Z" }));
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

test("sign in by email link, merge with the cloud, keep the Claude key at home, sign out", async ({ page }) => {
  const fake = await fakeSupabase(page);
  await skipOnboarding(page);
  await dayPlan(page).getByTestId("task").first().getByRole("checkbox").check();
  await page.evaluate((k) => localStorage.setItem("english-daily:claude-key", k), CLAUDE_KEY);
  const localId = (await stored(page)).profile.id as string;

  // the account section: a sign-in form, no supabase-js loaded yet
  await open(page, "settings");
  const acc = page.getByTestId("account");
  await expect(acc).toBeVisible({ timeout: 5000 });
  await acc.getByTestId("acc-email").fill("learner@example.com");
  await acc.getByTestId("acc-send").click();
  await expect(acc.getByTestId("acc-sent")).toContainText("learner@example.com");
  expect(fake.otp[0]).toMatchObject({ email: "learner@example.com", create_user: true });

  // the link from the email: tokens in the #hash, as Supabase sends them
  await page.goto("about:blank");
  await page.goto(`./#access_token=${jwt()}&expires_in=3600&refresh_token=refresh-1&token_type=bearer&type=magiclink`);
  // the router never sees the tokens: the address becomes #account = the account section
  await expect(page).toHaveURL(/#account$/);
  await expect(page.getByTestId("screen-settings")).toBeVisible();

  // the cloud holds another learner's profile: the app asks which one stays
  const choice = page.getByTestId("acc-choice");
  await expect(choice).toBeVisible({ timeout: 5000 });
  await choice.getByTestId("acc-choice-local").click();
  await expect(page.getByTestId("sync-status")).toHaveAttribute("data-state", "synced");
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
  await expect(page.getByTestId("acc-email")).toBeVisible();
  expect(Object.keys((await stored(page)).history)).toContain("2026-12-15");
  expect(await page.evaluate(() => localStorage.getItem("english-daily:auth"))).toBeNull();
});
