import { describe, expect, it } from "vitest";
import {
  buildSnapshot, decodeSnapshot, DEFAULT_CHOICE, encodeSnapshot, mapActive, mapStart, MAX_URL, packSnapshot,
  ROUTE, sanitizeSnapshot, snapshotPayload, snapshotUrl, type ShareChoice, type ShareSource,
} from "./snapshot";
import { recentPhrases, shareSource } from "./source";
import { packJson, unpackText } from "../storage/transfer";
import { addDays, daysBetween, dowOf } from "../engine/date";
import { defaultProfile } from "../profile";
import type { History } from "../types";

const BASE = "https://example.org/english-daily/";
const ALL: ShareChoice = { name: "Vlad", streak: true, hours: true, map: true, level: true, phrases: ["to get the hang of it", "I'm running late"] };

function source(over: Partial<ShareSource> = {}): ShareSource {
  return {
    today: "2026-12-16", lang: "ru", startDate: "2026-01-12", level: "A2", targetLevel: "B2",
    streak: 12, bestStreak: 30, totalMinutes: 4321, activeDays: 140,
    day: (k) => (["f", "p", "m", "r"] as const)[daysBetween("2026-01-12", k) % 4],
    ...over,
  };
}

describe("buildSnapshot", () => {
  it("by default carries only the streak and hours", () => {
    const s = buildSnapshot(source(), DEFAULT_CHOICE);
    expect(s).toEqual({ v: 1, d: "2026-12-16", l: "ru", s: { c: 12, b: 30 }, h: { m: 4321, a: 140 } });
  });

  it("starts the map on a Monday, at most 52 weeks back, never before the plan's week", () => {
    const s = buildSnapshot(source(), ALL);
    expect(dowOf(s.map!.f)).toBe(1);
    expect(s.map!.f).toBe(mapStart(source(), 52));
    expect(s.map!.s).toHaveLength(daysBetween(s.map!.f, "2026-12-16") + 1);
    const young = buildSnapshot(source({ startDate: "2026-12-10", day: (k) => (k < "2026-12-10" ? "-" : "f") }), ALL);
    expect(young.map).toEqual({ f: "2026-12-07", s: "---ffff" + "fffffff".slice(0, 3) });
    expect(mapActive(young.map!.s)).toBe(7);
  });

  it("trims and dedupes phrases and the name", () => {
    const s = buildSnapshot(source(), { ...DEFAULT_CHOICE, name: "  Vlad   P.  ", phrases: ["a  b", "a b", " ", "c"] });
    expect(s.n).toBe("Vlad P.");
    expect(s.ph).toEqual(["a b", "c"]);
    expect(buildSnapshot(source(), { ...DEFAULT_CHOICE, name: "   " }).n).toBeUndefined();
  });
});

describe("encode / decode", () => {
  it("round-trips through the link", async () => {
    const s = buildSnapshot(source(), ALL);
    const url = snapshotUrl(`${BASE}#today`, await encodeSnapshot(s));
    expect(url.startsWith(`${BASE}${ROUTE}`)).toBe(true);
    const payload = snapshotPayload(new URL(url).hash)!;
    expect(await decodeSnapshot(payload)).toEqual(s);
  });

  it("refuses broken payloads and other hashes", async () => {
    expect(await decodeSnapshot("not-a-payload")).toBeNull();
    expect(await decodeSnapshot(await packJson({ hello: 1 }))).toBeNull();
    expect(await decodeSnapshot(await packJson({ v: 99, d: "2026-12-16" }))).toBeNull();
    expect(snapshotPayload("#today")).toBeNull();
    expect(snapshotPayload("#/p/")).toBeNull();
    expect(snapshotPayload("#import=abc")).toBeNull();
    expect(snapshotPayload("#/p/abc")).toBe("abc");
  });

  it("keeps only known, valid fields from a hand-made link", () => {
    const s = sanitizeSnapshot({
      v: 1, d: "2026-12-16", l: "xx", n: 5, note: "secret", s: { c: -1 }, h: { m: 60, a: "x" },
      map: { f: "2026-12-14", s: "ffZ" }, lv: { a: "A2", b: "Z9" }, ph: ["ok", 3, ""], days: { "2026-12-16": { note: "x" } },
    });
    expect(s).toEqual({ v: 1, d: "2026-12-16", l: "en", h: { m: 60, a: 0 }, ph: ["ok"] });
    expect(sanitizeSnapshot({ v: 1, d: "2026-12-16", map: { f: "2026-12-14", s: "ffpm" } })!.map).toEqual({ f: "2026-12-14", s: "ffp" });
  });
});

describe("long links", () => {
  it("cuts the map to fewer weeks and says so", async () => {
    // random-looking days compress badly, like a real year
    const day = (k: string) => {
      let h = 2166136261;
      for (const c of k) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
      return "fpmr"[(h >>> 13) % 4] as "f";
    };
    const choice = { ...ALL, phrases: [] };
    const full = await packSnapshot(source({ day }), choice, BASE, 10_000);
    expect(full.mapWeeks).toBeNull();
    const max = full.url.length - 40;
    const p = await packSnapshot(source({ day }), choice, BASE, max);
    expect(p.url.length).toBeLessThanOrEqual(max);
    expect(p.mapWeeks).not.toBeNull();
    expect(p.snapshot.map!.s.length).toBeLessThanOrEqual(p.mapWeeks! * 7);
    expect(p.droppedPhrases).toBe(0);
  });

  it("leaves a short link as it is", async () => {
    const p = await packSnapshot(source(), ALL, BASE);
    expect(p.url.length).toBeLessThanOrEqual(MAX_URL);
    expect(p.mapWeeks).toBeNull();
    expect(p.snapshot.ph).toEqual(ALL.phrases);
  });

  it("drops the last phrases when even the shortest map does not fit", async () => {
    const phrases = Array.from({ length: 12 }, (_, i) => `${i} ${"word ".repeat(20)}`.replace(/word/g, () => Math.random().toString(36).slice(2, 7)));
    const p = await packSnapshot(source(), { ...ALL, phrases }, BASE, 900);
    expect(p.url.length).toBeLessThanOrEqual(900);
    expect(p.droppedPhrases).toBeGreaterThan(0);
    expect(p.snapshot.ph ?? []).toEqual(phrases.slice(0, 12 - p.droppedPhrases).map((s) => s.trim()));
  });
});

describe("notes never leave", () => {
  const profile = { ...defaultProfile(new Date(2026, 11, 1)), id: "n", name: "Vlad", level: "A2" as const };
  const history: History = {};
  for (let i = 0; i < 16; i++) {
    history[addDays("2026-12-01", i)] = { done: { x: true }, minutes: 30, phrases: `phrase ${i}\nshared ${i}`, note: `SECRET-NOTE-${i} my private diary` };
  }
  const state = {
    todayKey: "2026-12-16", profile, history,
    stats: { planDay: 16, streak: 16, bestStreak: 16, activeDays: 16, fullDays: 16, totalMinutes: 480, phrases: 32, weeks: [], freezes: 2, frozen: [], comebacks: 0 },
    status: () => "full" as const,
  };

  it("are not in the snapshot even with every option and every phrase ticked", async () => {
    const phrases = recentPhrases(history, state.todayKey, 100);
    expect(phrases).toHaveLength(32);
    expect(phrases[0]).toBe("phrase 15");
    const p = await packSnapshot(shareSource(state), { ...ALL, phrases }, BASE);
    const text = await unpackText(snapshotPayload(new URL(p.url).hash)!);
    expect(text).not.toMatch(/SECRET|diary|note/i);
    expect(JSON.stringify(p.snapshot)).not.toMatch(/SECRET|diary/);
  });

  it("are not taken as phrases", () => {
    const h: History = { "2026-12-16": { done: {}, minutes: 0, note: "SECRET" } };
    expect(recentPhrases(h, "2026-12-16")).toEqual([]);
  });
});
