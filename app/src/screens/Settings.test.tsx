// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import App from "../App";
import { KEYS } from "../storage";
import { addDays, keyOf } from "../engine";

const today = keyOf(new Date());
const start = addDays(today, -14);
const go = async (hash: string) => act(async () => { location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); });
const saved = () => JSON.parse(localStorage.getItem(KEYS.profile)!);
const history = () => JSON.parse(localStorage.getItem(KEYS.history) ?? "{}");

describe("settings and day edits", () => {
  beforeEach(() => {
    localStorage.clear(); location.hash = "";
    localStorage.setItem(KEYS.profile, JSON.stringify({
      version: 1, id: "s", uiLang: "en", level: "A2", targetLevel: "B1", goals: ["speaking"], interests: [],
      minutesPerDay: 30, schedule: [0, 1, 2, 3, 4, 5, 6], weekendStyle: "same", startDate: start, tools: [],
    }));
  });
  afterEach(cleanup);

  it("theme: system, light or dark; the header button stays in step", async () => {
    render(<App />);
    await screen.findByText("Today's plan");
    await go("#settings");
    const group = await screen.findByRole("group", { name: "Theme" }, { timeout: 5000 });
    expect(within(group).getByRole("button", { name: "System" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(group).getByRole("button", { name: "Dark" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem("ed-theme")).toBe("dark");
    fireEvent.click(screen.getByTestId("theme-toggle"));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(within(group).getByRole("button", { name: "Light" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(group).getByRole("button", { name: "System" }));
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(localStorage.getItem("ed-theme")).toBeNull();
  });

  it("changes the plan from today and keeps the past", async () => {
    render(<App />);
    await screen.findByText("Today's plan");
    await go("#settings");
    await screen.findByRole("heading", { name: "Settings" });
    fireEvent.click(screen.getByRole("button", { name: "60 min" }));
    expect(document.querySelector(".toast")!.textContent).toMatch(/Plan updated from today/);
    const p = saved();
    expect(p.minutesPerDay).toBe(60);
    expect(p.past).toEqual([expect.objectContaining({ until: today, settings: expect.objectContaining({ minutesPerDay: 30 }) })]);

    fireEvent.click(within(screen.getByRole("group", { name: "Level" })).getByRole("button", { name: "B1" }));
    expect(saved()).toMatchObject({ level: "B1", targetLevel: "B2", stageStart: today });

    await go("#today");
    const mins = [...document.querySelectorAll(".task .mins")].map((e) => parseInt(e.textContent!));
    // nothing was marked for two weeks: today is a soft return, half of the new 60 minutes
    expect(mins.reduce((a, b) => a + b, 0)).toBe(30);
  });

  it("language switch re-renders without touching the plan", async () => {
    render(<App />);
    await screen.findByText("Today's plan");
    await go("#settings");
    await screen.findByRole("heading", { name: "Settings" });
    fireEvent.click(screen.getByRole("button", { name: /Українська/ }));
    expect(screen.getByRole("heading", { name: "Налаштування" })).toBeTruthy();
    expect(saved().past).toBeUndefined();
  });

  it("reset everything brings the onboarding back", async () => {
    render(<App />);
    await screen.findByText("Today's plan");
    await go("#settings");
    await screen.findByRole("heading", { name: "Settings" });
    fireEvent.click(screen.getByRole("button", { name: "Reset everything" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete everything" }));
    expect(await screen.findByText(/^(Step 1 of|Шаг 1 из|Крок 1 з) 5$/)).toBeTruthy();
    expect(localStorage.getItem(KEYS.profile)).toBeNull();
  });

  it("removes, replaces and adds tasks in a day and marks a sick day", async () => {
    render(<App />);
    await screen.findByText("Today's plan");
    const titles = () => [...document.querySelectorAll(".task .nm")].map((e) => e.firstChild!.textContent);
    const before = titles();
    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));

    // remove a done task: its mark goes too
    fireEvent.click(screen.getByRole("button", { name: `Remove: ${before[0]}` }));
    expect(titles()).toEqual(before.slice(1));
    expect(Object.values(history()[today].done)).not.toContain(true);
    expect(saved().overrides[today].items).toHaveLength(before.length - 1);

    // replace from the library
    fireEvent.click(screen.getByRole("button", { name: `Replace: ${before[1]}` }));
    const picker = screen.getByRole("group", { name: "Replace with" });
    const choice = picker.querySelector("li button b")!.textContent!;
    fireEvent.click(picker.querySelector("li button")!);
    expect(titles()).toContain(choice);
    expect(titles()).not.toContain(before[1]);

    // own task with a link
    fireEvent.click(screen.getByRole("button", { name: "Own task" }));
    fireEvent.change(screen.getByLabelText("What to do"), { target: { value: "Call with Sam" } });
    fireEvent.change(screen.getByLabelText("Minutes"), { target: { value: "20" } });
    fireEvent.change(screen.getByLabelText("Link, if any"), { target: { value: "example.com/call" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(titles()).toContain("Call with Sam");
    const own = saved().overrides[today].items.at(-1);
    expect(own).toMatchObject({ title: "Call with Sam", minutes: 20, url: "https://example.com/call" });

    // sick: no tasks, streak not broken, can come back
    fireEvent.click(screen.getByRole("button", { name: "Sick" }));
    expect(screen.getByText(/Sick day/)).toBeTruthy();
    expect(saved().overrides[today]).toMatchObject({ kind: "rest", excused: "sick", items: [] });
    fireEvent.click(screen.getByRole("button", { name: "Bring the plan back" }));
    expect(titles()).toContain("Call with Sam");

    // undo all edits of the day
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo this day's edits" }));
    expect(titles()).toEqual(before);
    expect(saved().overrides).toBeUndefined();
  });

  it("a sick day yesterday keeps the streak", async () => {
    const y = addDays(today, -1), d2 = addDays(today, -2);
    localStorage.setItem(KEYS.history, JSON.stringify({ [d2]: { done: { x: true }, minutes: 5 } }));
    render(<App />);
    await screen.findByText("Today's plan");
    // d2 has a mark of an id outside the plan → "part"; yesterday missed → a freeze keeps the streak
    expect(screen.getByRole("img", { name: /Streak: 1/ })).toBeTruthy();
    expect(screen.getByText(/1 freeze left/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long" }).format(new Date(y + "T00:00"))) }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Sick" }));
    // a sick day is not a miss: the streak stays and the freeze comes back
    expect(screen.getByRole("img", { name: /Streak: 1/ })).toBeTruthy();
    expect(screen.getByText(/2 freezes left/)).toBeTruthy();
  });
});
