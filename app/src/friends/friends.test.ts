import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryKeyValue } from "../storage";
import { defaultProfile } from "../profile";
import { addDays, stats } from "../engine";
import type { Content, DateKey, History, Profile } from "../types";
import topics from "../content-stub/topics.json";
import activities from "../content-stub/activities.json";
import stages from "../content-stub/stages.json";
import { figures, streakUntil, WINDOW, type Source } from "./figures";
import { DAYS, FINISH, herLine, link, myLine, node, pins, VIEW, way } from "./route";
import { failOf, KINDS, type Member } from "./api";
import { goodName, initial, tidy } from "./parts";
import { frT } from "./strings";

const TODAY = "2026-12-16"; // a Wednesday
const content = { topics, activities, stages } as unknown as Content;
const profile: Profile = { ...defaultProfile(), id: "p", startDate: "2026-11-02", schedule: [1, 2, 3, 4, 5], weekendStyle: "off" };
const did = (...keys: DateKey[]): History => Object.fromEntries(keys.map((k) => [k, { done: { x: true }, minutes: 10, note: "SECRET", phrases: "SECRET" }]));
const src = (history: History, p = profile, today = TODAY): Source => ({ profile: p, history, content, todayKey: today, stats: stats(history, p, content, today) });

describe("what is sent", () => {
  it("dates with practice within 45 days, the streak, the offset, and nothing else", () => {
    const h = { ...did("2026-10-01", addDays(TODAY, -(WINDOW - 1)), addDays(TODAY, -WINDOW), "2026-12-15", TODAY), "2026-12-14": { done: { x: false }, minutes: 0 } };
    const f = figures(src(h), 120);
    expect(f.days).toEqual([addDays(TODAY, -44), "2026-12-15", TODAY]);
    expect(f.offset).toBe(120);
    expect(Object.keys(f).sort()).toEqual(["days", "offset", "streak", "until"]);
    expect(JSON.stringify(f)).not.toContain("SECRET");
  });

  it("the streak holds through the weekend and until the freeze runs out, then ends", () => {
    const s = src(did("2026-12-14", "2026-12-15", TODAY));
    const until = streakUntil(s)!;
    expect(until > TODAY).toBe(true);
    // checked against the engine day by day
    expect(stats(s.history, profile, content, until).streak).toBeGreaterThan(0);
    expect(stats(s.history, profile, content, addDays(until, 1)).streak).toBe(0);
  });

  it("no streak, no date", () => {
    expect(streakUntil(src({}))).toBeNull();
    expect(figures(src({}))).toMatchObject({ streak: 0, until: null, days: [] });
  });
});

describe("the route of a group", () => {
  it("start, 30 days and the finish fit the picture, each one step from the last", () => {
    expect(FINISH).toBe(DAYS + 1);
    for (let i = 0; i <= FINISH; i++) {
      const [x, y] = node(i);
      expect(x > 0 && x < VIEW.w && y > 0 && y < VIEW.h).toBe(true);
      if (i) expect(Math.hypot(x - node(i - 1)[0], y - node(i - 1)[1])).toBeLessThanOrEqual(56);
      if (i < FINISH) expect(link(i)).toMatch(/^M/);
    }
  });
  it("a walk passes every stop between, both ways, and turns inside the picture", () => {
    const go = way(6, 10);
    expect(go[0]).toEqual(node(6));
    expect(go.at(-1)).toEqual(node(10));
    expect(go).toContainEqual(node(8));
    expect(way(10, 6)[0]).toEqual(node(10));
    expect(way(4, 4)).toEqual([node(4)]);
    for (const [x] of way(0, FINISH)) expect(x > 0 && x < VIEW.w).toBe(true);
  });
  const m = (id: string, done: number, me = false): Member => ({ id, name: id, done, today: false, me, reacted: null });
  it("a crowd on one stop: two and a number, the learner always among them and on top", () => {
    const [p] = pins([m("me", 5, true), m("a", 5), m("b", 5), m("c", 5), m("d", 5)]);
    expect(p.members.map((x) => x.id)).toEqual(["a", "me"]);
    expect(p.more).toBe(3);
    expect(pins([m("a", 1), m("me", 1, true), m("b", 1)])[0]).toMatchObject({ more: 0 });
    expect(pins([m("a", 9), m("me", 2, true)]).map((x) => x.at)).toEqual([2, 9]);
  });
  it("the two lines meet at one point", () => {
    expect(herLine.some(([x, y]) => x === myLine.at(-1)![0] && y === myLine.at(-1)![1])).toBe(true);
  });
});

describe("names", () => {
  it("the same rule as on the server", () => {
    for (const ok of ["Аня", "Anna-Maria", "O'Neil", " Боря  Л. ", "李", "😀"]) expect(goodName(ok)).toBe(true);
    for (const bad of ["", "   ", "a@b.c", "http://x", "<b>", "a\u202eb", "a\u200bb", "x".repeat(25), "#1"]) expect(goodName(bad)).toBe(false);
    expect(goodName("x".repeat(40), 40)).toBe(true);
    expect(tidy("  a \n b ")).toBe("a b");
    expect(initial("аня")).toBe("А");
    expect(initial("😀x")).toBe("😀");
  });
});

describe("failures", () => {
  it("are told apart", () => {
    expect(failOf({ message: "friends_limit", code: "P0001" }, 400)).toBe("limit");
    expect(failOf({ message: "Could not find the function", code: "PGRST202" }, 404)).toBe("missing");
    expect(failOf({ message: "permission denied for function friends_overview", code: "42501" }, 401)).toBe("auth");
    expect(failOf({ message: "TypeError: Failed to fetch", code: "" }, 0)).toBe("net");
    expect(failOf({ message: "boom" }, 500)).toBe("other");
  });
  it("and each has words in three languages", () => {
    for (const lang of ["ru", "uk", "en"] as const) {
      const t = frT(lang);
      for (const f of ["net", "missing", "auth", "off", "name", "limit", "rate", "unknown", "other"] as const) expect(t(`err.${f}`, { n: 24 })).not.toContain("{");
      for (const k of KINDS) expect(t(`k.${k}`).length).toBeGreaterThan(2);
    }
  });
});

describe("an invite that waits", () => {
  const TOKEN = "AbCdEf0123456789_-xyzQ";
  const page = (search: string, hash: string) => {
    const loc = { pathname: "/english-daily/", search, hash, reload: vi.fn() };
    vi.stubGlobal("location", loc);
    vi.stubGlobal("history", { replaceState: (_: unknown, __: string, url: string) => { const u = new URL(url, "https://x.y"); loc.search = u.search; loc.hash = u.hash; } });
    vi.stubGlobal("addEventListener", vi.fn());
    return loc;
  };
  const load = async (on = true) => {
    vi.resetModules();
    const kv = new MemoryKeyValue();
    if (on) kv.setItem("english-daily:friends-preview", "1");
    vi.stubGlobal("localStorage", kv);
    vi.doMock("../sync/config", async (orig) => ({ ...(await orig<object>()), SYNC_ENABLED: true }));
    return { kv, c: await import("./config") };
  };
  beforeEach(() => { vi.unstubAllGlobals(); });

  it("comes in with the email link, leaves the address, keeps the sign-in tokens", async () => {
    const loc = page(`?invite=${TOKEN}`, "#access_token=a&refresh_token=b");
    const { c } = await load();
    c.captureInvite();
    expect(loc.search).toBe("");
    expect(loc.hash).toBe("#access_token=a&refresh_token=b");
    expect(c.getPending()).toBe(`#/i/${TOKEN}`);
    expect(c.inviteQuery()).toBe(`?invite=${TOKEN}`);
  });
  it("only a token or the friends screen can be waited for, and not for ever", async () => {
    page("", "");
    const { c } = await load();
    for (const bad of ["#/i/x", "https://evil.example", "#/i/<script>aaaaaaaaaaaaaaaaa"]) { c.setPending(bad); expect(c.getPending()).toBeNull(); }
    c.setPending("#friends"); expect(c.getPending()).toBe("#friends"); expect(c.inviteQuery()).toBe("");
    c.setPending(`#/i/${TOKEN}`, Date.now() - 8 * 86_400_000); expect(c.getPending()).toBeNull();
  });
  it("means nothing while the flag is off", async () => {
    page(`?invite=${TOKEN}`, "");
    const { c } = await load(false);
    expect(c.FRIENDS_ENABLED).toBe(false);
    expect(c.inviteToken(`#/i/${TOKEN}`)).toBeNull();
    c.captureInvite();
    expect(c.getPending()).toBeNull();
  });
});

describe("a pasted invite", () => {
  it("is found in a whole message, whatever the site's address", async () => {
    const { pastedInvite } = await import("./copy");
    expect(pastedInvite("Давай! https://n1latac.github.io/english-daily/#/i/AbC-_0123456789xyz")).toBe("#/i/AbC-_0123456789xyz");
    expect(pastedInvite("https://n1latac.github.io/english-daily/")).toBeNull();
    expect(pastedInvite("#/i/short")).toBeNull();
    expect(pastedInvite(`#/i/${"a".repeat(65)}`)).toBeNull();
  });
});
