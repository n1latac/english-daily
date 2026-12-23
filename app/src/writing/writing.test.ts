import { describe, expect, it, vi } from "vitest";
import {
  ANTHROPIC_VERSION, applyAll, applyFix, CheckError, cleanWriting, createClaude, createLanguageTool, createProxy, DEFAULT_MODEL,
  deleteApiKey, diffWords, extractJson, loadApiKey, loadPrefs, maskKey, providerFor, saveApiKey, savePrefs, useKeyValue, wordCount, proxyQuota, PROXY_MAX_CHARS,
  type FetchLike, type Issue,
} from "./index";
import { KEYS, MemoryKeyValue, migrateHistory } from "../storage";
import { backupText } from "../storage/transfer";
import { SITE, TOKEN, world } from "../talk/testing";
import { MAX_TEXT } from "../../../supabase/functions/talk/write.ts";
import { SERVER_KEYS, serverText } from "./serverStrings";
import { recentPhrases } from "../share/source";
import { defaultProfile } from "../profile";
import type { History } from "../types";

const json = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), { status: 200, ...init });
const opts = { level: "B1" as const, lang: "ru" as const };
const codeOf = async (p: Promise<unknown>) => { try { await p; } catch (e) { return e instanceof CheckError ? e.code : "other"; } return "none"; };

const TEXT = "I has a apple. She go home.";
const ltMatch = (offset: number, length: number, repl: string[], cat = "GRAMMAR", type = "grammar") => ({
  message: "msg", offset, length, replacements: repl.map((value) => ({ value })), rule: { category: { id: cat }, issueType: type },
});

describe("text helpers", () => {
  it("counts words with apostrophes and hyphens", () => {
    expect(wordCount("I don't know a well-known fact.  ")).toBe(6);
    expect(wordCount("")).toBe(0);
  });
  it("applies a fix and shifts the later issues", () => {
    const issues: Issue[] = [
      { offset: 2, length: 3, message: "", replacements: ["have"], category: "grammar" },
      { offset: 6, length: 7, message: "", replacements: ["an apple"], category: "grammar" },
    ];
    const r = applyFix(TEXT, issues, 0, "have");
    expect(r.text.startsWith("I have a apple")).toBe(true);
    expect(r.issues).toHaveLength(1);
    expect(r.text.slice(r.issues[0].offset, r.issues[0].offset + r.issues[0].length)).toBe("a apple");
  });
  it("applyAll skips style hints and overlaps", () => {
    const issues: Issue[] = [
      { offset: 2, length: 3, message: "", replacements: ["have"], category: "grammar" },
      { offset: 3, length: 2, message: "", replacements: ["x"], category: "grammar" },
      { offset: 6, length: 1, message: "", replacements: ["an"], category: "style" },
    ];
    expect(applyAll(TEXT, issues)).toBe("I have a apple. She go home.");
  });
  it("diffs by words", () => {
    const d = diffWords("I has a apple", "I have an apple");
    expect(d.filter((p) => p.type === "del").map((p) => p.text.trim()).join(" ")).toBe("has a");
    expect(d.filter((p) => p.type === "add").map((p) => p.text.trim()).join(" ")).toBe("have an");
  });
});

describe("LanguageTool provider", () => {
  it("posts the text without a key and maps categories", async () => {
    const f = vi.fn<FetchLike>(async () => json({ matches: [
      ltMatch(2, 3, ["have"]), ltMatch(6, 1, ["an"], "TYPOS", "misspelling"), ltMatch(15, 3, [], "PUNCTUATION", "typographical"), ltMatch(19, 2, ["goes"], "STYLE", "style"), { junk: 1 },
    ] }));
    const r = await createLanguageTool({ fetch: f }).check(TEXT, opts);
    expect(r.issues.map((i) => i.category)).toEqual(["grammar", "spelling", "punctuation", "style"]);
    expect(r.issues[0]).toMatchObject({ offset: 2, length: 3, replacements: ["have"] });
    expect(r.levelEstimate).toBeUndefined();
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://api.languagetool.org/v2/check");
    expect(String(init!.body)).toContain("language=en-US");
    expect(JSON.stringify(init)).not.toMatch(/key|authorization/i);
  });
  it("drops issues outside the text", async () => {
    const r = await createLanguageTool({ fetch: async () => json({ matches: [ltMatch(500, 3, ["x"]), ltMatch(0, 1, ["x"])] }) }).check("Hi", opts);
    expect(r.issues).toHaveLength(1);
  });
  it("refuses a text over 20 KB without a request", async () => {
    const f = vi.fn<FetchLike>();
    expect(await codeOf(createLanguageTool({ fetch: f }).check("я".repeat(10_001), opts))).toBe("tooLong");
    expect(f).not.toHaveBeenCalled();
  });
  it("retries once after 429, then says «rate»", async () => {
    const sleep = vi.fn(async () => {});
    const ok = vi.fn<FetchLike>().mockResolvedValueOnce(new Response("", { status: 429, headers: { "Retry-After": "2" } })).mockResolvedValueOnce(json({ matches: [] }));
    expect((await createLanguageTool({ fetch: ok, sleep }).check("Hi", opts)).issues).toEqual([]);
    expect(sleep).toHaveBeenCalledWith(2000);
    const always = vi.fn<FetchLike>(async () => new Response("", { status: 429 }));
    expect(await codeOf(createLanguageTool({ fetch: always, sleep }).check("Hi", opts))).toBe("rate");
    expect(always).toHaveBeenCalledTimes(2);
    const long = vi.fn<FetchLike>(async () => new Response("", { status: 429, headers: { "Retry-After": "60" } }));
    expect(await codeOf(createLanguageTool({ fetch: long, sleep }).check("Hi", opts))).toBe("rate");
    expect(long).toHaveBeenCalledTimes(1);
  });
  it("maps network, status and broken JSON to codes", async () => {
    const mk = (f: FetchLike) => createLanguageTool({ fetch: f, sleep: async () => {} }).check("Hi", opts);
    expect(await codeOf(mk(async () => { throw new TypeError("Failed to fetch"); }))).toBe("network");
    expect(await codeOf(mk(async () => new Response("", { status: 500 })))).toBe("http");
    expect(await codeOf(mk(async () => new Response("<html>", { status: 200 })))).toBe("badResponse");
    expect(await codeOf(mk(async () => json({ nothing: true })))).toBe("badResponse");
  });
});

describe("Claude provider", () => {
  const answer = {
    issues: [{ original: "has", replacement: "have", message: "Глагол have с I", category: "grammar" }, { original: "go", replacement: "goes", message: "-es", category: "grammar" }, { original: "not in text", replacement: "x", message: "", category: "grammar" }],
    corrected: "I have an apple. She goes home.", explanation: "Следи за формами глагола.", level: "A2", phrases: ["go home", "go home", "a piece of cake"],
  };
  const reply = (text: string, init: ResponseInit = {}) => json({ content: [{ type: "text", text }] }, init);

  it("sends the key in headers only and finds positions from the quoted fragments", async () => {
    const f = vi.fn<FetchLike>(async () => reply(JSON.stringify(answer)));
    const r = await createClaude({ apiKey: "sk-ant-test-123", fetch: f }).check(TEXT, opts);
    expect(r.issues.map((i) => [i.offset, i.length, i.replacements[0]])).toEqual([[2, 3, "have"], [19, 2, "goes"]]);
    expect(r).toMatchObject({ levelEstimate: "A2", corrected: "I have an apple. She goes home.", phrases: ["go home", "a piece of cake"] });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(url).not.toContain("sk-ant");
    expect(init!.headers).toMatchObject({ "x-api-key": "sk-ant-test-123", "anthropic-version": ANTHROPIC_VERSION, "anthropic-dangerous-direct-browser-access": "true" });
    const body = JSON.parse(String(init!.body));
    expect(body.model).toBe(DEFAULT_MODEL);
    expect(body.max_tokens).toBeLessThanOrEqual(4000);
    expect(body.system).toContain("Russian");
    expect(body.system).toContain("B1");
    expect(body.messages).toEqual([{ role: "user", content: TEXT }]);
  });
  it("takes the chosen model, falls back to the default for an unknown one", async () => {
    const f = vi.fn<FetchLike>(async () => reply(JSON.stringify(answer)));
    await createClaude({ apiKey: "k", model: "claude-sonnet-5-5", fetch: f }).check(TEXT, opts);
    await createClaude({ apiKey: "k", model: "gpt-nope", fetch: f }).check(TEXT, opts);
    expect(JSON.parse(String(f.mock.calls[0][1]!.body)).model).toBe("claude-sonnet-5-5");
    expect(JSON.parse(String(f.mock.calls[1][1]!.body)).model).toBe(DEFAULT_MODEL);
  });
  it("reads JSON wrapped in a fence or a sentence", () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Here you go: {"a":1} Bye')).toEqual({ a: 1 });
    expect(extractJson("no json")).toBeNull();
  });
  it("maps 401, 429, network and garbage to codes; never echoes the key", async () => {
    const mk = (f: FetchLike, key = "sk-ant-secret") => createClaude({ apiKey: key, fetch: f }).check(TEXT, opts);
    expect(await codeOf(mk(async () => new Response("{}", { status: 401 })))).toBe("auth");
    expect(await codeOf(mk(async () => new Response("{}", { status: 429 })))).toBe("rate");
    expect(await codeOf(mk(async () => new Response("{}", { status: 529 })))).toBe("rate");
    expect(await codeOf(mk(async () => new Response("{}", { status: 500 })))).toBe("http");
    expect(await codeOf(mk(async () => { throw new TypeError("offline"); }))).toBe("network");
    expect(await codeOf(mk(async () => reply("sorry, I cannot")))).toBe("badResponse");
    expect(await codeOf(mk(async () => reply("[1,2,3]")))).toBe("badResponse");
    expect(await codeOf(mk(async () => new Response("not json", { status: 200 })))).toBe("badResponse");
    expect(await codeOf(mk(async () => json({ content: [] })))).toBe("badResponse");
    expect(await codeOf(mk(async () => reply("{}"), "  "))).toBe("auth");
    const e = await mk(async () => new Response("{}", { status: 401 })).catch((x: Error) => x);
    expect(String((e as Error).message) + JSON.stringify(e)).not.toContain("sk-ant-secret");
  });
  it("survives junk fields in a valid answer", async () => {
    const junk = { issues: [null, 5, { original: 3 }, { original: "has", replacement: 7, message: {}, category: "weird" }], corrected: 5, explanation: [], level: "Z9", phrases: "x" };
    const r = await createClaude({ apiKey: "k", fetch: async () => reply(JSON.stringify(junk)) }).check(TEXT, opts);
    expect(r.issues).toEqual([{ offset: 2, length: 3, message: "", replacements: [], category: "grammar" }]);
    expect(r.levelEstimate).toBeUndefined();
    expect(r.phrases).toBeUndefined();
  });
  it("refuses a text over the limit without a request", async () => {
    const f = vi.fn<FetchLike>();
    expect(await codeOf(createClaude({ apiKey: "k", fetch: f }).check("a ".repeat(4000), opts))).toBe("tooLong");
    expect(f).not.toHaveBeenCalled();
  });
});

describe("free check on our server", () => {
  const TXT = "I has a apple. She goes home.";
  const o = (w: ReturnType<typeof world>, token = TOKEN) => ({
    url: "x", token: async () => token,
    fetch: ((_: string, i?: RequestInit) => w.handle(new Request("https://db.test/functions/v1/talk", { ...i, headers: { ...(i!.headers as Record<string, string>), origin: SITE } }))) as FetchLike,
  });
  it("goes through the real function: positions, corrected text, what is left", async () => {
    const w = world();
    let left = -1;
    const r = await createProxy({ ...o(w), onQuota: (q) => { left = q.left; } })!.check(TXT, opts);
    expect(r.issues.map((i) => [i.offset, i.length, i.replacements[0], i.category])).toEqual([[2, 3, "have", "grammar"], [6, 7, "an apple", "grammar"]]);
    expect(r).toMatchObject({ corrected: "I have an apple. She goes home.", levelEstimate: "A2" });
    expect(left).toBe(2);
    expect(await proxyQuota(o(w))).toMatchObject({ left: 2, limit: 3 });
  });
  it("names each trouble", async () => {
    const run = (w: ReturnType<typeof world>, text = TXT, token?: string) => codeOf(createProxy(o(w, token))!.check(text, opts));
    expect(await run(world({ WRITE_PER_DAY: "0" }))).toBe("daily");
    expect(await run(world({ TALK_GLOBAL_CALLS: "0" }))).toBe("full");
    expect(await run(world({ ANTHROPIC_API_KEY: "" }))).toBe("setup");
    expect(await run(world(), TXT, "other.body.sig")).toBe("signin");
    expect(await run(world(), "x".repeat(3001))).toBe("tooLong");
    const w = world(); w.answer = () => new Response("{}", { status: 529 });
    expect(await run(w)).toBe("http");
    w.answer = () => new Response(JSON.stringify({ content: [], stop_reason: "refusal" }));
    expect(await run(w)).toBe("refused");
    expect(PROXY_MAX_CHARS).toBe(MAX_TEXT);
  });
  it("is offered only while the server is on, and comes first for the signed-in before any choice", async () => {
    const kv = new MemoryKeyValue();
    let on = false, signed = false;
    vi.doMock("../talk/access", () => ({ serverOn: () => on, hasSession: () => signed }));
    vi.resetModules();
    const { useKeyValue, createProxy, loadPrefs, availableProviders, savePrefs } = await import("./index");
    useKeyValue(kv);
    expect([createProxy(), loadPrefs().provider, availableProviders()]).toEqual([null, "languagetool", ["languagetool", "claude"]]);
    kv.setItem(KEYS.writingPrefs, JSON.stringify({ provider: "proxy" }));
    expect(loadPrefs().provider).toBe("languagetool"); // chosen earlier, switched off since
    on = true;
    expect([loadPrefs().provider, availableProviders()[0]]).toEqual(["proxy", "proxy"]);
    kv.removeItem(KEYS.writingPrefs);
    expect(loadPrefs().provider).toBe("languagetool"); // signed out
    signed = true;
    expect(loadPrefs().provider).toBe("proxy");
    savePrefs({ provider: "languagetool" });
    expect(loadPrefs().provider).toBe("languagetool"); // the learner's own choice wins
    vi.doUnmock("../talk/access"); vi.resetModules();
  });
  it("has its texts in three languages", () => {
    for (const k of SERVER_KEYS) {
      expect(serverText("uk", k), k).not.toMatch(/[ыэъё]/i);
      expect(serverText("en", k), k).not.toMatch(/[а-яіїє]/i);
      for (const l of ["ru", "uk", "en"] as const) expect(serverText(l, k), k).toBeTruthy();
    }
  });
});

describe("key and prefs", () => {
  it("keeps the key under its own localStorage key, outside the export, the QR transfer and the share link", () => {
    const kv = new MemoryKeyValue();
    useKeyValue(kv);
    saveApiKey("  sk-ant-api03-SECRETSECRET  ");
    expect(loadApiKey()).toBe("sk-ant-api03-SECRETSECRET");
    expect(kv.getItem(KEYS.claudeKey)).toBe("sk-ant-api03-SECRETSECRET");
    expect(maskKey(loadApiKey())).not.toContain("SECRETSECRET");
    savePrefs({ provider: "claude" });
    expect(providerFor(loadPrefs())?.id).toBe("claude");
    const profile = defaultProfile(new Date(2026, 11, 2));
    const history: History = { "2026-12-02": { done: {}, minutes: 0, writing: { text: "I write." } } };
    expect(backupText(profile, history)).not.toContain("SECRET");
    expect(recentPhrases(history, "2026-12-03")).toEqual([]); // the share source reads phrases only
    deleteApiKey();
    expect(loadApiKey()).toBe("");
    expect(kv.getItem(KEYS.claudeKey)).toBeNull();
    expect(providerFor(loadPrefs())).toBeNull(); // claude without a key cannot run
    expect(loadPrefs().ltConsent).toBe(false);
    useKeyValue(null);
  });
});

describe("stored writing", () => {
  it("round-trips through migrateHistory and drops broken results", () => {
    const w = { text: "I has a apple.", checkedText: "I has a apple.", provider: "claude", checkedAt: "2026-12-02T10:00:00Z", result: { issues: [{ offset: 2, length: 3, message: "m", replacements: ["have"], category: "grammar" }, { offset: 99, length: 3, message: "", replacements: [], category: "grammar" }], levelEstimate: "A2" } };
    const h = migrateHistory({ "2026-12-02": { done: {}, minutes: 0, writing: w }, "2026-12-03": { done: {}, minutes: 0, writing: { text: "  " } }, "2026-12-04": { done: {}, minutes: 0, writing: 5 } });
    expect(h["2026-12-02"].writing?.result?.issues).toHaveLength(1);
    expect(h["2026-12-02"].writing?.result?.levelEstimate).toBe("A2");
    expect(h["2026-12-03"].writing).toBeUndefined();
    expect(h["2026-12-04"].writing).toBeUndefined();
    expect(cleanWriting({ text: "x", result: { issues: [] } })).toEqual({ text: "x" }); // a result without its checked text is dropped
  });
});
