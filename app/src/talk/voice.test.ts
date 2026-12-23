// @vitest-environment jsdom
// Speech recognition with a pretend recogniser, Safari's bad habits included. No microphone.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canListen, joined, listen } from "./voice";

let r: Fake;
class Fake {
  onresult?: (e: unknown) => void; onerror?: (e: unknown) => void; onend?: () => void;
  start = vi.fn(); stop = vi.fn(); abort = vi.fn();
  constructor() { r = this; } // eslint-disable-line @typescript-eslint/no-this-alias
  say(...t: string[]) { this.onresult?.({ results: t.map((transcript) => [{ transcript }]) }); }
}
const w = window as unknown as { webkitSpeechRecognition?: unknown };
const go = () => { const on = { text: vi.fn(), end: vi.fn() }; return { on, h: listen("en-US", on) }; };
beforeEach(() => { vi.useFakeTimers(); w.webkitSpeechRecognition = Fake; });
afterEach(() => { vi.useRealTimers(); delete w.webkitSpeechRecognition; });

describe("listening", () => {
  it("is not there without the browser's support", () => { expect(canListen()).toBe(true); delete w.webkitSpeechRecognition; expect(canListen()).toBe(false); });
  it("joins pieces and drops Safari's repeats", () => {
    expect(joined(["I like", "I like tea", " and  cake"])).toBe("I like tea and cake");
    expect(joined(["Yes", "yes"])).toBe("yes");
    expect(joined(["I", "Ice cream"])).toBe("I Ice cream");
  });
  it("stops by itself after a pause, even when stop() is ignored", () => {
    const { on } = go();
    r.say("I like tea");
    vi.advanceTimersByTime(2500);
    expect(r.stop).toHaveBeenCalled();
    expect(on.end).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1500);
    expect(on.end).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(r.abort).toHaveBeenCalled();
    r.onend?.(); r.say("late");
    expect(on.end).toHaveBeenCalledTimes(1);
    expect(on.text).toHaveBeenCalledTimes(1);
  });
  it("gives up when nothing ever comes", () => { const { on } = go(); vi.advanceTimersByTime(20_000); expect(on.end).toHaveBeenCalledWith("service"); });
  it("tells a closed microphone from a missing service", () => {
    for (const [error, want] of [["not-allowed", "denied"], ["service-not-allowed", "service"], ["no-speech", "none"], ["network", "fail"]]) {
      const { on } = go(); r.onerror?.({ error }); r.onend?.();
      expect(on.end).toHaveBeenCalledWith(want);
    }
  });
  it("lets the microphone go when the page is hidden, and is silent after abort", () => {
    const { on } = go();
    const spy = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    expect([on.end.mock.calls.length, r.abort.mock.calls.length]).toEqual([1, 1]);
    spy.mockRestore();
    const b = go(); b.h.abort(); r.onend?.(); vi.advanceTimersByTime(30_000);
    expect(b.on.end).not.toHaveBeenCalled();
  });
});
