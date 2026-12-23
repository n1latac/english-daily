// The conversation on the device: its steps, storage, parsing, both clients, texts, statistics.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerJson, cleanLines, parseReply, parseReview, systemPrompt } from "../../../supabase/functions/talk/core.ts";
import { KEYS, MemoryKeyValue, migrateHistory } from "../storage";
import { backupText, mergeDay } from "../storage/transfer";
import { defaultProfile } from "../profile";
import { addTalkStats } from "../writing/record";
import { writingStats } from "../writing";
import { keyPartner, quota, serverPartner, TalkError } from "./api";
import { answers, finish, hear, loadTalk, loadTalkPrefs, MAX_TURNS, newTalk, phase, saveTalk, say, statsOf, unsay, useTalkStore, type Talk } from "./session";
import { TALK_KEYS, talkT, whenText } from "./strings";
import { claudeAnswer, REVIEW, world, TOKEN, SITE } from "./testing";

const fresh = () => newTalk({ level: "B1", lang: "ru", scene: "cafe" }, "key", "2026-12-16");
const upTo = (n: number) => { let t = hear(fresh(), { text: "Hi?", hints: ["I…"] }); for (let i = 0; i < n; i++) t = hear(say(t, `answer ${i}`), { text: "And?", hints: [] }); return t; };
const code = (p: Promise<unknown>) => p.then(() => "none", (e) => (e instanceof TalkError ? e.code : "other"));
const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }));

describe("steps", () => {
  it("goes opening → answer → reply → … → review by itself after the last answer", () => {
    expect(phase(fresh())).toBe("opening");
    const t = upTo(1);
    expect(phase(t)).toBe("answer");
    expect(say(t, "   ")).toBe(t);
    expect(phase(say(t, "yes"))).toBe("reply");
    expect(say(say(t, "yes"), "again").lines).toHaveLength(4);
    expect(phase(upTo(MAX_TURNS - 1))).toBe("answer");
    expect(phase(upTo(MAX_TURNS))).toBe("review");
    expect(phase(finish(t))).toBe("review");
  });
  it("takes an unanswered line back", () => {
    const [t, text] = unsay(say(upTo(1), "oops"));
    expect([text, answers(t), phase(t)]).toEqual(["oops", 1, "answer"]);
  });
});

describe("storage", () => {
  let kv: MemoryKeyValue;
  beforeEach(() => { kv = new MemoryKeyValue(); useTalkStore(kv); });
  it("keeps the conversation and drops a damaged one; voice is off by default", () => {
    const t = upTo(2);
    saveTalk(t);
    expect(loadTalk()).toMatchObject({ lines: t.lines, scene: "cafe", via: "key" });
    for (const bad of ["{", "null", JSON.stringify({ ...t, scene: "x" }), JSON.stringify({ ...t, lines: [{ who: "me", text: "x" }] }), JSON.stringify({ ...t, review: 1 })]) {
      kv.setItem(KEYS.talk, bad);
      expect(loadTalk()).toBeNull();
    }
    expect(loadTalkPrefs()).toEqual({ aloud: false, mic: false });
  });
  it("gives numbers, never words, to the history and the backup", () => {
    const t: Talk = { ...finish(say(upTo(1), "my secret")), review: parseReview(REVIEW, [])! };
    const talk = addTalkStats(undefined, statsOf(t)!);
    const history = migrateHistory({ "2026-12-16": { done: {}, minutes: 0, talk } });
    expect(history["2026-12-16"].talk).toEqual({ texts: 1, words: 4, counts: { grammar: 3, spelling: 0, style: 1, punctuation: 0 } });
    expect(backupText(defaultProfile("2026-12-16"), history)).not.toContain("secret");
    // the plan counts it like a checked text; two devices don't add it up twice
    expect(writingStats(history, "2026-12-17", 7)).toMatchObject({ texts: 1, words: 4, counts: { grammar: 3 } });
    expect(mergeDay(history["2026-12-16"], history["2026-12-16"]).talk).toEqual(talk);
  });
});

describe("reading Claude's answers", () => {
  it("skips thinking, tells a refusal from rubbish", () => {
    expect(answerJson({ content: [{ type: "thinking", thinking: "{}" }, { type: "text", text: '{"a":1}' }] })).toEqual({ a: 1 });
    expect(answerJson({ content: [], stop_reason: "refusal" })).toBe("refused");
    for (const x of [null, {}, { content: [{ type: "text", text: '{"a":' }] }, { content: [{ type: "text", text: "[1]" }] }]) expect(answerJson(x)).toBeNull();
  });
  it("needs a line; hints are a bonus", () => {
    expect(parseReply({ reply: " Hi \n there ", hints: ["a...", "a...", 3, "b...", "c"] })).toEqual({ text: "Hi there", hints: ["a...", "b..."] });
    expect(parseReply({ reply: "Bye", hints: ["x"] }, true)).toEqual({ text: "Bye", hints: [] });
    expect(parseReply({ hints: [] })).toBeNull();
  });
  it("keeps only corrections of what the learner really wrote", () => {
    const lines = [{ who: "ai" as const, text: "I has invented" }, { who: "me" as const, text: "Well, I GO to market yesterday." }];
    const fix = (said: string, better: string, category = "grammar") => ({ said, better, why: "w", category });
    const r = parseReview({ good: "g", fixes: [fix("i go to market", "I went to the market", "Grammar"), fix("I has invented", "I have"), fix("market yesterday", "Market, yesterday"), fix("", "x")], phrases: [{ en: "A", tr: "а" }, { en: "a", tr: "б" }], counts: { grammar: 0, style: -4, spelling: "x" } }, lines)!;
    expect(r.fixes.map((f) => [f.said, f.category])).toEqual([["i go to market", "grammar"]]);
    expect(r.phrases).toHaveLength(1);
    expect(r.counts).toEqual({ grammar: 1, spelling: 0, style: 0 });
    expect(parseReview({}, lines)).toBeNull();
  });
  it("sends only a real conversation", () => {
    expect(cleanLines([{ who: "ai", text: "a" }, { who: "me", text: "b\u0000" }], "turn")).toEqual([{ who: "ai", text: "a" }, { who: "me", text: "b" }]);
    expect(cleanLines([{ who: "ai", text: "a" }, { who: "ai", text: "b" }], "review")).toBeNull();
  });
  it("asks for one question, and for none at the end", () => {
    expect(systemPrompt({ level: "A1", scene: "topic", topic: "Pets" })).toMatch(/up to 7 words[\s\S]*Pets[\s\S]*exactly ONE/);
    expect(systemPrompt({ level: "A1", scene: "free", last: true })).toContain("Ask NO question");
  });
});

describe("own key", () => {
  it("talks to Anthropic only, with the key in its header", async () => {
    const f = vi.fn((_: string, i?: RequestInit) => json(claudeAnswer(JSON.parse(String(i!.body)))));
    const r = await keyPartner({ apiKey: "sk-ant-x", fetch: f }).reply(fresh());
    expect(r.text).toContain("?");
    expect(f.mock.calls[0][0]).toBe("https://api.anthropic.com/v1/messages");
    expect((f.mock.calls[0][1]!.headers as Record<string, string>)["x-api-key"]).toBe("sk-ant-x");
  });
  it("names each trouble", async () => {
    const by = (f: () => Promise<Response>) => code(keyPartner({ apiKey: "k", fetch: f }).reply(fresh()));
    expect(await Promise.all([401, 400, 429, 500].map((s) => by(() => json({}, s))))).toEqual(["key", "credit", "busy", "busy"]);
    expect(await by(() => Promise.reject(new TypeError("x")))).toBe("network");
    expect(await by(() => json({ content: [], stop_reason: "refusal" }))).toBe("refused");
    expect(await by(() => json({ content: [] }))).toBe("busy");
    expect(await code(keyPartner({ apiKey: "" }).reply(fresh()))).toBe("key");
  });
});

describe("our server", () => {
  const via = (w: ReturnType<typeof world>) => ({ token: async () => TOKEN, url: "https://db.test/functions/v1/talk", fetch: (u: string, i?: RequestInit) => w.handle(new Request(u, { ...i, headers: { ...(i!.headers as Record<string, string>), origin: SITE } })) });
  it("has a whole conversation with the real function", async () => {
    const w = world();
    const p = serverPartner(via(w));
    let t = newTalk({ level: "A2", lang: "ru", scene: "free" }, "server", "2026-12-16");
    t = hear(t, await p.reply(t));
    expect(t.id).toBeTruthy();
    for (let i = 0; i < MAX_TURNS; i++) { t = say(t, "I go to market yesterday"); t = hear(t, await p.reply(t)); }
    expect(phase(t)).toBe("review");
    expect((await p.review(t)).fixes[0].better).toContain("went");
    expect(await quota(via(w))).toMatchObject({ left: 2, limit: 3 });
  });
  it("tells our own codes from the gateway's", async () => {
    const by = (b: unknown, s: number) => code(quota({ token: async () => TOKEN, fetch: () => json(b, s) }));
    expect(await Promise.all([by({ error: "daily" }, 429), by({ message: "Invalid JWT" }, 401), by({}, 404), by({ error: "??" }, 500)])).toEqual(["daily", "auth", "setup", "busy"]);
    expect(await code(quota({ token: async () => null }))).toBe("auth");
  });
});

describe("texts", () => {
  it("every text exists in three languages, with the same slots", () => {
    const slots = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    for (const k of TALK_KEYS) {
      const [ru, uk, en] = (["ru", "uk", "en"] as const).map((l) => talkT(l)(k));
      for (const x of [ru, uk, en]) { expect(x, k).toBeTruthy(); expect(slots(x), k).toBe(slots(ru)); }
      expect(uk, k).not.toMatch(/[ыэъё]/i);
      expect(en, k).not.toMatch(/[а-яіїє]/i);
    }
  });
  it("says when the limit resets", () => { expect(whenText(talkT("en"), "en", "2026-12-17T00:00:00.000Z")).toMatch(/\d/); });
});
