// For tests only (server.test.ts and e2e/talk.spec.ts): a pretend Supabase and a pretend Claude, so the real
// Edge Function can run in Node. The counters follow supabase/migrations/0003 and 0005; those files themselves
// are tested in Postgres by supabase/tests/ai_usage.sh.
import { createHandler, type Deps } from "../../../supabase/functions/talk/handler.ts";
import type { ClaudeRequest } from "../../../supabase/functions/talk/core.ts";

export const USER = "11111111-2222-3333-4444-555555555555";
export const TOKEN = "head.body.sig";
export const SITE = "https://n1latac.github.io";
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

const QUESTIONS = [
  "Hi there! I'm glad you're here. What do you usually do on a free Saturday morning?",
  "Oh, you went to the market yesterday! That sounds lovely. What did you buy there?",
  "Fresh bread and cherries are a great start to the day. Who do you like to cook for?",
  "Your sister is lucky! Which dish does she ask for again and again?",
];
export const REVIEW = {
  good: "Ты отвечаешь полными фразами и добавляешь детали: «cherries from my grandmother's village».",
  fixes: [
    { said: "I go to market yesterday", better: "I went to the market yesterday", why: "Yesterday — это прошлое, поэтому went.", category: "grammar" },
    { said: "very tasty bread fresh", better: "very tasty fresh bread", why: "Прилагательные стоят перед существительным.", category: "Grammar" },
    { said: "never written by the learner", better: "dropped", why: "", category: "style" },
  ],
  phrases: [{ en: "I'm in the mood for…", tr: "Мне хочется…" }, { en: "home-made", tr: "домашний, сделанный дома" }, { en: "to pick up some bread", tr: "зайти за хлебом" }],
  counts: { grammar: 3, spelling: 0, style: 1 },
};

/** Fits the text «I has a apple. She goes home.»; the last issue is not in it and must be dropped. */
export const WRITING = {
  issues: [
    { original: "has", replacement: "have", message: "С I говорим have.", category: "grammar" },
    { original: "a apple", replacement: "an apple", message: "Перед гласным звуком нужен an.", category: "Grammar" },
    { original: "not in the text", replacement: "x", message: "", category: "style" },
  ],
  explanation: "Предложения короткие и понятные. Поработай над формой глагола после I и артиклями.",
  level: "A2",
  phrases: ["have a snack", "on my way home", "fresh fruit"],
};

/** What Claude would send back for this request. */
export function claudeAnswer(body: ClaudeRequest) {
  const isReview = body.system.includes("You are a kind English teacher");
  const n = body.messages.filter((m) => m.role === "user").length - 1;
  const bye = body.system.includes("your last message");
  const out = body.system.includes("writing teacher") ? WRITING : isReview ? REVIEW : bye ? { reply: "What a lovely talk. Have a great day, goodbye!", hints: [] }
    : { reply: QUESTIONS[n % QUESTIONS.length], hints: ["I usually go to...", "On Saturdays I like..."] };
  return { type: "message", stop_reason: "end_turn", content: [{ type: "thinking", thinking: "", signature: "x" }, { type: "text", text: JSON.stringify(out) }], usage: { input_tokens: 900, output_tokens: 120 } };
}

export interface World {
  env: Record<string, string | undefined>;
  now: Date;
  logs: string[];
  /** Requests that reached Claude. */
  claude: { headers: Record<string, string>; body: ClaudeRequest }[];
  /** Replace to make Claude misbehave. */
  answer(body: ClaudeRequest): Response | Promise<Response>;
  /** Replace to make sign-in checks or the database misbehave. */
  auth(token: string): Response | Promise<Response>;
  rpc?(name: string): Response | undefined;
  usage: Map<string, { talks: number; calls: number; texts: number; textCalls: number }>;
  talks: Map<string, { user: string; day: string; turns: number; reviews: number }>;
  daily: { calls: number; failed: number; input: number; output: number };
  handle(req: Request): Promise<Response>;
}

export function world(env: Record<string, string | undefined> = {}): World {
  const w: World = {
    env: { SUPABASE_URL: "https://db.test", SUPABASE_SECRET_KEYS: '{"default":"sb_secret_test"}', ANTHROPIC_API_KEY: "sk-ant-test", ...env },
    now: new Date("2026-12-16T12:00:00Z"), logs: [], claude: [], usage: new Map(), talks: new Map(), daily: { calls: 0, failed: 0, input: 0, output: 0 },
    answer: (b) => json(claudeAnswer(b)),
    auth: (t) => (t === TOKEN ? json({ id: USER }) : json({ msg: "bad" }, 401)),
    handle: async () => new Response(),
  };
  const use = (u: string) => { if (!w.usage.has(u)) w.usage.set(u, { talks: 0, calls: 0, texts: 0, textCalls: 0 }); return w.usage.get(u)!; };
  let ids = 0;
  type Args = Record<string, never> & { p_user: string; p_kind: string; p_talk: string | null; p_ok: boolean; p_billed: boolean } & Record<string, number>;
  const rpc = (name: string, a: Args): unknown => {
    const u = use(a.p_user), day = w.now.toISOString().slice(0, 10);
    if (name === "ai_left") {
      const full = w.daily.calls >= a.p_max_global;
      return { left: u.calls >= a.p_max_calls ? 0 : Math.max(0, a.p_max_talks - u.talks), full };
    }
    if (name === "ai_settle") {
      w.daily.input += a.p_input; w.daily.output += a.p_output;
      if (a.p_ok) return null;
      w.daily.failed++;
      const t = w.talks.get(a.p_talk!)!;
      if (a.p_kind === "start") { u.talks--; w.talks.delete(a.p_talk!); } else if (a.p_kind === "turn") t.turns--; else t.reviews--;
      if (!a.p_billed) { u.calls--; w.daily.calls--; }
      return null;
    }
    if (name === "ai_write_left") return { left: u.textCalls >= a.p_max_calls ? 0 : Math.max(0, a.p_max_texts - u.texts), full: w.daily.calls >= a.p_max_global };
    if (name === "ai_write_settle") {
      w.daily.input += a.p_input; w.daily.output += a.p_output;
      if (!a.p_ok) { w.daily.failed++; u.texts--; if (!a.p_billed) { u.textCalls--; w.daily.calls--; } }
      return null;
    }
    if (name === "ai_write_take") {
      if (u.texts >= a.p_max_texts || u.textCalls >= a.p_max_calls) return { ok: false, reason: "daily" };
      if (w.daily.calls >= a.p_max_global) return { ok: false, reason: "global" };
      u.texts++; u.textCalls++; w.daily.calls++;
      return { ok: true, day, left: a.p_max_texts - u.texts };
    }
    let id = a.p_talk, turn = 0;
    if (a.p_kind === "start") {
      if (u.talks >= a.p_max_talks || u.calls >= a.p_max_calls) return { ok: false, reason: "daily" };
    } else {
      const t = w.talks.get(id!);
      if (!t || t.user !== a.p_user) return { ok: false, reason: "gone" };
      if (a.p_kind === "turn" ? t.turns >= a.p_max_turns : t.reviews >= a.p_max_reviews) return { ok: false, reason: "over" };
      if (u.calls >= a.p_max_calls) return { ok: false, reason: "daily" };
    }
    if (w.daily.calls >= a.p_max_global) return { ok: false, reason: "global" };
    u.calls++; w.daily.calls++;
    if (a.p_kind === "start") { id = `00000000-0000-4000-8000-${String(++ids).padStart(12, "0")}`; u.talks++; w.talks.set(id, { user: a.p_user, day, turns: 0, reviews: 0 }); }
    else if (a.p_kind === "turn") turn = ++w.talks.get(id!)!.turns;
    else turn = ++w.talks.get(id!)!.reviews;
    return { ok: true, talk: id, day, turn, left: a.p_max_talks - u.talks };
  };
  const deps: Deps = {
    env: (n) => w.env[n], now: () => w.now, log: (l) => { w.logs.push(l); },
    async fetch(url, init) {
      const headers = init.headers as Record<string, string>;
      if (url.endsWith("/auth/v1/user")) return w.auth(headers.authorization.replace("Bearer ", ""));
      const fn = /\/rest\/v1\/rpc\/(\w+)$/.exec(url)?.[1];
      if (fn) return w.rpc?.(fn) ?? json(rpc(fn, JSON.parse(String(init.body))));
      if (url === "https://api.anthropic.com/v1/messages") {
        const body = JSON.parse(String(init.body)) as ClaudeRequest;
        w.claude.push({ headers, body });
        return w.answer(body);
      }
      throw new Error(`unexpected ${url}`);
    },
  };
  w.handle = (req) => createHandler(deps)(req);
  return w;
}
