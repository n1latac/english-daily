// @vitest-environment jsdom
// The first value inside the app (UX audit, proposal 2): skip the onboarding → the day opens with
// «5 phrases from the starter set» → five cards here → the task is marked and the day is back.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import App from "../App";
import { KEYS } from "../storage";
import { STARTER_ID } from "../engine";

const go = (hash: string) => act(async () => { location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); });

describe("Starter phrases in the app", () => {
  beforeEach(() => {
    localStorage.clear(); location.hash = "#start";
    Object.defineProperty(navigator, "language", { value: "ru-RU", configurable: true });
  });
  afterEach(cleanup);

  it("goes from «Skip» to a marked first task without leaving the app", async () => {
    render(<App />);
    fireEvent.click(await screen.findByTestId("ob-skip", {}, { timeout: 5000 }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem(KEYS.profile)!).starterUntil).toBeTruthy());

    const open = await screen.findByTestId("starter-open", {}, { timeout: 5000 });
    expect(open.getAttribute("href")).toBe("#starter");
    expect(screen.getAllByTestId("task")[0].getAttribute("data-id")).toBe(STARTER_ID);

    await go("#starter");
    await screen.findByTestId("starter-card", {}, { timeout: 5000 });
    for (let i = 0; i < 5; i++) {
      fireEvent.click(screen.getByTestId("starter-show"));
      fireEvent.click(screen.getByTestId("starter-next"));
    }
    await waitFor(() => expect(location.hash).toBe("#today"));
    await waitFor(() => {
      const deck = JSON.parse(localStorage.getItem(KEYS.phrases)!);
      expect(deck.cards).toHaveLength(5);
      expect(deck.cards.every((c: { tags: string[] }) => c.tags.includes("starter"))).toBe(true);
      const h = JSON.parse(localStorage.getItem(KEYS.history)!);
      expect(Object.values(h).some((r) => (r as { done: Record<string, boolean> }).done[STARTER_ID])).toBe(true);
    });
  });

  it("does not add duplicates when a session is opened again", async () => {
    render(<App />);
    fireEvent.click(await screen.findByTestId("ob-skip", {}, { timeout: 5000 }));
    await screen.findByTestId("starter-open", {}, { timeout: 5000 });
    await go("#starter");
    await screen.findByTestId("starter-card", {}, { timeout: 5000 });
    fireEvent.click(screen.getByTestId("starter-show"));
    fireEvent.click(screen.getByTestId("starter-next"));
    await go("#today");
    await go("#starter");
    await screen.findByTestId("starter-card", {}, { timeout: 5000 });
    for (let i = 0; i < 5; i++) {
      fireEvent.click(screen.getByTestId("starter-show"));
      fireEvent.click(screen.getByTestId("starter-next"));
    }
    await waitFor(() => expect(location.hash).toBe("#today"));
    await waitFor(() => {
      const fronts = JSON.parse(localStorage.getItem(KEYS.phrases)!).cards.map((c: { front: string }) => c.front);
      expect(fronts).toHaveLength(6);
      expect(new Set(fronts).size).toBe(6);
    });
  });
});
