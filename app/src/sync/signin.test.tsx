// @vitest-environment jsdom
// Signing in with a code from the email: the code field, the steps, the errors in plain words, the Google flag.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import CodeInput, { cleanCode } from "./CodeInput";
import { authFail } from "./client";

const flags = vi.hoisted(() => ({ google: false }));
vi.mock("./config", async (orig) => ({ ...(await orig<typeof import("./config")>()), get GOOGLE_ENABLED() { return flags.google; } }));

const eng = vi.hoisted(() => ({
  sendCode: vi.fn(async (_email: string) => null as unknown),
  verifyCode: vi.fn(async (_email: string, _code: string) => null as unknown),
  signInGoogle: vi.fn(async () => null as unknown),
}));
vi.mock("./engine", () => ({
  ...eng,
  start: vi.fn(async () => {}),
  onChoice: () => () => {},
  currentChoice: () => null,
}));

const { default: AccountPage } = await import("./AccountPage");
const { default: AccountPanel } = await import("./AccountPanel");
const { helloLine } = await import("./hello");
const Page = ({ lang, hasProfile = false }: { lang: "ru" | "uk" | "en"; hasProfile?: boolean }) =>
  <AccountPage lang={lang} hasProfile={hasProfile} back="#plan" Theme={() => null} />;
const lineAt = () => screen.getByTestId("hello-line").getAttribute("data-at");

beforeEach(() => {
  flags.google = false;
  Object.values(eng).forEach((f) => f.mockReset());
  eng.sendCode.mockResolvedValue(null);
  eng.verifyCode.mockResolvedValue(null);
  localStorage.clear();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("code field", () => {
  it("keeps digits only, six at most", () => {
    expect(cleanCode("12a3 4-56789")).toBe("123456");
    expect(cleanCode("Code: 042 913")).toBe("042913");
  });

  it("takes a pasted code whole and sends itself once, after the sixth digit", () => {
    const done = vi.fn();
    function Box() { const [v, setV] = useState(""); return <CodeInput value={v} onChange={setV} onComplete={done} label="Код" />; }
    render(<Box />);
    const input = screen.getByTestId("acc-code") as HTMLInputElement;
    expect(input.inputMode).toBe("numeric");
    expect(input.autocomplete).toBe("one-time-code");
    fireEvent.change(input, { target: { value: "12" } });
    expect(done).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "123 456" } });
    expect(input.value).toBe("123456");
    expect(done).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledWith("123456");
    fireEvent.change(input, { target: { value: "1234567" } });
    expect(done).toHaveBeenCalledTimes(1);
  });
});

describe("why it failed", () => {
  it("tells apart too many tries, no network and a wrong code", () => {
    expect(authFail({ status: 429, code: "over_email_send_rate_limit", message: "email rate limit exceeded" })).toEqual({ kind: "rate", minutes: 60 });
    expect(authFail({ status: 429, message: "For security purposes, you can only request this after 37 seconds." })).toEqual({ kind: "rate", minutes: 1 });
    expect(authFail({ name: "AuthRetryableFetchError", status: 0, message: "Failed to fetch" })).toEqual({ kind: "net" });
    expect(authFail({ status: 403, code: "otp_expired", message: "Token has expired or is invalid" })).toEqual({ kind: "bad" });
    expect(authFail({ status: 500, message: "boom" })).toEqual({ kind: "other", detail: "boom" });
    expect(authFail(null)).toBeNull();
  });
});

describe("sign-in steps", () => {
  const email = () => screen.getByTestId("acc-email") as HTMLInputElement;

  it("email → code sent → code → on board", async () => {
    render(<Page lang="ru" />);
    expect(screen.getByText(/твой прогресс появится на этом устройстве/)).toBeTruthy();
    expect(screen.getByTestId("acc-free").getAttribute("href")).toBe("#start");
    expect(lineAt()).toBe("6");
    expect(document.body.textContent).not.toMatch(/Supabase|magic|OTP/i);

    // an empty field explains itself instead of a dead grey button
    fireEvent.click(screen.getByTestId("acc-send"));
    expect(screen.getByTestId("acc-err").textContent).toMatch(/Впиши почту/);
    fireEvent.change(email(), { target: { value: "me@example" } });
    fireEvent.click(screen.getByTestId("acc-send"));
    expect(screen.getByTestId("acc-err").textContent).toMatch(/опечатка/);
    expect(eng.sendCode).not.toHaveBeenCalled();

    fireEvent.change(email(), { target: { value: " me@example.com " } });
    fireEvent.click(screen.getByTestId("acc-send"));
    expect((await screen.findByTestId("acc-sent", {}, { timeout: 5000 })).textContent).toContain("Код отправлен на me@example.com");
    expect(eng.sendCode).toHaveBeenCalledWith("me@example.com");
    expect(screen.getByTestId("acc-wait").textContent).toMatch(/через 60 с/);
    expect(screen.queryByTestId("acc-resend")).toBeNull();

    // the word is only planned now, and every digit writes one more stretch of it
    await waitFor(() => expect(lineAt()).toBe("0"));
    fireEvent.change(screen.getByTestId("acc-code"), { target: { value: "123" } });
    await waitFor(() => expect(lineAt()).toBe("3"));
    fireEvent.change(screen.getByTestId("acc-code"), { target: { value: "123456" } });
    await waitFor(() => expect(eng.verifyCode).toHaveBeenCalledWith("me@example.com", "123456"));
    expect(await screen.findByTestId("acc-arrived", {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Ты на маршруте!" })).toBeTruthy();
  });

  it("a wrong code is cleared and explained; «change email» goes back", async () => {
    eng.verifyCode.mockResolvedValue({ kind: "bad" });
    render(<Page lang="ru" />);
    fireEvent.change(email(), { target: { value: "me@example.com" } });
    fireEvent.click(screen.getByTestId("acc-send"));
    const code = await screen.findByTestId("acc-code", {}, { timeout: 5000 }) as HTMLInputElement;
    fireEvent.change(code, { target: { value: "000000" } });
    expect((await screen.findByTestId("acc-err", {}, { timeout: 5000 })).textContent).toMatch(/Код не подходит/);
    expect(code.value).toBe("");
    await waitFor(() => expect(lineAt()).toBe("0"));
    fireEvent.click(screen.getByTestId("acc-change"));
    expect(email().value).toBe("me@example.com");
  });

  it("too many emails: says for how long; no network: says so", async () => {
    eng.sendCode.mockResolvedValueOnce({ kind: "rate", minutes: 45 }).mockResolvedValueOnce({ kind: "net" });
    render(<Page lang="ru" />);
    fireEvent.change(email(), { target: { value: "me@example.com" } });
    fireEvent.click(screen.getByTestId("acc-send"));
    expect((await screen.findByTestId("acc-err", {}, { timeout: 5000 })).textContent).toBe("Слишком много попыток. Попробуй через 45 мин.");
    fireEvent.click(screen.getByTestId("acc-send"));
    await waitFor(() => expect(screen.getByTestId("acc-err").textContent).toMatch(/Нет связи/));
  });

  it("the resend link comes back after 60 seconds and sends a new code", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "Date"] });
    render(<Page lang="en" />);
    fireEvent.change(email(), { target: { value: "me@example.com" } });
    fireEvent.click(screen.getByTestId("acc-send"));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    await waitFor(() => expect(screen.getByTestId("acc-wait").textContent).toMatch(/60 s/));
    await act(async () => { vi.advanceTimersByTime(61_000); });
    fireEvent.click(screen.getByTestId("acc-resend"));
    await waitFor(() => expect(eng.sendCode).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(document.body.textContent).toMatch(/A new code is on its way/));
  });
});

describe("who opens the page", () => {
  it("with a profile on the device: its own words, the way back, no «start without an account»", () => {
    render(<Page lang="ru" hasProfile />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Прогресс с собой");
    expect(screen.getByText(/Аккаунт не обязателен/)).toBeTruthy();
    expect(screen.getByTestId("acc-back").getAttribute("href")).toBe("#plan");
    expect(screen.queryByTestId("acc-free")).toBeNull();
  });

  it("Settings, signed out: a short card that leads here, without the form", () => {
    render(<AccountPanel lang="ru" />);
    expect(screen.getByTestId("account").textContent).toMatch(/только на этом устройстве/);
    expect(screen.getByTestId("acc-open").getAttribute("href")).toBe("#account");
    expect(screen.queryByTestId("acc-email")).toBeNull();
  });
});

describe("the line that writes «hello»", () => {
  it.each(["side", "top"] as const)("has a stretch for each digit and no holes (%s)", (to) => {
    const line = helloLine(to);
    expect(line.segs).toHaveLength(6);
    expect(line.stops).toHaveLength(7);
    expect(line.at.at(-1)).toBe(line.pts.length - 1);
    for (let i = 1; i < line.pts.length; i++) {
      expect(Math.hypot(line.pts[i][0] - line.pts[i - 1][0], line.pts[i][1] - line.pts[i - 1][1])).toBeLessThan(22);
    }
  });
});

describe("Google", () => {
  it("is hidden until VITE_AUTH_GOOGLE=1", () => {
    render(<Page lang="ru" />);
    expect(screen.queryByTestId("acc-google")).toBeNull();
  });

  it("shows with the flag and leaves for Google", async () => {
    flags.google = true;
    render(<Page lang="uk" />);
    expect(screen.getByTestId("acc-google").textContent).toBe("Увійти через Google");
    // first in the card, before the email
    expect(screen.getByTestId("acc-google").compareDocumentPosition(screen.getByTestId("acc-email")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(screen.getByTestId("acc-google"));
    await waitFor(() => expect(eng.signInGoogle).toHaveBeenCalled());
  });
});
