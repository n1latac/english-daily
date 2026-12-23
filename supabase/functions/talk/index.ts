// Supabase Edge Function `talk`: the AI conversation partner on the project's own Claude key.
// All the logic is in handler.ts. Secrets and deployment: supabase/AI.md.
import { createHandler } from "./handler.ts";

// deno-lint-ignore no-explicit-any
const D = (globalThis as any).Deno;
D.serve(createHandler({ env: (name) => D.env.get(name), fetch: (url, init) => fetch(url, init) }));
