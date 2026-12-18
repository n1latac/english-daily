// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import App from "./App";
import { KEYS } from "./storage";
import { keyOf } from "./engine";

const stat = (label: string) => {
  const span = screen.getAllByText(label)[0];
  return span.previousElementSibling!.textContent;
};

describe("App", () => {
  beforeEach(() => {
    localStorage.clear(); location.hash = "#start";
    Object.defineProperty(navigator, "language", { value: "ru-RU", configurable: true });
  });
  afterEach(cleanup);

  it("after Skip in the onboarding, marks today's tasks and updates stats and calendar", async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Пропустить" }));
    const boxes = await screen.findAllByRole("checkbox");
    expect(boxes.length).toBeGreaterThan(1);
    const profile = JSON.parse(localStorage.getItem(KEYS.profile)!);
    expect(profile.version).toBe(1);
    expect(screen.getByRole("img", { name: /Серия: 0/ })).toBeTruthy();

    fireEvent.click(boxes[0]);
    expect(screen.getByRole("img", { name: /Серия: 1 день/ })).toBeTruthy();
    expect(document.querySelector(".plan-bar span.on")).toBeTruthy();
    const today = keyOf(new Date());
    const saved = JSON.parse(localStorage.getItem(KEYS.history)!);
    expect(Object.values(saved[today].done)).toContain(true);
    expect(saved[today].minutes).toBeGreaterThan(0);

    for (const b of screen.getAllByRole("checkbox")) if (!(b as HTMLInputElement).checked) fireEvent.click(b);
    expect(document.querySelector(".done-note")!.textContent).toMatch(/Весь план сделан/);
    expect(document.querySelector(".week .wd.is-today")!.classList.contains("full")).toBe(true);

    await act(async () => { location.hash = "#calendar"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    expect(stat("дней занимался")).toBe("1");
    expect(stat("дней подряд")).toBe("1");
    const todayCell = document.querySelector(".cal .cell.today")!;
    expect(todayCell.classList.contains("full")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Год" }));
    expect(document.querySelectorAll(".year i.full").length).toBe(1);

    await act(async () => { location.hash = "#stats"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    expect(stat("дней весь план")).toBe("1");

    await act(async () => { location.hash = "#plan"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    expect(screen.getByText(/Этапы до B1/)).toBeTruthy();
  });

  it("builds a shorter plan for a 30-minute weekday-only profile", async () => {
    const today = keyOf(new Date());
    localStorage.setItem(KEYS.profile, JSON.stringify({
      version: 1, id: "x", uiLang: "en", level: "B1", targetLevel: "B2", goals: ["travel"], interests: [],
      minutesPerDay: 30, schedule: [1, 2, 3, 4, 5], weekendStyle: "off", startDate: today, tools: [],
    }));
    render(<App />);
    await screen.findByText("Today's plan");
    const dow = new Date().getDay();
    if (dow === 0 || dow === 6) expect(screen.getByText(/Rest day/, { selector: ".empty-state" })).toBeTruthy();
    else {
      const mins = [...document.querySelectorAll(".task .mins")].map((e) => parseInt(e.textContent!));
      expect(mins.reduce((a, b) => a + b, 0)).toBe(30);
    }
  });
});
