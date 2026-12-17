// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import App from "../App";
import { KEYS } from "../storage";
import { keyOf } from "../engine";
import { LANG_KEY, pathLang } from "./lang";
import { renderLanding, seo } from "./prerender";

const go = (hash: string) => act(async () => { location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); });
const profile = (uiLang = "ru") => localStorage.setItem(KEYS.profile, JSON.stringify({
  version: 1, id: "x", uiLang, level: "B1", targetLevel: "B2", goals: ["travel"], interests: [],
  minutesPerDay: 30, schedule: [1, 2, 3, 4, 5], weekendStyle: "off", startDate: keyOf(new Date()), tools: [],
}));

describe("landing", () => {
  beforeEach(() => {
    localStorage.clear(); location.hash = "";
    Object.defineProperty(navigator, "language", { value: "ru-RU", configurable: true });
  });
  afterEach(cleanup);

  it("a new visitor sees the landing at once; «Составить мой план» opens the onboarding", async () => {
    render(<App />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(/Английский/);
    const cta = screen.getAllByRole("link", { name: /Составить мой план/ })[0];
    expect(cta.getAttribute("href")).toBe("#start");
    fireEvent.click(cta);
    expect(localStorage.getItem(LANG_KEY)).toBe("ru");
    await go("#start");
    expect(await screen.findByText("Шаг 1 из 7", {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.queryByTestId("landing")).toBeNull();
  });

  it("the language chosen on the landing is the onboarding's language", async () => {
    localStorage.setItem(LANG_KEY, "uk");
    render(<App />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(/Англійська/);
    await go("#start");
    expect(await screen.findByText("Крок 1 з 7", {}, { timeout: 5000 })).toBeTruthy();
  });

  it("the demo day counts when every task is ticked", () => {
    render(<App />);
    const boxes = screen.getAllByTestId("ln-demo-task");
    expect(screen.getByText("6 дней подряд")).toBeTruthy();
    boxes.forEach((b) => fireEvent.click(b));
    expect(screen.getByText("День засчитан!")).toBeTruthy();
    expect(screen.getByText("7 дней подряд")).toBeTruthy();
  });

  it("with a profile: Today, no landing; #about shows it with a way back", async () => {
    profile("en");
    render(<App />);
    expect(await screen.findByText("Today's plan")).toBeTruthy();
    expect(screen.queryByTestId("landing")).toBeNull();
    await go("#about");
    expect(screen.getByTestId("landing")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: /Open Today/ })[0].getAttribute("href")).toBe("#today");
    expect(screen.queryByTestId("landing-cta")).toBeNull();
  });

  it("#privacy in the visitor's language, and for a profile in the profile's one", async () => {
    location.hash = "#privacy";
    render(<App />);
    expect(screen.getByRole("heading", { level: 1, name: "Конфиденциальность" })).toBeTruthy();
    expect(screen.getByText(/нет сервера, аккаунтов, аналитики и cookies/)).toBeTruthy();
    cleanup();
    profile("en");
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1, name: "Privacy" }, { timeout: 5000 })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Back/ }).getAttribute("href")).toBe("#settings");
  });
});

describe("prerender", () => {
  it("renders each language with its own texts and links between them", () => {
    for (const [lang, h1] of [["ru", "Английский"], ["uk", "Англійська"], ["en", "English"]] as const) {
      const html = renderLanding(lang);
      expect(html).toContain(h1);
      expect(html).toContain('href="#start"');
      expect(html).toMatch(/hreflang="en"/i);
      expect(seo(lang).title).toMatch(/English Daily/);
      expect(seo(lang).description.length).toBeLessThan(170);
    }
  });

  it("knows the language of /en/ and /uk/", () => {
    const b = import.meta.env.BASE_URL;
    expect(pathLang(b)).toBeNull();
    expect(pathLang(`${b}en/`)).toBe("en");
    expect(pathLang(`${b}uk/index.html`)).toBe("uk");
    expect(pathLang(`${b}english/`)).toBeNull();
  });
});
