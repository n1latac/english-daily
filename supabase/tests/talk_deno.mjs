// The Edge Function in real Deno over real HTTP: type check, imports, secrets from the environment, CORS,
// the client hanging up on a silent Claude. PostgREST is played by psql on the throwaway database.
// Started by ai_usage.sh when Deno is there: DENO=/path/to/deno, or `deno` in PATH.
import { execFile, execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DENO = process.env.DENO || "deno";
const here = dirname(fileURLToPath(import.meta.url));
const A = "00000000-0000-0000-0000-0000000000e1";
const SITE = "https://n1latac.github.io";
let fails = 0;
const is = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; console.log(ok ? `ok   deno: ${what}` : `FAIL deno: ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); };
const sql = (s) => new Promise((yes, no) => execFile("psql", ["-XqAt", "-v", "ON_ERROR_STOP=1", "-c", s], (e, out) => (e ? no(e) : yes(out.trim()))));

let checked = "";
try { execFileSync(DENO, ["check", "--no-config", join(here, "../functions/talk/index.ts")], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { checked = String(e.stderr).slice(0, 1500); }
is("types and .ts imports", checked, "");

await sql(`insert into auth.users values ('${A}')`);
let mode = "ok", key = "", hungUp = 0;
const seen = [];
const upstream = createServer(async (req, res) => {
  let body = ""; for await (const c of req) body += c;
  const send = (status, x) => { res.writeHead(status, { "content-type": "application/json" }); res.end(x); };
  if (req.url === "/auth/v1/user") return req.headers.authorization === "Bearer good.body.sig" ? send(200, JSON.stringify({ id: A })) : send(401, "{}");
  if (req.url.startsWith("/rest/v1/rpc/")) {
    key = `${req.headers.apikey}|${req.headers.authorization ?? ""}`;
    const args = Object.entries(JSON.parse(body)).map(([k, v]) => `${k} => ${v === null ? "null" : typeof v === "string" ? `'${v}'` : v}`).join(", ");
    try { const out = await sql(`set role service_role; select public.${req.url.split("/").pop()}(${args})`); return out ? send(200, out) : (res.writeHead(204), res.end()); } catch { return send(500, "{}"); }
  }
  if (req.url === "/claude") {
    seen.push({ key: req.headers["x-api-key"], body: JSON.parse(body) });
    if (mode === "hang") { res.on("close", () => { hungUp++; }); return; }
    if (mode === "busy") return send(529, "{}");
    const isText = JSON.parse(body).system.includes("writing teacher"), isReview = JSON.parse(body).system.includes("a kind English teacher");
    const out = isText ? { issues: [{ original: "has", replacement: "have", message: "Форма глагола", category: "grammar" }], explanation: "Хорошо", level: "A2", phrases: [] }
      : isReview ? { good: "Молодец", fixes: [], phrases: [], counts: {} } : { reply: "Hi! How are you?", hints: ["I am..."] };
    return send(200, JSON.stringify({ stop_reason: "end_turn", content: [{ type: "thinking", thinking: "" }, { type: "text", text: JSON.stringify(out) }], usage: { input_tokens: 10, output_tokens: 5 } }));
  }
  send(404, "{}");
});
await new Promise((r) => upstream.listen(0, "127.0.0.1", r));
const up = `http://127.0.0.1:${upstream.address().port}`;

/** Starts the function with these secrets; gives its address and the lines it logged. */
async function start(env) {
  const free = createServer(); await new Promise((r) => free.listen(0, "127.0.0.1", r));
  const port = free.address().port; await new Promise((r) => free.close(r));
  const p = spawn(DENO, ["run", "--no-config", "--allow-net=127.0.0.1", "--allow-env", join(here, "deno_entry.ts")], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME, ...(process.env.DENO_DIR ? { DENO_DIR: process.env.DENO_DIR } : {}), NO_COLOR: "1", DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${port}`, SUPABASE_URL: up, FAKE_CLAUDE: `${up}/claude`, ...env },
  });
  const f = { url: `http://127.0.0.1:${port}/talk`, log: "", stop: () => new Promise((r) => { p.once("exit", r); p.kill(); }) };
  p.stdout.on("data", (d) => { f.log += d; }); p.stderr.on("data", (d) => { f.log += d; });
  for (let i = 0; i < 100; i++) { try { await fetch(f.url, { method: "OPTIONS" }); return f; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  await f.stop();
  throw new Error(`the function did not start:\n${f.log}`);
}
const caller = (f) => async (b, h = {}) => {
  const r = await fetch(f.url, { method: "POST", headers: { origin: SITE, authorization: "Bearer good.body.sig", "content-type": "application/json", ...h }, body: JSON.stringify({ level: "B1", lang: "ru", scene: "free", ...b }) });
  return { status: r.status, cors: r.headers.get("access-control-allow-origin"), ...(await r.json()) };
};
const lines = [{ who: "ai", text: "Hi! How are you?" }, { who: "me", text: "my secret answer" }];

try {
  const f = await start({ SUPABASE_SECRET_KEYS: '{"default":"sb_secret_x"}', SUPABASE_SERVICE_ROLE_KEY: "old", ANTHROPIC_API_KEY: " sk-ant-fake\n", TALK_PER_DAY: "2" });
  const call = caller(f);
  const pre = await fetch(f.url, { method: "OPTIONS", headers: { origin: SITE, "access-control-request-method": "POST", "access-control-request-headers": "authorization,apikey,content-type" } });
  is("CORS preflight", [pre.status, pre.headers.get("access-control-allow-origin"), pre.headers.get("access-control-allow-headers"), await pre.text()], [204, SITE, "authorization, apikey, content-type, x-client-info", ""]);
  is("another site is refused", (await fetch(f.url, { method: "OPTIONS", headers: { origin: "https://evil.example" } })).status, 403);
  is("signed out", (await call({ action: "status" }, { authorization: "Bearer x.y.z" })).error, "auth");
  is("a limit from the secrets", (await call({ action: "status" })).left, 2);
  is("the new secret key goes in apikey only", key, "sb_secret_x|");
  const t = await call({ action: "start" });
  is("start", [t.status, t.left, t.cors], [200, 1, SITE]);
  is("the Claude key, trimmed", seen.at(-1).key, "sk-ant-fake");
  is("answer", (await call({ action: "turn", talk: t.talk, lines })).turn, 1);
  mode = "busy";
  is("Claude is overloaded", (await call({ action: "turn", talk: t.talk, lines })).error, "busy");
  mode = "hang";
  const t0 = Date.now();
  is("Claude is silent: given up", (await call({ action: "turn", talk: t.talk, lines })).error, "busy");
  is("in time (30 s, here 0.3 s)", Date.now() - t0 < 3000, true);
  await new Promise((r) => setTimeout(r, 200));
  is("the connection to Claude is closed", hungUp, 1);
  mode = "ok";
  is("both failures were given back", (await call({ action: "turn", talk: t.talk, lines })).turn, 2);
  is("review in Russian survives the way", (await call({ action: "review", talk: t.talk, lines })).review?.good, "Молодец");
  is("writing check", (await call({ action: "write", text: "I has a dog" })).result?.issues[0].message, "Форма глагола");
  is("20 at once: only what is left", (await Promise.all(Array.from({ length: 20 }, () => call({ action: "write", text: "I has a dog" })))).filter((r) => r.status === 200).length, 2);
  is("too long", (await call({ action: "write", text: "x".repeat(3001) })).status, 413);
  is("only codes in the log", [/"claude":"http","status":529/.test(f.log), /"claude":"timeout"/.test(f.log), /secret answer|sk-ant|sb_secret/.test(f.log)], [true, true, false]);
  await f.stop();

  const g = await start({ SUPABASE_SERVICE_ROLE_KEY: "eyJold" });
  is("no Claude key: not set up", (await caller(g)({ action: "status" })).error, "setup");
  await g.stop();
  const h = await start({ SUPABASE_SERVICE_ROLE_KEY: "eyJold", ANTHROPIC_API_KEY: "k", TALK_GLOBAL_CALLS: "0" });
  is("switched off by TALK_GLOBAL_CALLS=0", (await caller(h)({ action: "status" })).full, true);
  is("the old service key works too", key, "eyJold|Bearer eyJold");
  await h.stop();
} catch (e) { fails++; console.log(`FAIL deno: ${e.message}`); }
upstream.close(); upstream.closeAllConnections();
process.exit(fails ? 1 : 0);
