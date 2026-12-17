// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { useState } from "react";
import Sheet from "./Sheet";
import { announce } from "./announce";
import { useFirstShow } from "./motion";

afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("useFirstShow", () => {
  it("is true only for the first real key, and never again after a change", () => {
    const { result, rerender } = renderHook(({ k }) => useFirstShow(k), { initialProps: { k: null as string | null } });
    expect(result.current).toBe(false); // loading: nothing shown yet
    rerender({ k: "ready:today" });
    expect(result.current).toBe(true);
    rerender({ k: "ready:stats" });
    expect(result.current).toBe(false);
    rerender({ k: "ready:today" }); // back to the first screen: it is a transition now
    expect(result.current).toBe(false);
  });
});

describe("announce", () => {
  it("speaks through one polite live region and joins messages of the same moment", () => {
    vi.useFakeTimers();
    announce("Done: Podcast");
    announce("Day complete.");
    vi.advanceTimersByTime(100);
    const regions = document.querySelectorAll('[role="status"][aria-live="polite"]');
    expect(regions).toHaveLength(1);
    expect(regions[0].textContent).toBe("Done: Podcast Day complete.");
    announce("Unmarked: Podcast");
    vi.advanceTimersByTime(100);
    expect(regions[0].textContent).toBe("Unmarked: Podcast");
  });
});

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>open</button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Day" closeLabel="Close">
        <button type="button">first inside</button>
        <button type="button">last inside</button>
      </Sheet>
    </>
  );
}

describe("Sheet keyboard", () => {
  it("keeps Tab inside, closes on Escape and gives focus back to the opener", async () => {
    vi.useFakeTimers();
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "open" });
    opener.focus();
    fireEvent.click(opener);
    await act(async () => { vi.advanceTimersByTime(50); });
    const dialog = screen.getByRole("dialog", { name: "Day" });
    // jsdom has no layout: make every control count as visible for the trap
    for (const b of dialog.querySelectorAll("button")) b.getClientRects = () => [{}] as unknown as DOMRectList;
    const close = screen.getByRole("button", { name: "Close" }), last = screen.getByRole("button", { name: "last inside" });

    last.focus();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(document.activeElement).toBe(opener);
    await act(async () => { vi.advanceTimersByTime(500); });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
