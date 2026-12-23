// The Edge Function `talk`, without Deno: everything it needs comes in through `Deps`, so the tests
// (app/src/talk/server.test.ts) run it in Node against a fake Supabase and a fake Claude.
//
// The browser sends a conversation, or a text for the free writing check; the function adds the instructions, the model and the limits itself.
// Nothing the client sends can choose the model, the instructions or the size of the answer.
// Neither a conversation nor a text is ever stored and never logged.
import {
  answerJson, cleanLines, LANGS, LEVELS, MAX_TURNS, parseReply, parseReview, replyRequest, reviewRequest, SCENES,
  type ClaudeRequest, type Lang, type Level, type Scene,
} from "./core.ts";
import { MAX_TEXT, parseWriting, writingRequest } from "./write.ts";
import { TOPICS } from "./topics.ts";

export interface Deps {
  env(name: string): string | undefined;
  fetch(url: string, init: RequestInit): Promise<Response>;
  now?(): Date;
  log?(line: string): void;
}

const CLAUDE_URL = "https://api.anthropic.com/v1/messages";
const SITE = "https://n1latac.github.io";
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/;
/** Bytes of a request: a full conversation is about 15 000 characters. */
const MAX_BODY = 64_000;
const MAX_REVIEWS = 2;

/** What the app is told when there is no answer (app/src/talk/api.ts has a message for each). */
export type ErrorCode =
  | "origin" | "method" | "bad" | "tooLong"
  | "auth"        // not signed in, or the session is over
  | "daily"       // the learner's limit for today; `resetAt`
  | "full"        // the whole site's limit for today; `resetAt`
  | "over"        // no answers left in this conversation
  | "gone"        // the server no longer knows this conversation
  | "refused"     // Claude declined the message
  | "setup"       // no key, a wrong key, no credit, no migration: only the owner can fix it
  | "busy";       // Claude or Supabase did not answer properly: try again

const STATUS: Record<ErrorCode, number> = {
  origin: 403, method: 405, bad: 400, tooLong: 413, auth: 401, daily: 429, full: 429, over: 409, gone: 410, refused: 422, setup: 503, busy: 502,
};

function intEnv(d: Deps, name: string, fallback: number, max: number): number {
  const raw = d.env(name)?.trim();
  const n = Number(raw);
  return raw && Number.isInteger(n) && n >= 0 ? Math.min(n, max) : fallback;
}

export function limits(d: Deps) {
  const talks = intEnv(d, "TALK_PER_DAY", 3, 50);
  const texts = intEnv(d, "WRITE_PER_DAY", 3, 50);
  return {
    talks,
    // a conversation is 1 opening + MAX_TURNS answers + 1 review; a little room for failed calls that cost money
    calls: talks * (MAX_TURNS + 3),
    global: intEnv(d, "TALK_GLOBAL_CALLS", 1500, 1_000_000),
    turns: MAX_TURNS,
    reviews: MAX_REVIEWS,
    texts,
    textCalls: texts ? texts + 3 : 0,
  };
}

const nextReset = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();

/** The server's own database key: the new secret keys first, then the legacy service_role. Supabase sets both itself. */
function serverKey(d: Deps): string {
  try {
    const all = JSON.parse(d.env("SUPABASE_SECRET_KEYS") ?? "null") as Record<string, string> | null;
    const k = all?.default ?? (all && Object.values(all)[0]);
    if (k) return k;
  } catch { /* fall through */ }
  return d.env("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}

class Fail extends Error {
  code: ErrorCode;
  constructor(code: ErrorCode) { super(code); this.code = code; }
}

export function createHandler(d: Deps): (req: Request) => Promise<Response> {
  const log = (what: Record<string, string | number>) => (d.log ?? console.error)(JSON.stringify({ fn: "talk", ...what }));
  const base = (d.env("SUPABASE_URL") ?? "").replace(/\/+$/, "");
  const now = () => d.now?.() ?? new Date();

  const allowed = (origin: string) =>
    origin === SITE || LOCAL.test(origin) || (d.env("TALK_ORIGINS") ?? "").split(",").some((o) => o.trim() && o.trim() === origin);

  async function user(req: Request): Promise<string> {
    const token = /^Bearer\s+([\w-]+\.[\w-]+\.[\w-]+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
    if (!token) throw new Fail("auth");
    let res: Response;
    try {
      // Supabase Auth checks the signature, the expiry and that the user still exists
      res = await d.fetch(`${base}/auth/v1/user`, { headers: { apikey: serverKey(d), authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8_000) });
    } catch { throw new Fail("busy"); }
    if (res.status >= 500 || res.status === 429) throw new Fail("busy");
    if (!res.ok) throw new Fail("auth");
    const u = await res.json().catch(() => null) as { id?: unknown; is_anonymous?: unknown } | null;
    if (typeof u?.id !== "string" || u.is_anonymous === true) throw new Fail("auth");
    return u.id;
  }

  async function rpc(name: string, args: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    const key = serverKey(d);
    let res: Response;
    try {
      res = await d.fetch(`${base}/rest/v1/rpc/${name}`, {
        method: "POST",
        // the new sb_secret_… keys are not JWTs: they go in `apikey` only
        headers: { "content-type": "application/json", apikey: key, ...(key.startsWith("sb_") ? {} : { authorization: `Bearer ${key}` }) },
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(8_000),
      });
    } catch { log({ rpc: name, error: "network" }); throw new Fail("busy"); }
    if (!res.ok) {
      log({ rpc: name, status: res.status });
      // 404: the migration has not been run; 401/403: no right to call it
      throw new Fail([401, 403, 404].includes(res.status) ? "setup" : "busy");
    }
    return res.status === 204 ? null : await res.json().catch(() => null) as Record<string, unknown> | null;
  }

  interface Outcome { json: Record<string, unknown> | "refused" | null; input: number; output: number }
  /** Calls Claude. Throws CallFail; an unbilled one is taken off the counters. */
  async function claude(body: ClaudeRequest, timeout: number): Promise<Outcome> {
    let res: Response;
    try {
      res = await d.fetch(CLAUDE_URL, {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": d.env("ANTHROPIC_API_KEY")!.trim(), "anthropic-version": "2023-06-01" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeout),
      });
    } catch (e) {
      const slow = (e as Error)?.name === "TimeoutError" || (e as Error)?.name === "AbortError";
      log({ claude: slow ? "timeout" : "network" });
      // after a timeout Claude may still have done the work: that call stays counted
      throw new CallFail("busy", slow);
    }
    if (!res.ok) {
      const type = await res.json().then((b: { error?: { type?: unknown } }) => String(b?.error?.type ?? "").slice(0, 40), () => "");
      log({ claude: "http", status: res.status, type });
      // 400 is ours to fix too: no credit on the account, a wrong TALK_MODEL
      throw new CallFail(res.status === 429 || res.status >= 500 ? "busy" : "setup", false);
    }
    let raw: unknown;
    try { raw = await res.json(); } catch { throw new CallFail("busy", true); }
    const usage = (raw as { usage?: { input_tokens?: unknown; output_tokens?: unknown } } | null)?.usage;
    const n = (x: unknown) => (typeof x === "number" && x > 0 ? Math.floor(x) : 0);
    return { json: answerJson(raw), input: n(usage?.input_tokens), output: n(usage?.output_tokens) };
  }

  const model = () => d.env("TALK_MODEL")?.trim() || "claude-haiku-5-5";

  /** The free writing check: one text, its own daily limit, the same cap for the whole site. */
  async function write(uid: string, b: Record<string, unknown>, max: ReturnType<typeof limits>): Promise<Record<string, unknown>> {
    const level = b.level as Level, lang = b.lang as Lang, text = b.text;
    if (!LEVELS.includes(level) || !LANGS.includes(lang) || typeof text !== "string" || !text.trim()) throw new Fail("bad");
    if (text.length > MAX_TEXT) throw new Fail("tooLong");
    const took = await rpc("ai_write_take", { p_user: uid, p_max_texts: max.texts, p_max_calls: max.textCalls, p_max_global: max.global });
    if (!took?.ok) throw new Fail(took?.reason === "daily" ? "daily" : took?.reason === "global" ? "full" : "busy");
    const settle = (ok: boolean, billed: boolean, input = 0, output = 0) =>
      rpc("ai_write_settle", { p_user: uid, p_day: took.day, p_ok: ok, p_billed: billed, p_input: input, p_output: output }).catch(() => null);
    let out: Outcome;
    try { out = await claude(writingRequest(model(), { level, lang }, text), 60_000); } catch (e) {
      const f = e instanceof CallFail ? e : new CallFail("busy", true);
      await settle(false, f.billed);
      throw f;
    }
    const result = out.json === "refused" ? null : parseWriting(out.json, text);
    await settle(!!result, true, out.input, out.output);
    if (!result) {
      if (out.json !== "refused") log({ claude: "unreadable" });
      throw new Fail(out.json === "refused" ? "refused" : "busy");
    }
    return { result, left: Number(took.left ?? 0), limit: max.texts, resetAt: nextReset(now()) };
  }

  async function run(req: Request): Promise<Record<string, unknown>> {
    if (req.method !== "POST") throw new Fail("method");
    const uid = await user(req);
    const text = await req.text();
    if (text.length > MAX_BODY) throw new Fail("tooLong");
    let b: Record<string, unknown>;
    try { b = JSON.parse(text); } catch { throw new Fail("bad"); }
    if (!b || typeof b !== "object") throw new Fail("bad");
    if (!d.env("ANTHROPIC_API_KEY")?.trim() || !base || !serverKey(d)) throw new Fail("setup");

    const max = limits(d);
    if (b.action === "status") {
      const s = await rpc("ai_left", { p_user: uid, p_max_talks: max.talks, p_max_calls: max.calls, p_max_global: max.global });
      return { left: s?.full ? 0 : Number(s?.left ?? 0), limit: max.talks, full: !!s?.full, resetAt: nextReset(now()) };
    }

    if (b.action === "write-status") {
      const s = await rpc("ai_write_left", { p_user: uid, p_max_texts: max.texts, p_max_calls: max.textCalls, p_max_global: max.global });
      return { left: s?.full ? 0 : Number(s?.left ?? 0), limit: max.texts, full: !!s?.full, resetAt: nextReset(now()) };
    }
    if (b.action === "write") return await write(uid, b, max);

    const kind = b.action;
    if (kind !== "start" && kind !== "turn" && kind !== "review") throw new Fail("bad");
    const level = b.level as Level, lang = b.lang as Lang, scene = b.scene as Scene;
    if (!LEVELS.includes(level) || !LANGS.includes(lang) || !SCENES.includes(scene)) throw new Fail("bad");
    // the topic is an id from our own list: a free text here would be a way into the instructions
    const topic = typeof b.topic === "string" && Object.hasOwn(TOPICS, b.topic) ? TOPICS[b.topic] : undefined;
    const talkId = typeof b.talk === "string" && /^[0-9a-f-]{36}$/i.test(b.talk) ? b.talk : null;
    const lines = kind === "start" ? [] : cleanLines(b.lines, kind);
    if (!lines || (kind !== "start" && !talkId)) throw new Fail("bad");

    const took = await rpc("ai_take", {
      p_user: uid, p_kind: kind, p_talk: talkId, p_max_talks: max.talks, p_max_calls: max.calls, p_max_global: max.global, p_max_turns: max.turns, p_max_reviews: max.reviews,
    });
    if (!took?.ok) {
      const why = took?.reason;
      throw new Fail(why === "daily" || why === "over" || why === "gone" ? why : why === "global" ? "full" : "busy");
    }
    const talk = String(took.talk), turn = Number(took.turn);
    const settle = (ok: boolean, billed: boolean, input = 0, output = 0) =>
      rpc("ai_settle", { p_user: uid, p_kind: kind, p_talk: talk, p_day: took.day, p_ok: ok, p_billed: billed, p_input: input, p_output: output }).catch(() => null);

    const last = kind === "turn" && turn >= max.turns;
    let out: Outcome;
    try {
      out = kind === "review"
        ? await claude(reviewRequest(model(), { level, lang }, lines), 60_000)
        : await claude(replyRequest(model(), { level, scene, topic, last }, lines), 30_000);
    } catch (e) {
      const f = e instanceof CallFail ? e : new CallFail("busy", true);
      await settle(false, f.billed);
      throw f;
    }
    const refused = out.json === "refused";
    const json = out.json === "refused" ? null : out.json;
    const answer = kind === "review" ? parseReview(json, lines) : parseReply(json, last);
    await settle(!!answer, true, out.input, out.output);
    if (!answer) {
      if (!refused) log({ claude: "unreadable" });
      throw new Fail(refused ? "refused" : "busy");
    }
    if (kind === "review") return { review: answer };
    return { talk, turn, turns: max.turns, over: last, reply: answer, ...(kind === "start" ? { left: Number(took.left ?? 0) } : {}) };
  }

  return async (req) => {
    const origin = req.headers.get("origin");
    const ok = !origin || allowed(origin);
    const headers: Record<string, string> = {
      "content-type": "application/json", "cache-control": "no-store", vary: "Origin",
      ...(origin && ok ? {
        "access-control-allow-origin": origin, "access-control-allow-methods": "POST, OPTIONS",
        "access-control-allow-headers": "authorization, apikey, content-type, x-client-info", "access-control-max-age": "86400",
      } : {}),
    };
    if (req.method === "OPTIONS") return new Response(null, { status: ok ? 204 : 403, headers });
    try {
      if (!ok) throw new Fail("origin");
      return new Response(JSON.stringify(await run(req)), { status: 200, headers });
    } catch (e) {
      const code = e instanceof Fail ? e.code : "busy";
      if (!(e instanceof Fail)) log({ error: (e as Error)?.name ?? "unknown" }); // the name only: a message could quote the request
      const reset = code === "daily" || code === "full" ? { resetAt: nextReset(now()) } : {};
      return new Response(JSON.stringify({ error: code, ...reset }), { status: STATUS[code], headers });
    }
  };
}

/** A failed call to Claude; `billed` when it may have cost money anyway. */
class CallFail extends Fail {
  billed: boolean;
  constructor(code: ErrorCode, billed: boolean) { super(code); this.billed = billed; }
}
