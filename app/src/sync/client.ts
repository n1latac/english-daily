// supabase-js, created on first use. Only lazy chunks import this file.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { AUTH_KEY, RETURN_KEY, SUPABASE_KEY, SUPABASE_URL } from "./config";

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

/** The address a magic link brings back to: this page, without hash or query. */
export const returnUrl = () => location.origin + location.pathname;

export async function sendLink(email: string): Promise<string | null> {
  const { error } = await supabase().auth.signInWithOtp({ email, options: { emailRedirectTo: returnUrl(), shouldCreateUser: true } });
  return error ? (error.status === 429 ? "rate" : error.message) : null;
}
