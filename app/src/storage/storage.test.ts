import { describe, expect, it } from "vitest";
import { browserKeyValue, KEYS, LocalStorage, MemoryKeyValue, migrateHistory, migrateProfile } from "./index";
import { defaultProfile } from "../profile";

describe("profile migrations", () => {
  it("upgrades an unversioned profile to v1 and keeps known fields", () => {
    const p = migrateProfile({ level: "B1", minutesPerDay: 30, startDate: "2026-12-02" })!;
    expect(p.version).toBe(1);
    expect(p.level).toBe("B1");
    expect(p.minutesPerDay).toBe(30);
    expect(p.startDate).toBe("2026-12-02");
    expect(typeof p.id).toBe("string");
    expect(p.schedule.length).toBeGreaterThan(0);
  });

  it("refuses profiles from a newer app and garbage", () => {
    expect(migrateProfile({ version: 99 })).toBeNull();
    expect(migrateProfile("x")).toBeNull();
    expect(migrateProfile(null)).toBeNull();
  });

  it("cleans history records", () => {
    const h = migrateHistory({ "2026-12-02": { done: { a: true }, phrases: "hi" }, bad: {}, "2026-12-03": 5 });
    expect(h).toEqual({ "2026-12-02": { done: { a: true }, minutes: 0, phrases: "hi" } });
  });
});

describe("LocalStorage", () => {
  it("round-trips profile and history", async () => {
    const s = new LocalStorage(new MemoryKeyValue());
    expect(await s.loadProfile()).toBeNull();
    const p = defaultProfile(new Date(2027, 0, 4));
    await s.saveProfile(p);
    await s.saveHistory({ "2027-01-04": { done: { x: true }, minutes: 10 } });
    expect(await s.loadProfile()).toEqual(p);
    expect((await s.loadHistory())["2027-01-04"].minutes).toBe(10);
    await s.clear();
    expect(await s.loadProfile()).toBeNull();
    expect(await s.loadHistory()).toEqual({});
  });

  it("writes back a migrated profile", async () => {
    const kv = new MemoryKeyValue();
    kv.setItem(KEYS.profile, JSON.stringify({ level: "A1" }));
    await new LocalStorage(kv).loadProfile();
    expect(JSON.parse(kv.getItem(KEYS.profile)!).version).toBe(1);
  });

  it("survives broken JSON", async () => {
    const kv = new MemoryKeyValue();
    kv.setItem(KEYS.profile, "{oops");
    expect(await new LocalStorage(kv).loadProfile()).toBeNull();
  });
});

describe("browserKeyValue", () => {
  it("falls back to memory when localStorage is blocked", async () => {
    const g = globalThis as { localStorage?: unknown };
    const had = Object.getOwnPropertyDescriptor(g, "localStorage");
    Object.defineProperty(g, "localStorage", { configurable: true, get() { throw new Error("SecurityError"); } });
    try {
      const kv = browserKeyValue();
      expect(kv).toBeInstanceOf(MemoryKeyValue);
      const s = new LocalStorage();
      await s.saveHistory({ "2027-01-04": { done: {}, minutes: 5 } });
      expect((await s.loadHistory())["2027-01-04"].minutes).toBe(5);
    } finally {
      if (had) Object.defineProperty(g, "localStorage", had); else delete g.localStorage;
    }
  });

  it("keeps working when saving throws", async () => {
    const kv = new MemoryKeyValue();
    kv.setItem = () => { throw new Error("QuotaExceeded"); };
    await expect(new LocalStorage(kv).saveProfile({} as never)).resolves.toBeUndefined();
  });
});
