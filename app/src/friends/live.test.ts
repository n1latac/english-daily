// Turning friends on while the background round is still on its way (friends/live.ts).
import { beforeEach, expect, it, vi } from "vitest";
import { MemoryKeyValue } from "../storage";
import type { Source } from "./figures";

let calls: string[], on: boolean, streak: number, hold: Promise<void> | null;
vi.mock("./figures", () => ({ figures: () => ({ streak: 11, until: null, offset: 0, days: [] }) }));
vi.mock("./api", async (real) => ({
  ...(await real<typeof import("./api")>()),
  api: {
    overview: async () => { calls.push("overview"); return { me: on ? { id: "me", name: "Влад", streak, today: true, week: 1 } : null, friends: [], groups: [], reactions: [], invites: [], blocked: [] }; },
    saveName: async () => { calls.push("save"); on = true; },
    publish: async () => { calls.push("publish"); const was = on; await hold; if (was) streak = 11; return was; },
  },
}));
const src = { todayKey: "2026-12-16" } as Source;

async function fresh() {
  vi.resetModules();
  calls = []; on = false; streak = 0; hold = null;
  const kv = new MemoryKeyValue();
  vi.stubGlobal("localStorage", kv);
  kv.setItem("english-daily:auth", JSON.stringify({ user: { id: "me" } }));
  const status = await import("../sync/status");
  status.setSyncStatus({ state: "synced" });
  return import("./live");
}
beforeEach(() => vi.unstubAllGlobals());

it("a round begun before does not write «off» over friends just turned on", async () => {
  const live = await fresh();
  let go!: () => void;
  hold = new Promise((r) => { go = r; });
  const early = live.round(src), begun = live.begin("Влад", () => src);
  await vi.waitFor(() => expect(calls).toEqual(["publish"]));
  hold = null; go();
  await Promise.all([early, begun]);
  expect(calls.slice(calls.indexOf("save"))).toEqual(["save", "publish", "overview"]);
  expect(live.getLive().data?.me?.streak).toBe(11);
});

it("friends turned on elsewhere: the figures go up although they were last known to be off", async () => {
  const live = await fresh();
  await live.round(src, true);
  expect(live.getLive().data?.me).toBeNull();
  on = true;
  await live.round(src, true);
  expect(live.getLive().data?.me?.streak).toBe(11);
});

it("a refused name reaches the screen, and later rounds still run", async () => {
  const live = await fresh();
  const { api } = await import("./api");
  const no = vi.spyOn(api, "saveName").mockRejectedValueOnce(new Error("name"));
  await expect(live.begin("x", () => src)).rejects.toThrow("name");
  no.mockRestore();
  await live.round(src, true);
  expect(calls).toContain("overview");
});
