// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import App from "../App";
import { KEYS } from "../storage";
import { addDays, keyOf } from "../engine";

const btn = (name: string | RegExp) => screen.getByRole("button", { name });
const pressed = (name: string | RegExp) => btn(name).getAttribute("aria-pressed");
const saved = () => JSON.parse(localStorage.getItem(KEYS.profile)!);

describe("onboarding", () => {
  beforeEach(() => {
    localStorage.clear(); location.hash = "#start";
    Object.defineProperty(navigator, "language", { value: "ru-RU", configurable: true });
  });
  afterEach(cleanup);

  it("walks every step and saves the chosen profile", async () => {
    render(<App />);
    expect(await screen.findByText("Шаг 1 из 7")).toBeTruthy();
    expect(localStorage.getItem(KEYS.profile)).toBeNull();

    // language: the wizard switches at once
    fireEvent.click(btn(/English/));
    expect(screen.getByRole("heading", { name: "Hi! Which language suits you?" })).toBeTruthy();
    fireEvent.click(btn("Next"));

    // goals: Next waits for at least one
    expect((btn("Next") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(btn(/Work in IT/));
    fireEvent.click(btn(/Travel/));
    fireEvent.click(btn("Next"));

    // level: pick it yourself, target is one level up
    expect(screen.getByText("Step 3 of 7")).toBeTruthy();
    fireEvent.click(btn(/I'll choose/));
    fireEvent.click(btn(/^B1/));
    expect(pressed("B2")).toBe("true");
    fireEvent.click(btn("Next"));

    // time: 45 minutes, weekdays only (no weekend style then)
    fireEvent.click(btn("45 min"));
    fireEvent.click(btn(/Saturday/));
    fireEvent.click(btn(/Sunday/));
    expect(screen.queryByText("Saturday and Sunday")).toBeNull();
    expect(screen.getByText("≈ 3.8 h a week")).toBeTruthy();
    fireEvent.click(btn("Next"));

    // interests: preselected from the goals; add a tool
    expect(pressed("IT")).toBe("true");
    expect(pressed("Travel")).toBe("true");
    fireEvent.click(btn("AI chat"));
    fireEvent.click(btn("Next"));

    // start: tomorrow
    fireEvent.click(btn(/Tomorrow/));
    fireEvent.click(btn("Next"));

    // preview: the first week from content, 7 stops
    expect(await screen.findByText("Your first week")).toBeTruthy();
    const days = document.querySelectorAll(".pv-day");
    expect(days).toHaveLength(7);
    expect(screen.getByText(/B1 → B2 by about/)).toBeTruthy();
    fireEvent.click(btn("Start"));

    expect(await screen.findByText("Today's plan")).toBeTruthy();
    const p = saved();
    const today = keyOf(new Date());
    expect(p).toMatchObject({
      uiLang: "en", level: "B1", targetLevel: "B2", goals: ["work-it", "travel"], minutesPerDay: 45,
      schedule: [1, 2, 3, 4, 5], startDate: addDays(today, 1), tools: ["ai-chat"],
    });
    expect(p.interests).toEqual(expect.arrayContaining(["work-it", "tech", "travel"]));
    expect(p.id).toBeTruthy();
    expect(location.hash).toBe("#today");
  });

  it("Back returns to the previous step and keeps the answers", async () => {
    render(<App />);
    await screen.findByText("Шаг 1 из 7");
    fireEvent.click(btn("Дальше"));
    fireEvent.click(btn(/Путешествия/));
    fireEvent.click(btn("Дальше"));
    fireEvent.click(btn("Назад"));
    expect(screen.getByText("Шаг 2 из 7")).toBeTruthy();
    expect(pressed(/Путешествия/)).toBe("true");
  });

  it("Skip gives the recommended settings", async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Пропустить" }));
    await screen.findByText("План дня");
    expect(saved()).toMatchObject({ uiLang: "ru", level: "A2", targetLevel: "B1", minutesPerDay: 30, startDate: keyOf(new Date()) });
  });

  it("runs the placement test (no speech in jsdom: no listening) and takes its level", async () => {
    render(<App />);
    await screen.findByText("Шаг 1 из 7");
    fireEvent.click(btn("Дальше"));
    fireEvent.click(btn(/Свободно говорить/));
    fireEvent.click(btn("Дальше"));
    fireEvent.click(btn(/Пройти тест/));
    expect(await screen.findByText(/В этом браузере нет озвучки/)).toBeTruthy();
    for (let i = 0; i < 40 && !screen.queryByText("Твой уровень"); i++) {
      expect(document.querySelector(".say")).toBeNull();
      await act(async () => { fireEvent.click(btn("Не знаю")); });
    }
    expect(screen.getByText("Твой уровень")).toBeTruthy();
    expect(screen.getByText(/из 25 ответов верно/)).toBeTruthy();
    expect(screen.getByText("Предлагаем цель A2")).toBeTruthy();
    fireEvent.click(btn("Подходит"));
    // back on the level step with the result chosen
    expect(within(btn(/Пройти тест/)).getByText("A1")).toBeTruthy();
    expect(pressed("A2")).toBe("true");
    expect((btn("Дальше") as HTMLButtonElement).disabled).toBe(false);
  });
});
