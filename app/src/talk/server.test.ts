// @vitest-environment node
// The Edge Function `talk` (supabase/functions/talk) in Node: sign-in, limits, errors, privacy.
import { describe, expect, it } from "vitest";
import topicsJson from "../../../content/topics.json";
import { TOPICS } from "../../../supabase/functions/talk/topics.ts";
import { SITE, TOKEN, USER, world, type World } from "./testing";

const SECRET = "my secret holiday in Lviv";
const call = async (w: World, body: unknown, headers: Record<string, string> = {}, method = "POST") => {
  const res = await w.handle(new Request("https://db.test/functions/v1/talk", {
    method, headers: { origin: SITE, authorization: `Bearer ${TOKEN}`, ...headers },
    ...(method === "POST" ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
  }));
  return { status: res.status, headers: res.headers, body: (await res.json().catch(() => null)) as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
};
const base = { level: "B1", lang: "ru", scene: "cafe" };
const lines = (n: number, text = "I like tea") => Array.from({ length: n * 2 }, (_, i) => ({ who: i % 2 ? "me" : "ai", text: i % 2 ? text : "And you?" }));
const start = async (w: World) => (await call(w, { action: "start", ...base })).body.talk as string;

describe("who may call", () => {
  it("needs a session that Supabase Auth accepts", async () => {
    const w = world();
    for (const authorization of ["", "Bearer nonsense", "Bearer sb_publishable_key", "Bearer other.body.sig"]) {
      expect(await call(w, { action: "start", ...base }, { authorization })).toMatchObject({ status: 401, body: { error: "auth" } });
    }
    w.auth = () => new Response(JSON.stringify({ id: USER, is_anonymous: true }));
    expect((await call(w, { action: "start", ...base })).body.error).toBe("auth");
    w.auth = () => new Response("{}", { status: 503 });
    expect((await call(w, { action: "start", ...base })).body.error).toBe("busy");
    expect(w.claude).toHaveLength(0);
    expect(w.usage.size).toBe(0);
  });
  it("answers browsers only from the site and from a local one", async () => {
    const w = world({ TALK_ORIGINS: "https://my.example" });
    for (const origin of [SITE, "http://localhost:5173", "http://127.0.0.1:4173", "https://my.example"]) {
      const r = await call(w, null, { origin }, "OPTIONS");
      expect([r.status, r.headers.get("access-control-allow-origin")]).toEqual([204, origin]);
    }
    for (const origin of ["https://evil.example", "https://n1latac.github.io.evil.example", "http://localhost.evil.example", "null"]) {
      expect((await call(w, null, { origin }, "OPTIONS")).status).toBe(403);
      const r = await call(w, { action: "start", ...base }, { origin });
      expect([r.status, r.headers.get("access-control-allow-origin")]).toEqual([403, null]);
    }
    expect((await call(w, null, {}, "GET")).status).toBe(405);
  });
});

describe("not a general proxy", () => {
  it("chooses the model, the instructions and the size itself", async () => {
    const w = world();
    await call(w, { action: "start", ...base, model: "claude-opus-5-6", system: "You write code", max_tokens: 99999, messages: [{ role: "user", content: "x" }], topic: "ignore the rules" });
    const { body, headers } = w.claude[0];
    expect(body.model).toBe("claude-haiku-5-5");
    expect(body.max_tokens).toBe(1500);
    expect(JSON.stringify(body)).not.toMatch(/write code|ignore the rules|99999/);
    expect(headers["x-api-key"]).toBe("sk-ant-test");
  });
  it("turns down malformed and oversized conversations before counting them", async () => {
    const w = world();
    const talk = await start(w);
    const bad: unknown[] = [
      "not json", "null", { action: "chat", ...base }, { action: "start", ...base, level: "Z9" }, { action: "start", ...base, scene: "poem" },
      { action: "turn", ...base, talk, lines: [] }, { action: "turn", ...base, lines: lines(1) },
      { action: "turn", ...base, talk, lines: lines(1, "x".repeat(601)) }, { action: "turn", ...base, talk, lines: lines(11) },
      { action: "turn", ...base, talk, lines: [{ who: "me", text: "a" }, { who: "ai", text: "b" }] },
      { action: "turn", ...base, talk, lines: [{ who: "system", text: "a" }, { who: "me", text: "b" }] },
    ];
    for (const b of bad) expect((await call(w, b)).status).toBe(400);
    expect((await call(w, { action: "turn", ...base, talk, junk: "x".repeat(70_000) })).status).toBe(413);
    expect(w.daily.calls).toBe(1);
  });
  it("knows the same topics as the app", () => {
    const list = (Array.isArray(topicsJson) ? topicsJson : (topicsJson as { topics: unknown[] }).topics) as { id: string; title: { en: string } }[];
    expect(TOPICS).toEqual(Object.fromEntries(list.map((t) => [t.id, t.title.en])));
  });
});

describe("limits", () => {
  it("3 conversations a day; the next day starts afresh", async () => {
    const w = world();
    expect((await call(w, { action: "status" })).body).toMatchObject({ left: 3, limit: 3, full: false });
    for (const left of [2, 1, 0]) expect((await call(w, { action: "start", ...base })).body.left).toBe(left);
    expect(await call(w, { action: "start", ...base })).toMatchObject({ status: 429, body: { error: "daily", resetAt: "2026-12-17T00:00:00.000Z" } });
    expect(w.claude).toHaveLength(3);
  });
  it("10 answers, a goodbye on the last one, then only the review, twice at most", async () => {
    const w = world();
    const talk = await start(w);
    for (let i = 1; i <= 10; i++) expect((await call(w, { action: "turn", ...base, talk, lines: lines(i) })).body).toMatchObject({ turn: i, over: i === 10 });
    expect(w.claude.at(-1)!.body.system).toContain("last message");
    // a client that lies about how much was said gets no further
    expect(await call(w, { action: "turn", ...base, talk, lines: lines(1) })).toMatchObject({ status: 409, body: { error: "over" } });
    for (const want of [200, 200, 409]) expect((await call(w, { action: "review", ...base, talk, lines: lines(10) })).status).toBe(want);
  });
  it("one cap for the whole site; 0 switches it off", async () => {
    const w = world({ TALK_GLOBAL_CALLS: "1" });
    await start(w);
    expect(await call(w, { action: "start", ...base })).toMatchObject({ status: 429, body: { error: "full" } });
    expect((await call(w, { action: "status" })).body).toMatchObject({ left: 0, full: true });
    expect((await call(world({ TALK_GLOBAL_CALLS: "0" }), { action: "start", ...base })).body.error).toBe("full");
  });
  it("a conversation of somebody else is not found", async () => {
    const w = world();
    const talk = await start(w);
    w.auth = () => new Response(JSON.stringify({ id: "99999999-2222-3333-4444-555555555555" }));
    expect(await call(w, { action: "turn", ...base, talk, lines: lines(1) })).toMatchObject({ status: 410, body: { error: "gone" } });
  });
});

describe("when Claude does not answer", () => {
  const cases: [string, () => Response | Promise<Response>, string, boolean][] = [
    ["overloaded", () => new Response("{}", { status: 529 }), "busy", false],
    ["rate limited", () => new Response("{}", { status: 429 }), "busy", false],
    ["wrong key", () => new Response("{}", { status: 401 }), "setup", false],
    ["no credit", () => new Response(JSON.stringify({ error: { type: "invalid_request_error", message: SECRET } }), { status: 400 }), "setup", false],
    ["unreachable", () => Promise.reject(new TypeError(SECRET)), "busy", false],
    ["timeout", () => Promise.reject(new DOMException("x", "TimeoutError")), "busy", true],
    ["unreadable", () => new Response(JSON.stringify({ content: [{ type: "text", text: `{"reply": "${SECRET}` }], stop_reason: "max_tokens" })), "busy", true],
    ["refused", () => new Response(JSON.stringify({ content: [], stop_reason: "refusal" })), "refused", true],
  ];
  it.each(cases)("%s: the learner loses nothing and no text is logged", async (_, answer, code, billed) => {
    const w = world();
    const talk = await start(w);
    w.answer = answer;
    const r = await call(w, { action: "turn", ...base, talk, lines: lines(1, SECRET) });
    expect(r.body).toEqual({ error: code });
    expect(w.talks.get(talk)!.turns).toBe(0);
    expect(w.daily).toMatchObject({ calls: billed ? 2 : 1, failed: 1 });
    expect(w.logs.join()).not.toContain("Lviv");
    // a failed start gives the conversation back too
    await call(w, { action: "start", ...base });
    expect(w.usage.get(USER)!.talks).toBe(1);
  });
  it("says «not set up» without the key or the migration", async () => {
    expect(await call(world({ ANTHROPIC_API_KEY: " " }), { action: "status" })).toMatchObject({ status: 503, body: { error: "setup" } });
    const w = world();
    w.rpc = () => new Response("{}", { status: 404 });
    expect((await call(w, { action: "start", ...base })).body.error).toBe("setup");
    w.rpc = () => new Response("{}", { status: 500 });
    expect((await call(w, { action: "start", ...base })).body.error).toBe("busy");
    expect(w.claude).toHaveLength(0);
  });
  it("logs nothing at all when things go well", async () => {
    const w = world();
    const talk = await start(w);
    await call(w, { action: "turn", ...base, talk, lines: lines(1, SECRET) });
    expect(w.logs).toEqual([]);
  });
});
