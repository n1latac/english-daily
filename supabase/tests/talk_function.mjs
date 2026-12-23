// The Edge Function against the real 0003 migration: index.ts runs in Node behind a stand-in for `Deno`,
// PostgREST is played by psql, Claude and Supabase Auth are pretend. Started by ai_usage.sh.
import { execFileSync } from "node:child_process";

const A = "00000000-0000-0000-0000-0000000000d1";
const sql = (s) => execFileSync("psql", ["-XqAt", "-v", "ON_ERROR_STOP=1", "-c", s], { encoding: "utf8" }).trim();
sql(`insert into auth.users values ('${A}'); update public.ai_daily set calls = 0, failed = 0, input_tokens = 0, output_tokens = 0`);

const env = { SUPABASE_URL: "http://db.test", SUPABASE_SERVICE_ROLE_KEY: "service", ANTHROPIC_API_KEY: "fake", TALK_PER_DAY: "1" };
let handler, claude = () => reply({ reply: "Hi! How are you?", hints: ["I am..."] });
const reply = (x) => Response.json({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(x) }], usage: { input_tokens: 10, output_tokens: 5 } });
globalThis.Deno = { env: { get: (n) => env[n] }, serve: (h) => { handler = h; } };
console.error = () => {};
globalThis.fetch = async (url, init) => {
  if (url.endsWith("/auth/v1/user")) return Response.json({ id: A });
  if (url.startsWith("https://api.anthropic.com")) return claude();
  const fn = url.split("/rpc/")[1];
  const lit = (v) => (v === null ? "null" : typeof v === "string" ? `'${v}'` : String(v));
  // named arguments, as PostgREST passes them: a renamed parameter fails here
  const args = Object.entries(JSON.parse(init.body)).map(([k, v]) => `${k} => ${lit(v)}`).join(", ");
  const out = sql(`set role service_role; select public.${fn}(${args})`);
  return out ? new Response(out) : new Response(null, { status: 204 });
};
await import("../functions/talk/index.ts");

let fails = 0;
const is = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; console.log(ok ? `ok   function: ${what}` : `FAIL function: ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); };
const call = async (b) => { const r = await handler(new Request("http://f/talk", { method: "POST", headers: { authorization: "Bearer a.b.c" }, body: JSON.stringify({ level: "B1", lang: "ru", scene: "free", ...b }) })); return { status: r.status, ...(await r.json()) }; };
const day = () => sql("select calls || '/' || failed || '/' || input_tokens || '/' || output_tokens from public.ai_daily");

is("one conversation today", (await call({ action: "status" })).left, 1);
const first = await call({ action: "start" });
is("start", [first.status, first.left, first.turn], [200, 0, 0]);
is("the second one is refused", (await call({ action: "start" })).error, "daily");
const lines = [{ who: "ai", text: "Hi! How are you?" }, { who: "me", text: "I am fine" }];
is("turn", (await call({ action: "turn", talk: first.talk, lines })).turn, 1);
claude = () => new Response("{}", { status: 529 });
is("Claude is busy", (await call({ action: "turn", talk: first.talk, lines })).error, "busy");
claude = () => reply({ reply: "Good!", hints: [] });
is("the failed answer was given back", (await call({ action: "turn", talk: first.talk, lines })).turn, 2);
claude = () => reply({ good: "ok", fixes: [], phrases: [], counts: {} });
is("review", (await call({ action: "review", talk: first.talk, lines })).status, 200);
is("counters: 4 billed calls, 1 failed, tokens", day(), "4/1/40/20");
claude = () => reply({ issues: [{ original: "has", replacement: "have", message: "m", category: "grammar" }], explanation: "ok", level: "A2", phrases: [] });
const w = await call({ action: "write", text: "I has a dog" });
is("writing check", [w.status, w.left, w.result?.issues.length], [200, 2, 1]);
is("its counter", (await call({ action: "write-status" })).left, 2);
is("the shared counter", day(), "5/1/50/25");
process.exit(fails ? 1 : 0);
