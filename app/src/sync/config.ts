// Accounts and sync (P2-2): what the main bundle needs to know before any of it loads.
// Everything else (supabase-js, the engine, the account screen) is in lazy chunks.

const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
export const SUPABASE_URL = env.VITE_SUPABASE_URL ?? "";
export const SUPABASE_KEY = env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "";
/** Without the two variables (tests, forks) accounts are hidden and nothing about them runs. */
export const SYNC_ENABLED = !!(SUPABASE_URL && SUPABASE_KEY);
/** «Sign in with Google»: shown only once Google is set up in the dashboard (VITE_AUTH_GOOGLE=1). */
export const GOOGLE_ENABLED = SYNC_ENABLED && env.VITE_AUTH_GOOGLE === "1";

/** Where supabase-js keeps the session (our own name, so the app can tell without loading it). */
export const AUTH_KEY = "english-daily:auth";
/** Sync bookkeeping: user, last pull, what the server has (see queue.ts). */
export const SYNC_KEY = "english-daily:sync";
/** Tokens from an email link or Google, moved out of the address before the router sees them. */
export const RETURN_KEY = "english-daily:auth-return";
/** Day the «save your progress» card was closed. */
export const NUDGE_KEY = "english-daily:sync-nudge";

const get = (s: Storage | undefined, k: string) => { try { return s?.getItem(k) ?? null; } catch { return null; } };
export const hasSession = () => SYNC_ENABLED && !!get(globalThis.localStorage, AUTH_KEY);
export const pendingReturn = () => SYNC_ENABLED && !!get(globalThis.sessionStorage, RETURN_KEY);

let back = false;
/**
 * This page was opened by a return from Google or an email link (until the visitor goes elsewhere).
 * The sign-in page has to know: the engine takes the tokens at once, and the session is stored only later.
 */
export const cameBack = () => back;

/**
 * An email link (or Google) brings the visitor back as …/#access_token=…&refresh_token=… (or #error=…).
 * The app routes by hash, so the tokens are moved to sessionStorage and the address becomes
 * #account (the sign-in page) before anything reads it.
 */
export function captureAuthReturn(): void {
  if (!SYNC_ENABLED || typeof location === "undefined") return;
  const h = location.hash.slice(1);
  if (!/(^|&)(access_token|error_description|error_code)=/.test(h)) return;
  back = true;
  addEventListener("hashchange", () => { back = false; }, { once: true });
  try { sessionStorage.setItem(RETURN_KEY, h); } catch { /* private mode: the sign-in just fails softly */ }
  history.replaceState(null, "", location.pathname + location.search + "#account");
}
