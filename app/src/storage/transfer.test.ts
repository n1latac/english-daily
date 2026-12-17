import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  applyImport, backupFileName, backupText, decodeShare, encodeShare, exportData, FORMAT, FORMAT_VERSION,
  importLegacyTracker, LEGACY_ACTIVITY, mergeDay, mergeHistory, parseImport, sanitizeProfile, shareUrl, sharePayload, summarize,
} from "./transfer";
import { defaultProfile } from "../profile";
import type { History } from "../types";
import { addCard, answer, emptyDeck, reconcileDay, setPrefs } from "../srs";

const root = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));
const profile = { ...defaultProfile(new Date(2026, 11, 2)), id: "p1", uiLang: "ru" as const };
const history: History = {
  "2026-12-02": { done: { "speak-ai": true, "vocab-anki": false }, minutes: 20, phrases: "a\nb", note: "first" },
  "2026-12-03": { done: { "vocab-anki": true }, minutes: 10 },
};

describe("exportData", () => {
  it("wraps profile and history with format, version and date", () => {
    const b = exportData(profile, history, new Date("2026-12-16T10:00:00Z"));
    expect(b).toMatchObject({ format: FORMAT, version: FORMAT_VERSION, exportedAt: "2026-12-16T10:00:00.000Z" });
    expect(b.profile).toBe(profile);
    expect(b.history).toBe(history);
    expect(backupFileName(new Date(2026, 0, 5))).toBe("english-daily-2026-01-05.json");
  });

  it("round-trips through parseImport", () => {
    const r = parseImport(backupText(profile, history));
    expect(r.ok && r.data).toEqual({ profile, history, source: "backup" });
  });
});

describe("parseImport", () => {
  it("explains what is wrong", () => {
    expect(parseImport("")).toEqual({ ok: false, error: "empty" });
    expect(parseImport("{oops")).toEqual({ ok: false, error: "notJson" });
    expect(parseImport("42")).toEqual({ ok: false, error: "unknownFormat" });
    expect(parseImport("[1,2]")).toEqual({ ok: false, error: "unknownFormat" });
    expect(parseImport('{"hello":"world"}')).toEqual({ ok: false, error: "unknownFormat" });
    expect(parseImport(JSON.stringify({ format: FORMAT, version: 99, profile, history }))).toEqual({ ok: false, error: "newerVersion" });
    expect(parseImport(JSON.stringify({ format: FORMAT, version: "x", profile, history }))).toEqual({ ok: false, error: "unknownFormat" });
    expect(parseImport(JSON.stringify({ format: FORMAT, version: 1, profile: { ...profile, version: 7 }, history }))).toEqual({ ok: false, error: "newerVersion" });
    expect(parseImport(JSON.stringify({ format: FORMAT, version: 1, profile: "nope", history }))).toEqual({ ok: false, error: "badProfile" });
    expect(parseImport(JSON.stringify({ format: FORMAT, version: 1, profile: { level: "Z9" }, history }))).toEqual({ ok: false, error: "badProfile" });
  });

  it("migrates an unversioned { profile, history } file", () => {
    const r = parseImport(JSON.stringify({ profile: { level: "B1", startDate: "2026-11-01" }, history }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.profile).toMatchObject({ version: 1, level: "B1", startDate: "2026-11-01" });
    expect(r.data.history["2026-12-02"].minutes).toBe(20);
  });

  it("survives garbage inside a valid file", () => {
    const r = parseImport(JSON.stringify({
      format: FORMAT, version: 1,
      profile: { ...profile, minutesPerDay: -5, schedule: "x", goals: [1, "travel", "bogus"], startDate: "yesterday", uiLang: "de" },
      history: { "2026-12-02": { done: { a: true }, minutes: "lots" }, junk: 1, "2026-12-04": null },
    }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const d = defaultProfile();
    expect(r.data.profile).toMatchObject({ id: "p1", minutesPerDay: d.minutesPerDay, schedule: d.schedule, goals: ["travel"], startDate: d.startDate, uiLang: d.uiLang });
    expect(r.data.history).toEqual({ "2026-12-02": { done: { a: true }, minutes: 0 } });
  });

  it("routes an old-tracker file to the legacy importer", () => {
    const r = parseImport(JSON.stringify({ start: "2026-12-02", days: { "2026-12-02": { done: { anki: true } } } }));
    expect(r.ok && r.data.source).toBe("legacy");
    expect(r.ok && r.data.history["2026-12-02"].done).toEqual({ "vocab-anki": true });
  });
});

describe("sanitizeProfile", () => {
  it("rejects non-objects and keeps valid fields", () => {
    expect(sanitizeProfile(null)).toBeNull();
    expect(sanitizeProfile([])).toBeNull();
    expect(sanitizeProfile({ ...profile, schedule: [5, 1, 1, 9] })!.schedule).toEqual([1, 5]);
  });
});

describe("mergeHistory", () => {
  it("adds days that exist on one side only", () => {
    const m = mergeHistory({ "2026-12-01": { done: {}, minutes: 5 } }, { "2026-12-02": { done: {}, minutes: 7 } });
    expect(Object.keys(m).sort()).toEqual(["2026-12-01", "2026-12-02"]);
  });

  it("takes the newer record when both have updatedAt", () => {
    const a = { done: { x: true }, minutes: 10, updatedAt: "2026-12-02T10:00:00Z" };
    const b = { done: { y: true }, minutes: 5, updatedAt: "2026-12-02T12:00:00Z" };
    expect(mergeDay(a, b)).toBe(b);
    expect(mergeHistory({ d: a } as History, { d: b } as History).d).toBe(b);
  });

  it("combines marks, minutes, phrases and notes otherwise", () => {
    const m = mergeDay(
      { done: { x: true, y: false }, minutes: 10, phrases: "one\ntwo", note: "laptop" },
      { done: { y: true, z: false }, minutes: 25, phrases: "two\nthree", note: "phone", updatedAt: "2026-12-02T12:00:00Z" },
    );
    expect(m).toEqual({ done: { x: true, y: true }, minutes: 25, phrases: "one\ntwo\nthree", note: "laptop\n\nphone", updatedAt: "2026-12-02T12:00:00Z" });
    expect(mergeDay({ done: {}, minutes: 0, note: "same" }, { done: {}, minutes: 0, note: "same" }).note).toBe("same");
  });

  it("applyImport: replace takes the file, merge keeps this profile", () => {
    const other = { ...profile, id: "p2", level: "B1" as const };
    const incoming = { profile: other, history: { "2026-12-05": { done: {}, minutes: 3 } }, source: "backup" as const };
    expect(applyImport({ profile, history }, incoming, "replace")).toMatchObject({ profile: other, history: incoming.history });
    const m = applyImport({ profile, history }, incoming, "merge");
    expect(m.profile).toBe(profile);
    expect(Object.keys(m.history)).toHaveLength(3);
  });

  it("summarize counts days with something in them", () => {
    expect(summarize({ ...history, "2026-12-09": { done: { a: false }, minutes: 0 } })).toEqual({ days: 2, from: "2026-12-02", to: "2026-12-03" });
    expect(summarize({})).toEqual({ days: 0, from: undefined, to: undefined });
  });
});

describe("importLegacyTracker", () => {
  it("imports the old tracker export (site/data.json shape): 1 day, 9 phrases, speak mapped", () => {
    const json = JSON.parse(readFileSync(new URL("./fixtures/legacy-tracker.json", import.meta.url), "utf8"));
    const r = importLegacyTracker(json)!;
    expect(Object.keys(r.history)).toEqual(["2026-12-02"]);
    const day = r.history["2026-12-02"];
    expect(day.phrases!.split("\n")).toHaveLength(9);
    expect(day.done).toEqual({ "speak-ai": true });
    expect(day.minutes).toBe(20);
    expect(r.profile).toMatchObject({ level: "A2", targetLevel: "B2", minutesPerDay: 60, goals: ["speaking", "work-it"], startDate: "2026-12-02", version: 1 });
    expect(r.source).toBe("legacy");
  });

  it("reads the page's localStorage shape { start, days } and keeps notes", () => {
    const r = importLegacyTracker({
      start: "2026-11-20",
      days: {
        "2026-11-20": { done: { anki: true, listen: true, shadow: false, mystery: true }, note: "tired", minutes: 25 },
        "bad-key": { done: { anki: true } },
        "2026-11-21": "junk",
      },
    })!;
    expect(r.profile.startDate).toBe("2026-11-20");
    expect(r.history).toEqual({
      "2026-11-20": { done: { "vocab-anki": true, "listen-learner-podcast": true, mystery: true }, minutes: 25, note: "tired" },
    });
  });

  it("maps every old task to a real activity", () => {
    const ids = new Set((JSON.parse(readFileSync(root("content/activities.json"), "utf8")) as { id: string }[]).map((a) => a.id));
    for (const [old, id] of Object.entries(LEGACY_ACTIVITY)) expect(ids.has(id), `${old} → ${id}`).toBe(true);
    expect(Object.keys(LEGACY_ACTIVITY).sort()).toEqual(["anki", "grammar", "it", "listen", "review", "series", "shadow", "speak", "writing"]);
  });

  it("refuses things that are not the old tracker", () => {
    expect(importLegacyTracker(null)).toBeNull();
    expect(importLegacyTracker({ days: [] })).toBeNull();
    expect(importLegacyTracker({ profile, history, days: {} })).toBeNull();
  });
});

describe("share link", () => {
  it("compresses into a URL-safe fragment and back", async () => {
    const payload = await encodeShare(profile, history);
    expect(payload).toMatch(/^[A-Za-z0-9_-]+$/);
    const url = shareUrl("https://x.dev/app/#plan", payload);
    expect(url.startsWith("https://x.dev/app/#import=")).toBe(true);
    const r = await decodeShare(sharePayload(new URL(url).hash)!);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.profile).toEqual(profile);
    expect(r.data.history["2026-12-02"].done).toEqual({ "speak-ai": true }); // unticked marks dropped
  });

  it("reports a broken payload instead of throwing", async () => {
    expect(await decodeShare("!!!")).toEqual({ ok: false, error: "unknownFormat" });
    expect(await decodeShare("AAAA")).toEqual({ ok: false, error: "unknownFormat" });
    expect(sharePayload("#today")).toBeNull();
    expect(sharePayload("#import=")).toBeNull();
  });
});

describe("phrase cards in backups (P2-3)", () => {
  const NOW = "2026-12-16T10:00:00.000Z";
  const deck = reconcileDay(emptyDeck(), "2026-12-02", "a — а\nb", NOW);

  it("round-trips the deck through a file and a share link", async () => {
    const d = answer(deck, deck.cards[0].id, 3, "2026-12-16", NOW);
    const r = parseImport(backupText(profile, history, new Date(NOW), d));
    expect(r.ok && r.data.phrases).toEqual(d);
    const s = await decodeShare(await encodeShare(profile, history, d));
    expect(s.ok && s.data.phrases?.cards).toEqual(d.cards);
  });

  it("a v1 file has no deck; one from a newer app is refused", () => {
    const v1 = parseImport(JSON.stringify({ format: FORMAT, version: 1, profile, history }));
    expect(v1.ok && v1.data.phrases).toBeUndefined();
    expect(parseImport(JSON.stringify({ format: FORMAT, version: 2, profile, history, phrases: { version: 9 } }))).toEqual({ ok: false, error: "newerVersion" });
  });

  it("replace takes the file's cards; merge combines them and keeps this device's settings", () => {
    const mine = setPrefs(addCard(emptyDeck(), "mine", "", "2026-12-16", NOW), { newPerDay: 5 });
    const incoming = { profile, history, phrases: deck, source: "backup" as const };
    expect(applyImport({ profile, history, phrases: mine }, incoming, "replace").phrases).toBe(deck);
    const m = applyImport({ profile, history, phrases: mine }, incoming, "merge").phrases;
    expect(m.cards.map((c) => c.front).sort()).toEqual(["a", "b", "mine"]);
    expect(m.prefs.newPerDay).toBe(5);
    // a file without cards: they are rebuilt from the days' phrases on load, settings stay
    const old = applyImport({ profile, history, phrases: mine }, { profile, history, source: "backup" }, "replace").phrases;
    expect(old.cards).toEqual([]);
    expect(old.prefs.newPerDay).toBe(5);
  });
});
