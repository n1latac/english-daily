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

  it("with a ru/uk/en browser: 5 steps from the goals, the language in the header", async () => {
    render(<App />);
    expect(await screen.findByText("Шаг 1 из 5")).toBeTruthy();
    expect(document.querySelector("[data-step]")!.getAttribute("data-step")).toBe("goals");
    expect(document.querySelectorAll(".route li")).toHaveLength(5);
    fireEvent.click(btn("EN"));
    expect(screen.getByText("Step 1 of 5")).toBeTruthy();
    expect(pressed("EN")).toBe("true");
    fireEvent.click(btn(/Travel/));
    fireEvent.click(btn("Next"));
    fireEvent.click(btn(/I'll choose/));
    fireEvent.click(btn(/^A2/));
    fireEvent.click(btn("Next"));
    fireEvent.click(btn("Next"));
    fireEvent.click(btn("Next"));
    // the last step: the first week with «we start today», nothing else to choose
    expect(await screen.findByText("Your first week")).toBeTruthy();
    expect(screen.getByText("Step 5 of 5")).toBeTruthy();
    expect(screen.getByTestId("start-when").getAttribute("data-date")).toBe(keyOf(new Date()));
    fireEvent.click(btn("Start"));
    expect(await screen.findByText("Today's plan")).toBeTruthy();
    expect(saved()).toMatchObject({ uiLang: "en", level: "A2", startDate: keyOf(new Date()) });
  });

  it("walks every step (language asked: an unknown browser language) and saves the chosen profile", async () => {
    Object.defineProperty(navigator, "language", { value: "de-DE", configurable: true });
    render(<App />);
    expect(await screen.findByText("Шаг 1 из 6")).toBeTruthy();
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
    expect(screen.getByText("Step 3 of 6")).toBeTruthy();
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

    // preview: the first week from content, 7 stops; the start moves to tomorrow by «another date»
    expect(await screen.findByText("Your first week")).toBeTruthy();
    expect(screen.getByText("Step 6 of 6")).toBeTruthy();
    fireEvent.click(btn("another date"));
    fireEvent.click(btn(/Tomorrow/));
    expect(document.querySelector(".pv-day")!.getAttribute("data-date")).toBe(addDays(keyOf(new Date()), 1));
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
    await screen.findByText("Шаг 1 из 5");
    fireEvent.click(btn(/Путешествия/));
    fireEvent.click(btn("Дальше"));
    fireEvent.click(btn("Назад"));
    expect(screen.getByText("Шаг 1 из 5")).toBeTruthy();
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
    await screen.findByText("Шаг 1 из 5");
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
