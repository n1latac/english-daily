// The two ways to reach the partner, behind one interface:
//   server — the Edge Function (supabase/functions/talk): signed-in learners, the project's key, daily limits;
//   key    — Anthropic directly with the learner's own key, which stays in this browser (writing/config.ts).
// Both use the same instructions and the same parsing (supabase/functions/talk/core.ts).
import { answerJson, MAX_TURNS, parseReply, parseReview, replyRequest, reviewRequest, type ClaudeRequest, type Reply, type Review } from "../../../supabase/functions/talk/core.ts";
import { ANTHROPIC_VERSION, CLAUDE_MODELS, CLAUDE_URL, DEFAULT_MODEL } from "../writing/claude";
import { loadApiKey, loadPrefs } from "../writing/config";
import type { FetchLike } from "../writing/types";
import { SUPABASE_KEY, TALK_URL } from "./access";
import { answers, type Talk, type Via } from "./session";

/** Why there is no answer; the screen has a message and a way on for each (strings.ts, TalkView). */
export type TalkErrorCode =
  | "offline" | "network" | "busy" | "refused" | "tooLong"
  | "auth"             // server: sign in (again)
  | "daily" | "full"   // server: the learner's or the site's limit for today
  | "over" | "gone"    // server: this conversation can't go on
  | "setup"            // server: not configured yet
  | "key" | "credit";  // own key: not accepted / the request was turned down (usually no credit)

export class TalkError extends Error {
  constructor(public code: TalkErrorCode, public resetAt?: string) { super(code); this.name = "TalkError"; }
}

export interface Partner {
  /** The partner's next line (the first one when the conversation is empty). */
  reply(t: Talk): Promise<Reply & { id?: string; over?: boolean }>;
  review(t: Talk): Promise<Review>;
}
export interface Quota { left: number; limit: number; /** the whole site has used up its day */ full?: boolean; resetAt?: string }

async function send(doFetch: FetchLike, url: string, init: RequestInit): Promise<Response> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) throw new TalkError("offline");
  try { return await doFetch(url, init); } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    throw new TalkError((e as Error)?.name === "TimeoutError" ? "busy" : "network");
  }
}
const realFetch: FetchLike = (u, i) => fetch(u, i);
/** Gives up after `ms`, or when the screen is closed. */
const until = (ms: number, signal?: AbortSignal) => (signal && typeof AbortSignal.any === "function" ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms));

const SERVER_CODES: readonly TalkErrorCode[] = ["auth", "daily", "full", "over", "gone", "refused", "setup", "busy", "tooLong"];

/** The session's access token, renewed by supabase-js when it is old. */
async function sessionToken(): Promise<string | null> {
  const { supabase } = await import("../sync/client");
  const { data, error } = await supabase().auth.getSession();
  // no network while renewing is not «signed out»
  if (error && error.name === "AuthRetryableFetchError") throw new TalkError("network");
  return data.session?.access_token ?? null;
}

export interface ServerOptions { fetch?: FetchLike; token?: () => Promise<string | null>; signal?: AbortSignal; url?: string }

async function ask(o: ServerOptions, body: Record<string, unknown>, ms: number): Promise<Record<string, unknown>> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) throw new TalkError("offline");
  const token = await (o.token ?? sessionToken)();
  if (!token) throw new TalkError("auth");
  const res = await send(o.fetch ?? realFetch, o.url ?? TALK_URL, {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}`, apikey: SUPABASE_KEY },
    body: JSON.stringify(body), signal: until(ms, o.signal),
  });
  const json = await res.json().catch(() => null) as Record<string, unknown> | null;
  if (!res.ok) {
    const code = json?.error as TalkErrorCode;
    // without our own code it is Supabase's gateway speaking: 401 for a session, 404 for a function that is not deployed
    throw new TalkError(SERVER_CODES.includes(code) ? code : res.status === 401 ? "auth" : res.status === 404 ? "setup" : "busy", typeof json?.resetAt === "string" ? json.resetAt : undefined);
  }
  if (!json) throw new TalkError("busy");
  return json;
}

const toQuota = (j: Record<string, unknown>): Quota => (
  { left: Number(j.left) || 0, limit: Number(j.limit) || 0, full: j.full === true, ...(typeof j.resetAt === "string" ? { resetAt: j.resetAt } : {}) }
);
export const quota = async (o: ServerOptions = {}): Promise<Quota> => toQuota(await ask(o, { action: "status" }, 15_000));

/** The free writing check lives in the same function, with its own daily limit (writing/proxy.ts). */
export const writeQuota = async (o: ServerOptions = {}): Promise<Quota> => toQuota(await ask(o, { action: "write-status" }, 15_000));
export async function writeCheck(o: ServerOptions, text: string, level: string, lang: string): Promise<{ result: unknown; quota: Quota }> {
  const j = await ask(o, { action: "write", text, level, lang }, 75_000);
  return { result: j.result, quota: toQuota(j) };
}

export function serverPartner(o: ServerOptions = {}): Partner {
  const common = (t: Talk) => ({ level: t.level, lang: t.lang, scene: t.scene, topic: t.topic, talk: t.id, lines: t.lines });
  return {
    async reply(t) {
      const j = await ask(o, { action: t.lines.length ? "turn" : "start", ...common(t) }, 45_000);
      const r = j.reply as { text?: unknown; hints?: unknown } | undefined;
      const clean = parseReply({ reply: r?.text, hints: r?.hints });
      if (!clean) throw new TalkError("busy");
      return { ...clean, over: j.over === true, ...(typeof j.talk === "string" ? { id: j.talk } : {}) };
    },
    async review(t) {
      const r = parseReview((await ask(o, { action: "review", ...common(t) }, 75_000)).review as Record<string, unknown>, t.lines);
      if (!r) throw new TalkError("busy");
      return r;
    },
  };
}

export interface KeyOptions { apiKey?: string; model?: string; fetch?: FetchLike; signal?: AbortSignal }

export function keyPartner(o: KeyOptions = {}): Partner {
  const apiKey = (o.apiKey ?? loadApiKey()).trim();
  const picked = o.model ?? loadPrefs().model;
  const model = (CLAUDE_MODELS as readonly string[]).includes(picked) ? picked : DEFAULT_MODEL;
  async function call(body: ClaudeRequest, ms: number) {
    if (!apiKey) throw new TalkError("key");
    const res = await send(o.fetch ?? realFetch, CLAUDE_URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": ANTHROPIC_VERSION, "anthropic-dangerous-direct-browser-access": "true" },
      body: JSON.stringify(body), signal: until(ms, o.signal),
    });
    if (res.status === 401 || res.status === 403) throw new TalkError("key");
    if (res.status === 429 || res.status >= 500) throw new TalkError("busy");
    if (!res.ok) throw new TalkError("credit"); // body not shown: it may echo the request
    const json = answerJson(await res.json().catch(() => null));
    if (json === "refused") throw new TalkError("refused");
    return json;
  }
  return {
    async reply(t) {
      const last = answers(t) >= MAX_TURNS;
      const r = parseReply(await call(replyRequest(model, { level: t.level, scene: t.scene, topic: t.topicTitle, last }, t.lines), 45_000), last);
      if (!r) throw new TalkError("busy");
      return { ...r, over: last };
    },
    async review(t) {
      const r = parseReview(await call(reviewRequest(model, t, t.lines), 75_000), t.lines);
      if (!r) throw new TalkError("busy");
      return r;
    },
  };
}

export const partner = (via: Via, signal?: AbortSignal): Partner => (via === "key" ? keyPartner({ signal }) : serverPartner({ signal }));
