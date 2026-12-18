// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import App from "../App";
import { KEYS } from "../storage";
import { addDays, keyOf, mondayOf } from "../engine";

const today = keyOf(new Date());
const lastMon = addDays(mondayOf(today), -7);

describe("motivation layer", () => {
  beforeEach(() => {
    localStorage.clear(); location.hash = "#start";
    localStorage.setItem(KEYS.profile, JSON.stringify({
      version: 1, id: "m", uiLang: "en", level: "A2", targetLevel: "B1", goals: ["speaking"], interests: [],
      minutesPerDay: 30, schedule: [1, 2, 3, 4, 5], weekendStyle: "same", startDate: addDays(lastMon, -7), tools: [],
    }));
    const h: Record<string, unknown> = {};
    for (let i = 0; i < 5; i++) h[addDays(lastMon, i)] = { done: { x: true }, minutes: 30, phrases: "fair enough" };
    localStorage.setItem(KEYS.history, JSON.stringify(h));
  });
  afterEach(cleanup);

  // lazy chunks (report, stations) can take over a second under a full parallel run
  it("shows last week's report once, then the new stations", { timeout: 20000 }, async () => {
    render(<App />);
    expect(await screen.findByRole("dialog", { name: "Your week" }, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByText("150")).toBeTruthy();
    expect(screen.getByText("Week goal reached")).toBeTruthy();
    // the "seen" mark is saved right after the sheet opens, not in the same tick
    await waitFor(() => expect(localStorage.getItem(KEYS.weekSeen)).toBe(JSON.stringify(mondayOf(today))));
    fireEvent.click(screen.getByRole("button", { name: "Let's go" }));
    expect(await screen.findByRole("dialog", { name: /New stations/ }, { timeout: 5000 })).toBeTruthy();
    await waitFor(() => expect(JSON.parse(localStorage.getItem(KEYS.awards) ?? "{}")).toMatchObject({ "first-day": today, "clean-week": today }));
    cleanup();
    // next open: nothing pops up again
    render(<App />);
    await screen.findByText("Today's plan", undefined, { timeout: 5000 });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("region", { name: "Week goal" })).toBeTruthy();
  });

  it("an empty last week opens no report: after a break the soft return speaks first", { timeout: 20000 }, async () => {
    const h: Record<string, unknown> = {};
    for (let i = 0; i < 5; i++) h[addDays(lastMon, i - 7)] = { done: { x: true }, minutes: 30, phrases: "" };
    localStorage.setItem(KEYS.history, JSON.stringify(h));
    localStorage.setItem(KEYS.awards, JSON.stringify({ "first-day": lastMon, "clean-week": lastMon, "full-day": lastMon }));
    render(<App />);
    await screen.findByText("Today's plan", undefined, { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByRole("dialog", { name: "Your week" })).toBeNull();
  });

  it("the level-test station waits for the first tick of the day", { timeout: 20000 }, async () => {
    localStorage.setItem(KEYS.profile, JSON.stringify({
      version: 1, id: "m2", uiLang: "en", level: "A2", targetLevel: "B1", goals: ["speaking"], interests: [],
      minutesPerDay: 30, schedule: [0, 1, 2, 3, 4, 5, 6], weekendStyle: "same", startDate: today, tools: [], placedAt: today,
    }));
    localStorage.removeItem(KEYS.history);
    render(<App />);
    expect(await screen.findByTestId("first-hint", undefined, { timeout: 5000 })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    expect(await screen.findByRole("dialog", { name: /New stations: 2/ }, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByTestId("day-started")).toBeTruthy();
    expect(screen.queryByTestId("first-hint")).toBeNull();
  });
});
