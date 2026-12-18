// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import App from "../App";
import { KEYS } from "../storage";
import { defaultProfile } from "../profile";
import { keyOf } from "../engine";

const go = (hash: string) => act(async () => { location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); });

describe("Phrases screen", () => {
  const today = keyOf(new Date());
  beforeEach(() => {
    localStorage.clear(); location.hash = "#start";
    Object.defineProperty(navigator, "language", { value: "ru-RU", configurable: true });
    const p = defaultProfile(today, "ru");
    // today's plan has «Повторить фразы», so finishing the review ticks it
    p.overrides = { [today]: { date: today, kind: "study", topicId: "", items: [{ activityId: "vocab-anki", minutes: 10 }, { activityId: "listen-graded", minutes: 10 }] } };
    localStorage.setItem(KEYS.profile, JSON.stringify(p));
    localStorage.setItem(KEYS.history, JSON.stringify({ [today]: { done: {}, minutes: 0, phrases: "I'm running late — я опаздываю\nby the way" } }));
  });
  afterEach(cleanup);

  it("turns the day's phrases into cards, reviews them and ticks the plan task", async () => {
    render(<App />);
    const link = await screen.findByRole("link", { name: /Ждут карточек: 2/ }, { timeout: 5000 });
    expect(link.getAttribute("href")).toBe("#phrases");
    expect(JSON.parse(localStorage.getItem(KEYS.phrases)!).cards).toHaveLength(2);

    await go("#phrases");
    expect(await screen.findByText("I'm running late", {}, { timeout: 5000 })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Показать ответ" }));
    expect(screen.getByText("я опаздываю")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Хорошо/ }));
    // keyboard: space flips, 1 = again (the card comes back), 3 = good
    fireEvent.keyDown(window, { key: " " });
    fireEvent.keyDown(window, { key: "1" });
    expect(screen.getByText("by the way")).toBeTruthy();
    fireEvent.keyDown(window, { key: " " });
    fireEvent.keyDown(window, { key: "3" });
    expect(await screen.findByText("На сегодня всё")).toBeTruthy();

    const h = JSON.parse(localStorage.getItem(KEYS.history)!);
    expect(h[today].done["vocab-anki"]).toBe(true);
    const deck = JSON.parse(localStorage.getItem(KEYS.phrases)!);
    expect(deck.log[today]).toEqual({ reviews: 3, fresh: 2 });
  });

  it("says when each grade comes back, with a question above the buttons", async () => {
    render(<App />);
    await go("#phrases");
    fireEvent.click(await screen.findByRole("button", { name: "Показать ответ" }, { timeout: 5000 }));
    expect(screen.getByText("Насколько легко вспомнилось?")).toBeTruthy();
    const names = (["grade-1", "grade-2", "grade-3", "grade-4"]).map((id) => screen.getByTestId(id).getAttribute("aria-label"));
    expect(names).toEqual(["Снова, повтор сейчас", "Трудно, повтор завтра", "Хорошо, повтор через 2 дня", "Легко, повтор через 4 дня"]);
  });

  describe("sound and modes", () => {
    const speak = vi.fn();
    beforeEach(() => {
      speak.mockClear();
      vi.stubGlobal("speechSynthesis", { speak, cancel: vi.fn(), getVoices: () => [], speaking: false });
      vi.stubGlobal("SpeechSynthesisUtterance", class { text: string; constructor(t: string) { this.text = t; } });
      Object.defineProperty(window, "speechSynthesis", { value: (globalThis as { speechSynthesis: unknown }).speechSynthesis, configurable: true });
      Object.defineProperty(window, "SpeechSynthesisUtterance", { value: (globalThis as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance, configurable: true });
    });
    afterEach(() => { vi.unstubAllGlobals(); delete (window as unknown as Record<string, unknown>).speechSynthesis; delete (window as unknown as Record<string, unknown>).SpeechSynthesisUtterance; });

    it("switching US/UK is silent; the phrase is not spoken on flip until «Озвучивать сразу» is on", async () => {
      render(<App />);
      await go("#phrases");
      await screen.findByRole("button", { name: "Показать ответ" }, { timeout: 5000 });
      fireEvent.click(screen.getByRole("button", { name: "UK" }));
      fireEvent.click(screen.getByRole("button", { name: "US" }));
      expect(speak).not.toHaveBeenCalled();
      expect(JSON.parse(localStorage.getItem(KEYS.phrases)!).prefs).toMatchObject({ voice: "en-US", autoSpeak: false });

      fireEvent.click(screen.getByRole("button", { name: /Перевод → английский вслух/ }));
      fireEvent.click(screen.getByRole("button", { name: "Сказал — проверить" }));
      expect(speak).not.toHaveBeenCalled();
      // the speaker button on the card still works
      fireEvent.click(screen.getAllByRole("button", { name: /Послушать/ })[0]);
      expect(speak).toHaveBeenCalledTimes(1);
    });

    it("with «Озвучивать сразу» on, flipping in the say-aloud mode speaks the phrase", async () => {
      render(<App />);
      await go("#phrases");
      await screen.findByRole("button", { name: "Показать ответ" }, { timeout: 5000 });
      fireEvent.click(screen.getByRole("button", { name: /Перевод → английский вслух/ }));
      fireEvent.click(screen.getByTestId("auto-speak"));
      expect(JSON.parse(localStorage.getItem(KEYS.phrases)!).prefs.autoSpeak).toBe(true);
      fireEvent.click(screen.getByRole("button", { name: "Сказал — проверить" }));
      expect(speak).toHaveBeenCalledTimes(1);
    });
  });

  it("changing the mode puts the card back on its front, without an answer", async () => {
    render(<App />);
    await go("#phrases");
    fireEvent.click(await screen.findByRole("button", { name: "Показать ответ" }, { timeout: 5000 }));
    expect(screen.getByTestId("grade-3")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Перевод → английский вслух/ }));
    await waitFor(() => expect(screen.queryByTestId("grade-3")).toBeNull());
    expect(screen.getByRole("button", { name: "Сказал — проверить" })).toBeTruthy();
    expect(screen.getByTestId("mode-note").textContent).toMatch(/говоришь фразу/);
    const deck = JSON.parse(localStorage.getItem(KEYS.phrases)!);
    expect(deck.log[today]?.reviews ?? 0).toBe(0);
    expect(deck.cards.every((c: { reps: number }) => c.reps === 0)).toBe(true);
  });

  it("shows a soft dot on the Phrases tab while cards wait, with the count in its name", async () => {
    render(<App />);
    const tab = await screen.findByTestId("nav-phrases", {}, { timeout: 5000 });
    await waitFor(() => expect(tab.getAttribute("aria-label")).toBe("Фразы: ждут повторения — 2"));
    expect(tab.getAttribute("title")).toBe("Фразы: ждут повторения — 2");
    expect(screen.getByTestId("phrases-dot")).toBeTruthy();
    // no number on the tab itself, and no dot while the tab is open
    expect(tab.textContent).toBe("Фразы");
    await go("#phrases");
    await waitFor(() => expect(screen.queryByTestId("phrases-dot")).toBeNull());
    expect(screen.getByTestId("nav-phrases").getAttribute("aria-label")).toBeNull();
  });

  it("has no dot when nothing waits", async () => {
    localStorage.setItem(KEYS.history, JSON.stringify({}));
    render(<App />);
    const tab = await screen.findByTestId("nav-phrases", {}, { timeout: 5000 });
    expect(tab.getAttribute("aria-label")).toBeNull();
    expect(screen.queryByTestId("phrases-dot")).toBeNull();
  });

  it("lists, searches, edits and deletes phrases", async () => {
    render(<App />);
    await go("#phrases");
    fireEvent.click(await screen.findByRole("button", { name: "Все фразы" }, { timeout: 5000 }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "WAY" } });
    expect(screen.getByText("Найдено: 1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Изменить: by the way" }));
    fireEvent.change(screen.getByLabelText("Перевод или заметка", { selector: ".ph-edit input" }), { target: { value: "кстати" } });
    fireEvent.click(screen.getByRole("button", { name: "Сохранить" }));
    expect(screen.getByText("кстати")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Изменить: by the way" }));
    fireEvent.click(screen.getByRole("button", { name: "Удалить" }));
    expect(JSON.parse(localStorage.getItem(KEYS.phrases)!).cards).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Вернуть" }));
    expect(JSON.parse(localStorage.getItem(KEYS.phrases)!).cards).toHaveLength(2);
  });

  it("keeps four tabs: Stats opens inside «План»", async () => {
    render(<App />);
    await go("#stats");
    const nav = await screen.findByRole("navigation", { name: "Вид" }, { timeout: 5000 });
    expect([...nav.querySelectorAll("a")].map((a) => a.textContent)).toEqual(["Сегодня", "Фразы", "Календарь", "План"]);
    expect(nav.querySelector('a[href="#plan"]')!.getAttribute("aria-current")).toBe("true");
    expect(screen.getByRole("link", { name: "Маршрут" }).getAttribute("href")).toBe("#plan");
  });

  it("adds the starter set for the learner's level once, without duplicating phrases already in the deck", async () => {
    const p = JSON.parse(localStorage.getItem(KEYS.profile)!);
    localStorage.setItem(KEYS.profile, JSON.stringify({ ...p, level: "A2" }));
    render(<App />);
    await go("#phrases");
    fireEvent.click(await screen.findByRole("button", { name: "Все фразы" }, { timeout: 5000 }));
    const add = await screen.findByTestId("starter-add", {}, { timeout: 5000 });
    expect(screen.getByRole("heading", { name: "Стартовый набор для уровня A2" })).toBeTruthy();
    fireEvent.click(add);
    const deck = () => JSON.parse(localStorage.getItem(KEYS.phrases)!).cards as { front: string; back: string; tags: string[] }[];
    await waitFor(() => expect(deck().length).toBeGreaterThan(20));
    // "By the way," was in the set and "by the way" was already a card: one card, not two
    expect(deck().filter((c) => c.front.toLowerCase().startsWith("by the way"))).toHaveLength(1);
    expect(deck().find((c) => c.front === "Take your time.")).toMatchObject({ back: "Не торопись.", tags: ["starter", "a2"] });
    expect(await screen.findByText(/Все фразы этого набора уже/)).toBeTruthy();
    expect(screen.queryByTestId("starter-add")).toBeNull();
  }, 15000);
});
