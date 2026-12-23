// supabase-js, created on first use. Only lazy chunks import this file.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { AUTH_KEY, RETURN_KEY, SUPABASE_KEY, SUPABASE_URL } from "./config";
import { inviteQuery } from "../friends/config";

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  return (client ??= createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: {
      storageKey: AUTH_KEY,
      persistSession: true,
      autoRefreshToken: true,
      // Implicit flow: the link works when opened in another browser than the one that asked for it
      // (PKCE would need the verifier from the first one). The tokens arrive in the #hash, which
      // config.ts/captureAuthReturn moves out of the way of the router; we hand them over here.
      flowType: "implicit",
      detectSessionInUrl: false,
    },
  }));
}

/** Finishes a magic-link return. "ok", an error text from the server, or null when there was none. */
export async function consumeReturn(): Promise<{ ok: true } | { ok: false; error: string } | null> {
  let raw: string | null = null;
  try { raw = sessionStorage.getItem(RETURN_KEY); sessionStorage.removeItem(RETURN_KEY); } catch { /* blocked */ }
  if (!raw) return null;
  const p = new URLSearchParams(raw);
  const access = p.get("access_token"), refresh = p.get("refresh_token");
  if (access && refresh) {
    const { error } = await supabase().auth.setSession({ access_token: access, refresh_token: refresh });
    return error ? { ok: false, error: error.message } : { ok: true };
  }
  return { ok: false, error: p.get("error_code") ?? p.get("error_description") ?? "unknown" };
}

/** The address a link from the email (or Google) brings back to: this page, without hash or query. */
export const returnUrl = () => location.origin + location.pathname;

/**
 * Why a request failed, in the words the screen needs: too many tries (and for how long), no network,
 * a code that is wrong or old, or something else (kept for the details line).
 */
export type AuthFail = { kind: "rate"; minutes: number } | { kind: "net" } | { kind: "bad" } | { kind: "other"; detail: string };

export function authFail(e: { status?: number; code?: string; message?: string; name?: string } | null | undefined): AuthFail | null {
  if (!e) return null;
  const msg = e.message ?? "";
  if (e.name === "AuthRetryableFetchError" || e.name === "TypeError" || /fetch|network/i.test(msg) || e.status === 0) return { kind: "net" };
  if (e.status === 429 || /rate.?limit|request this after/i.test(`${e.code} ${msg}`)) {
    // «…you can only request this after 37 seconds» / the mail limit, which lasts up to an hour
    const sec = Number(/after (\d+) second/i.exec(msg)?.[1]);
    const minutes = sec ? Math.max(1, Math.ceil(sec / 60)) : /email/i.test(`${e.code} ${msg}`) ? 60 : 5;
    return { kind: "rate", minutes };
  }
  if (e.code === "otp_expired" || e.code === "otp_disabled" || /token has expired|invalid/i.test(msg)) return { kind: "bad" };
  return { kind: "other", detail: msg || e.code || "unknown" };
}

/** Sends the email with a 6-digit code (and the old-style link, which still works). */
export async function sendCode(email: string): Promise<AuthFail | null> {
  try {
    const { error } = await supabase().auth.signInWithOtp({ email, options: { emailRedirectTo: returnUrl() + inviteQuery(), shouldCreateUser: true } });
    return authFail(error);
  } catch (e) { return authFail(e as Error) ?? { kind: "net" }; }
}

/** Checks the code from the email; on success supabase-js stores the session. */
export async function verifyCode(email: string, token: string): Promise<AuthFail | null> {
  try {
    const { error } = await supabase().auth.verifyOtp({ email, token, type: "email" });
    return authFail(error);
  } catch (e) { return authFail(e as Error) ?? { kind: "net" }; }
}

/** Leaves for Google; it comes back to returnUrl() with the tokens in the #hash (and a waiting invite), like the email link. */
export async function signInGoogle(): Promise<AuthFail | null> {
  try {
    const { error } = await supabase().auth.signInWithOAuth({ provider: "google", options: { redirectTo: returnUrl() + inviteQuery() } });
    return authFail(error);
  } catch (e) { return authFail(e as Error) ?? { kind: "net" }; }
}
