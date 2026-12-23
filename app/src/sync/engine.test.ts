// @vitest-environment jsdom
// The engine is started from two places on a return from Google or an email link: main.tsx and the sign-in
// page. Whichever comes second, even after the first one is done, must not wipe what went wrong.
import { beforeEach, expect, it, vi } from "vitest";

const RETURN_KEY = "english-daily:auth-return";
vi.mock("./config", async (orig) => ({ ...(await orig<typeof import("./config")>()), SYNC_ENABLED: true, SUPABASE_URL: "https://project.test", SUPABASE_KEY: "public" }));

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.resetModules(); });

it("a second start after a failed return keeps its error", async () => {
  const { start } = await import("./engine");
  const { getSyncStatus } = await import("./status");
  sessionStorage.setItem(RETURN_KEY, "error=access_denied&error_code=otp_expired");
  await start();
  expect(getSyncStatus()).toMatchObject({ state: "off", error: "link:otp_expired" });
  await start();
  expect(getSyncStatus()).toMatchObject({ state: "off", error: "link:otp_expired" });
});

it("without a return there is nothing to say", async () => {
  const { start } = await import("./engine");
  const { getSyncStatus } = await import("./status");
  await start();
  expect(getSyncStatus()).toEqual({ state: "off" });
});
