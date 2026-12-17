import { describe, expect, it } from "vitest";
import { buildIcs, parseTime, shouldRemind, type ReminderConfig } from "./remind";

const cfg: ReminderConfig = { time: "19:00", days: [1, 3, 5], title: "t", body: "b", url: "u" };
// 2026-12-16 is a Wednesday
const at = (h: number, m = 0, d = 16) => new Date(2026, 11, d, h, m);

describe("parseTime", () => {
  it("reads HH:MM and rejects the rest", () => {
    expect(parseTime("07:05")).toBe(425);
    expect(parseTime("24:00")).toBeNull();
    expect(parseTime("7:05")).toBeNull();
  });
});

describe("shouldRemind", () => {
  it("fires on a plan day once the time has passed", () => {
    expect(shouldRemind(cfg, at(18, 59))).toBe(false);
    expect(shouldRemind(cfg, at(19, 0))).toBe(true);
    expect(shouldRemind(cfg, at(23, 30))).toBe(true);
  });
  it("stays quiet off-plan, after something was marked and after it was shown", () => {
    expect(shouldRemind(cfg, at(20, 0, 17))).toBe(false); // Thursday
    expect(shouldRemind({ ...cfg, done: "2026-12-16" }, at(20))).toBe(false);
    expect(shouldRemind({ ...cfg, shown: "2026-12-16" }, at(20))).toBe(false);
    expect(shouldRemind({ ...cfg, shown: "2026-12-14" }, at(20))).toBe(true);
  });
});

describe("buildIcs", () => {
  const ics = buildIcs({
    uid: "abc", time: "07:30", days: [1, 3, 5], minutes: 45, from: "2026-12-17",
    summary: "English Daily: английский, 45 мин", description: "План; ссылка, тут: https://example.test/#today",
    url: "https://example.test/#today", now: new Date(Date.UTC(2026, 11, 16, 10, 0, 0)),
  });
  const lines = ics.split("\r\n");
  it("repeats weekly on plan days from the first matching day, with an alarm", () => {
    expect(lines).toContain("RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR");
    expect(lines).toContain("DTSTART:20261218T073000"); // Thu 17 is not a plan day → Fri 18
    expect(lines).toContain("DTEND:20261218T081500");
    expect(lines).toContain("DTSTAMP:20261216T100000Z");
    expect(lines).toContain("TRIGGER:PT0M");
    expect(lines).toContain("UID:abc@english-daily");
  });
  it("escapes text and folds long lines to 75 octets", () => {
    expect(ics.replace(/\r\n /g, "")).toContain("План\\; ссылка\\, тут");
    const enc = new TextEncoder();
    for (const l of lines) expect(enc.encode(l).length).toBeLessThanOrEqual(75);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });
});
