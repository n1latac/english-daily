// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import App from "../App";
import { KEYS } from "../storage";
import { addDays, keyOf } from "../engine";

const today = keyOf(new Date());
const go = async (hash: string) => act(async () => { location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); });
const saved = () => JSON.parse(localStorage.getItem(KEYS.profile)!);
const seed = (extra: Record<string, unknown> = {}) => localStorage.setItem(KEYS.profile, JSON.stringify({
  version: 1, id: "ad", uiLang: "en", level: "B1", targetLevel: "B2", goals: ["speaking"], interests: [],
  minutesPerDay: 30, schedule: [0, 1, 2, 3, 4, 5, 6], weekendStyle: "same", startDate: addDays(today, -10), tools: [],
  adaptSince: addDays(today, -10), ...extra,
}));

describe("adaptive plan (P3-2)", () => {
  beforeEach(() => { localStorage.clear(); location.hash = ""; });
  afterEach(cleanup);

  it("explains the plan in «Why this plan» and the switch turns it off", async () => {
    seed({ skills: { at: addDays(today, -10), weak: ["listening"], strong: [] } });
    render(<App />);
    await screen.findByText("Today's plan");
    await go("#plan");
    const why = await screen.findByTestId("why-plan", undefined, { timeout: 5000 });
    expect(why.textContent).toMatch(/Listening is a weak spot/);
    await go("#settings");
    const sw = await screen.findByTestId("adapt-switch", undefined, { timeout: 5000 });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(sw);
    expect(sw.getAttribute("aria-checked")).toBe("false");
    await waitFor(() => expect(saved().adapt).toBe(false));
    await go("#plan");
    expect((await screen.findByTestId("why-plan")).textContent).toMatch(/Adapting is off/);
  });

  it("offers the monthly level check, and «Later» asks again in a week", async () => {
    seed({ placedAt: addDays(today, -40), startDate: addDays(today, -40) });
    // practised yesterday: not a soft-return day (that one keeps the plan alone above the fold)
    localStorage.setItem(KEYS.history, JSON.stringify({ [addDays(today, -1)]: { done: { x: true }, minutes: 10, phrases: "" } }));
    render(<App />);
    await screen.findByText("Today's plan");
    expect(await screen.findByTestId("recheck-offer")).toBeTruthy();
    fireEvent.click(screen.getByTestId("recheck-later"));
    await waitFor(() => expect(saved().recheck).toMatchObject({ snooze: addDays(today, 7) }));
    await waitFor(() => expect(screen.queryByTestId("recheck-offer")).toBeNull());
  });

  it("no offer on a soft-return day: the plan comes first", async () => {
    seed({ placedAt: addDays(today, -40), startDate: addDays(today, -40) });
    render(<App />);
    await screen.findByText("Today's plan");
    await screen.findByText("Welcome back!");
    expect(screen.queryByTestId("recheck-offer")).toBeNull();
  });

  it("no offer within a month of the last check", async () => {
    seed({ recheck: { last: addDays(today, -10) } });
    render(<App />);
    await screen.findByText("Today's plan");
    expect(screen.queryByTestId("recheck-offer")).toBeNull();
  });
});
