// Accounts and sync (P2-2): what the main bundle needs to know before any of it loads.
// Everything else (supabase-js, the engine, the account screen) is in lazy chunks.

const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
export const SUPABASE_URL = env.VITE_SUPABASE_URL ?? "";
export const SUPABASE_KEY = env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "";
/** Without the two variables (tests, forks) accounts are hidden and nothing about them runs. */
export const SYNC_ENABLED = !!(SUPABASE_URL && SUPABASE_KEY);

/** Where supabase-js keeps the session (our own name, so the app can tell without loading it). */
export const AUTH_KEY = "english-daily:auth";
/** Sync bookkeeping: user, last pull, what the server has (see queue.ts). */
export const SYNC_KEY = "english-daily:sync";
/** Tokens from a magic link, moved out of the address before the router sees them. */
export const RETURN_KEY = "english-daily:auth-return";
/** Day the «save your progress» card was closed. */
export const NUDGE_KEY = "english-daily:sync-nudge";

const get = (s: Storage | undefined, k: string) => { try { return s?.getItem(k) ?? null; } catch { return null; } };
export const hasSession = () => SYNC_ENABLED && !!get(globalThis.localStorage, AUTH_KEY);
export const pendingReturn = () => SYNC_ENABLED && !!get(globalThis.sessionStorage, RETURN_KEY);

/**
 * A magic link brings the visitor back as …/#access_token=…&refresh_token=… (or #error=…).
 * The app routes by hash, so the tokens are moved to sessionStorage and the address becomes
 * #settings (or #account on a device without a profile) before anything reads it.
 */
export function captureAuthReturn(): void {
  if (!SYNC_ENABLED || typeof location === "undefined") return;
  const h = location.hash.slice(1);
  if (!/(^|&)(access_token|error_description|error_code)=/.test(h)) return;
  try { sessionStorage.setItem(RETURN_KEY, h); } catch { /* private mode: the sign-in just fails softly */ }
  const target = get(globalThis.localStorage, "english-daily:profile") ? "#settings" : "#account";
  history.replaceState(null, "", location.pathname + location.search + target);
}
