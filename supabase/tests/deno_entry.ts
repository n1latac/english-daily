// Runs the function as Supabase does (Deno, index.ts), but with Claude's address sent to a local stand-in.
// Long timeouts are cut to 1 %, so that a silent Claude can be waited for. For talk_deno.mjs only.
const fake = Deno.env.get("FAKE_CLAUDE")!;
const real = globalThis.fetch;
globalThis.fetch = (url: string | URL | Request, init?: RequestInit) =>
  real(String(url).startsWith("https://api.anthropic.com/") ? fake : url, init);
const timeout = AbortSignal.timeout.bind(AbortSignal);
AbortSignal.timeout = (ms: number) => timeout(ms >= 30_000 ? ms / 100 : ms);
await import("../functions/talk/index.ts");
