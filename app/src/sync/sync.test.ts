import { describe, expect, it } from "vitest";
import { KEYS, MemoryKeyValue } from "../storage";
import { defaultProfile } from "../profile";
import { emptyDeck, newCard, type Card, type Deck } from "../srs";
import type { DayRecord, History, Profile } from "../types";
import { mergeDays, mergeRow, pickCard } from "./merge";
import { applyPull, emptyShadow, fingerprint, markPushed, outbox, stable } from "./queue";
import { assertNoSecrets, readLocal, rowKey, toRows, type Row } from "./rows";
import { loadShadow, syncOnce, type SyncDeps } from "./sync";
import type { Remote } from "./remote";

const TODAY = "2026-12-16";
const day = (done: Record<string, boolean>, minutes: number, updatedAt: string, extra: Partial<DayRecord> = {}): DayRecord => ({ done, minutes, updatedAt, ...extra });
const card = (front: string, reps: number, updatedAt: string): Card => ({ ...newCard([], front, "", TODAY, updatedAt), reps });
const profile = (id: string, extra: Partial<Profile> = {}): Profile => ({ ...defaultProfile(), id, startDate: "2026-12-01", ...extra });

/** A server in memory: rows by key, a clock for server_at. */
class FakeServer implements Remote {
  rows = new Map<string, Row>();
  tick = 0;
  pushes: Row[][] = [];
  down = false;
  constructor(public uid = "u1") {}
  async user() { return { id: this.uid, email: "learner@example.com" }; }
  async pull(since: string) {
    if (this.down) throw new TypeError("Failed to fetch");
    return [...this.rows.values()].filter((r) => !since || (r.serverAt ?? "") > since);
  }
  async push(rows: Row[]) {
    if (this.down) throw new TypeError("Failed to fetch");
    this.pushes.push(rows);
    for (const r of rows) {
      this.tick++;
      // the server keeps jsonb: key order is not preserved
      const data = JSON.parse(stable(r.data)) as Record<string, unknown>;
      this.rows.set(rowKey(r), { ...r, data, serverAt: `2026-12-16T12:00:${String(this.tick).padStart(2, "0")}.000Z` });
    }
  }
}

function device(server: Remote, answer: "local" | "remote" = "local") {
  const kv = new MemoryKeyValue();
  let applied = 0;
  let asked = 0;
  const deps: SyncDeps = {
    remote: server, kv, now: () => "2026-12-16T12:00:00.000Z", today: () => TODAY,
    ask: async () => { asked++; return answer; },
    applied: () => { applied++; },
  };
  const put = (k: string, v: unknown) => kv.setItem(k, JSON.stringify(v));
  const get = <T,>(k: string) => JSON.parse(kv.getItem(k) ?? "null") as T;
  return { kv, deps, put, get, sync: () => syncOnce(deps), get applied() { return applied; }, get asked() { return asked; } };
}

const deckOf = (...cards: Card[]): Deck => ({ ...emptyDeck(), cards });

describe("merge", () => {
  it("a day: the newer copy is the base, done tasks and minutes are united, phrases too", () => {
    const a = day({ vocab: true }, 15, "2026-12-16T08:00:00Z", { note: "old note", phrases: "break the ice" });
    const b = day({ listen: true, vocab: false }, 20, "2026-12-16T09:00:00Z", { note: "new note", phrases: "on the fence" });
    const m = mergeDays(a, b);
    expect(m.done).toEqual({ vocab: true, listen: true });
    expect(m.minutes).toBe(20);
    expect(m.note).toBe("new note");
    expect(m.phrases).toBe("on the fence\nbreak the ice");
    expect(m.updatedAt).toBe("2026-12-16T09:00:00Z");
    expect(mergeDays(b, a)).toEqual(m);
  });

  it("a card: more practice wins, then the later edit", () => {
    expect(pickCard(card("x", 3, "2026-12-01T00:00:00Z"), card("x", 1, "2026-12-10T00:00:00Z")).reps).toBe(3);
    expect(pickCard(card("x", 2, "2026-12-01T00:00:00Z"), card("x", 2, "2026-12-10T00:00:00Z")).updatedAt).toBe("2026-12-10T00:00:00Z");
  });

  it("a card answered on one side survives its deletion on the other", () => {
    const live: Row = { table: "cards", id: "c1", data: card("x", 4, "2026-12-10T00:00:00Z") as never, updatedAt: "" };
    const gone: Row = { table: "cards", id: "c1", data: {}, deleted: true, updatedAt: "" };
    expect(mergeRow(live, gone)).toBe(live);
    expect(mergeRow(gone, live)).toBe(live);
  });

  it("awards keep the earliest date of each, the deck's deleted phrases are united", () => {
    const a: Row = { table: "app_state", id: "awards", data: { v: { first: "2026-12-05", week: "2026-12-12" } }, updatedAt: "" };
    const b: Row = { table: "app_state", id: "awards", data: { v: { first: "2026-12-03", month: "2026-12-14" } }, updatedAt: "" };
    expect(mergeRow(a, b).data.v).toEqual({ first: "2026-12-03", week: "2026-12-12", month: "2026-12-14" });
    const d1: Row = { table: "app_state", id: "deck", data: { removed: ["a"], log: { [TODAY]: { reviews: 3, fresh: 1 } }, prefs: {} }, updatedAt: "" };
    const d2: Row = { table: "app_state", id: "deck", data: { removed: ["b"], log: { [TODAY]: { reviews: 5, fresh: 0 } }, prefs: {} }, updatedAt: "" };
    expect(mergeRow(d1, d2).data).toMatchObject({ removed: ["a", "b"], log: { [TODAY]: { reviews: 5, fresh: 1 } } });
  });
});

describe("queue", () => {
  const r = (id: string, done: Record<string, boolean>): Row => ({ table: "days", id, data: day(done, 10, "2026-12-16T10:00:00Z") as never, updatedAt: "2026-12-16T10:00:00Z" });

  it("holds every row the server doesn't have yet, and lets go of it once pushed", () => {
    let shadow = emptyShadow("u1");
    const rows = [r("2026-12-15", { a: true }), r("2026-12-16", { b: true })];
    expect(outbox(rows, shadow, "now").push).toHaveLength(2);
    shadow = markPushed(shadow, rows);
    expect(outbox(rows, shadow, "now").push).toHaveLength(0);
    const changed = [rows[0], r("2026-12-16", { b: true, c: true })];
    expect(outbox(changed, shadow, "now").push.map((x) => x.id)).toEqual(["2026-12-16"]);
  });

  it("key order does not count as a change", () => {
    const a: Row = { table: "app_state", id: "awards", data: { v: { x: "1", y: "2" } }, updatedAt: "" };
    const b: Row = { table: "app_state", id: "awards", data: { v: { y: "2", x: "1" } }, updatedAt: "" };
    expect(fingerprint(a)).toBe(fingerprint(b));
  });

  it("a card deleted on this device goes out as a tombstone; rows without a time get the time of the change", () => {
    const c = { table: "cards" as const, id: "c1", data: card("x", 0, "2026-12-01T00:00:00Z") as never, updatedAt: "2026-12-01T00:00:00Z" };
    const p: Row = { table: "profiles", id: "me", data: profile("p1") as never, updatedAt: "" };
    let shadow = markPushed(emptyShadow("u1"), [c, p]);
    const changedP = { ...p, data: { ...p.data, minutesPerDay: 45 } };
    const { push, dirty } = outbox([changedP], shadow, "2026-12-16T11:00:00Z");
    expect(push).toContainEqual({ table: "cards", id: "c1", data: {}, deleted: true, updatedAt: "2026-12-16T11:00:00Z" });
    expect(push.find((x) => x.table === "profiles")?.updatedAt).toBe("2026-12-16T11:00:00Z");
    // the first time a change was seen is kept until it is pushed
    shadow = { ...shadow, dirty };
    expect(outbox([changedP], shadow, "2026-12-16T12:00:00Z").push.find((x) => x.table === "profiles")?.updatedAt).toBe("2026-12-16T11:00:00Z");
  });

  it("pull: an unchanged local row takes the server's copy, a changed one is merged", () => {
    const base = r("2026-12-15", { a: true });
    const shadow = markPushed(emptyShadow("u1"), [base]);
    const server = { ...r("2026-12-15", { a: true, b: true }), serverAt: "2026-12-16T12:00:01Z" };
    expect(applyPull([base], [server], shadow).take).toEqual([server]);
    const mineChanged = { ...base, data: day({ a: true, c: true }, 10, "2026-12-16T10:30:00Z") as never };
    const { take, shadow: s2 } = applyPull([mineChanged], [server], shadow);
    expect((take[0].data as unknown as DayRecord).done).toEqual({ a: true, b: true, c: true });
    expect(s2.since).toBe("2026-12-16T12:00:01Z");
  });
});

describe("sync rounds", () => {
  it("first sign-in on a device with data uploads everything; a second device gets it", async () => {
    const server = new FakeServer();
    const a = device(server);
    a.put(KEYS.profile, profile("p1"));
    a.put(KEYS.history, { "2026-12-15": day({ vocab: true }, 15, "2026-12-15T10:00:00Z") } satisfies History);
    a.put(KEYS.phrases, deckOf(card("break the ice", 2, "2026-12-15T10:00:00Z")));
    a.put(KEYS.awards, { first: "2026-12-15" });
    await a.sync();
    expect([...server.rows.keys()].sort()).toEqual(["app_state/awards", "app_state/deck", "cards/" + readLocal(a.kv, TODAY).deck!.cards[0].id, "days/2026-12-15", "profiles/me"].sort());

    const b = device(server);
    await b.sync();
    expect(b.get<Profile>(KEYS.profile).id).toBe("p1");
    expect(b.get<History>(KEYS.history)["2026-12-15"].done).toEqual({ vocab: true });
    expect(b.get<Deck>(KEYS.phrases).cards[0].front).toBe("break the ice");
    expect(b.get(KEYS.awards)).toEqual({ first: "2026-12-15" });
    expect(b.applied).toBe(1);
    expect(b.asked).toBe(0);
    // nothing new: a second round sends nothing
    server.pushes = [];
    await b.sync();
    expect(server.pushes).toEqual([]);
  });

  it("first sign-in merges local days with the cloud without losing either side", async () => {
    const server = new FakeServer();
    const a = device(server);
    a.put(KEYS.profile, profile("p1"));
    a.put(KEYS.history, { "2026-12-15": day({ vocab: true }, 15, "2026-12-15T10:00:00Z"), "2026-12-14": day({ read: true }, 10, "2026-12-14T10:00:00Z") });
    a.put(KEYS.phrases, deckOf(card("on the fence", 1, "2026-12-14T10:00:00Z")));
    await a.sync();

    const b = device(server);
    b.put(KEYS.profile, profile("p1"));
    b.put(KEYS.history, { "2026-12-15": day({ listen: true }, 20, "2026-12-15T18:00:00Z"), "2026-12-16": day({ speak: true }, 5, "2026-12-16T09:00:00Z") });
    b.put(KEYS.phrases, deckOf(card("on the fence", 5, "2026-12-15T10:00:00Z")));
    await b.sync();
    const h = b.get<History>(KEYS.history);
    expect(h["2026-12-15"].done).toEqual({ vocab: true, listen: true });
    expect(h["2026-12-15"].minutes).toBe(20);
    expect(Object.keys(h).sort()).toEqual(["2026-12-14", "2026-12-15", "2026-12-16"]);
    expect(b.get<Deck>(KEYS.phrases).cards[0].reps).toBe(5);

    await a.sync();
    expect(Object.keys(a.get<History>(KEYS.history)).sort()).toEqual(["2026-12-14", "2026-12-15", "2026-12-16"]);
    expect(a.get<Deck>(KEYS.phrases).cards[0].reps).toBe(5);
  });

  it("another learner's profile in the cloud: asks which one stays", async () => {
    const server = new FakeServer();
    const a = device(server);
    a.put(KEYS.profile, profile("p1", { level: "A2" }));
    await a.sync();

    const keepCloud = device(server, "remote");
    keepCloud.put(KEYS.profile, profile("p2", { level: "B1" }));
    await keepCloud.sync();
    expect(keepCloud.asked).toBe(1);
    expect(keepCloud.get<Profile>(KEYS.profile).id).toBe("p1");

    const keepMine = device(server, "local");
    keepMine.put(KEYS.profile, profile("p3", { level: "C1" }));
    await keepMine.sync();
    expect(keepMine.get<Profile>(KEYS.profile).id).toBe("p3");
    expect((server.rows.get("profiles/me")!.data as unknown as Profile).id).toBe("p3");
  });

  it("offline: changes wait in the queue and go out on the next successful round", async () => {
    const server = new FakeServer();
    const a = device(server);
    a.put(KEYS.profile, profile("p1"));
    await a.sync();
    server.down = true;
    a.put(KEYS.history, { "2026-12-16": day({ vocab: true }, 15, "2026-12-16T10:00:00Z") });
    await expect(a.sync()).rejects.toThrow(TypeError);
    expect(server.rows.has("days/2026-12-16")).toBe(false);
    server.down = false;
    await a.sync();
    expect(server.rows.get("days/2026-12-16")?.data).toMatchObject({ done: { vocab: true } });
    expect(loadShadow(a.kv)?.user).toBe("u1");
  });

  it("a deletion on one device reaches the other", async () => {
    const server = new FakeServer();
    const a = device(server);
    a.put(KEYS.profile, profile("p1"));
    const c = card("spill the beans", 0, "2026-12-15T10:00:00Z");
    a.put(KEYS.phrases, deckOf(c));
    await a.sync();
    const b = device(server);
    await b.sync();
    a.put(KEYS.phrases, { ...deckOf(), removed: ["spill the beans"] });
    await a.sync();
    await b.sync();
    expect(b.get<Deck>(KEYS.phrases).cards).toEqual([]);
    expect(b.get<Deck>(KEYS.phrases).removed).toEqual(["spill the beans"]);
  });

  it("the Claude key never leaves the device", async () => {
    const server = new FakeServer();
    const a = device(server);
    const secret = "sk-ant-api03-THIS-IS-A-TEST-KEY-1234567890";
    a.put(KEYS.profile, profile("p1"));
    a.kv.setItem(KEYS.claudeKey, secret);
    a.put(KEYS.writingPrefs, { provider: "claude", model: "claude-haiku-5-5", ltConsent: false });
    await a.sync();
    const sent = JSON.stringify(server.pushes);
    expect(sent).not.toContain(secret);
    expect(sent).not.toContain("claude-key");
    expect(toRows(readLocal(a.kv, TODAY)).some((r) => JSON.stringify(r).includes(secret))).toBe(false);
    // and if it ever got into a synced value, the push is refused
    const leaked: Row = { table: "app_state", id: "writing_prefs", data: { v: { note: secret } }, updatedAt: "" };
    expect(() => assertNoSecrets([leaked], a.kv)).toThrow();
  });
});
