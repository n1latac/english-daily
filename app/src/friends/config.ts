// Friends (P2-6): what the main bundle needs to know before any of it loads — the flag, the addresses,
// an invite that waits for sign-in or the setup, and the dot on the header button. The rest is lazy.
import { useSyncExternalStore } from "react";
import { AUTH_KEY, SYNC_ENABLED } from "../sync/config";

const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
/** Opened as …/#friends-on, a browser sees friends before everyone does (…/#friends-off takes it back). */
export const PREVIEW_KEY = "english-daily:friends-preview";
/** Friends as last seen: the account, on or off, the overview for offline, own links (friends/live.ts). This device only. */
export const FRIENDS_KEY = "english-daily:friends";
/** Where to go once signed in: an invite, or the friends screen. */
export const PENDING_KEY = "english-daily:friends-next";
const PENDING_MS = 7 * 86_400_000;

const store = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };
export const read = (k: string): string | null => { try { return store()?.getItem(k) ?? null; } catch { return null; } };
export const write = (k: string, v: string | null) => { try { if (v === null) store()?.removeItem(k); else store()?.setItem(k, v); } catch { /* private mode */ } };

const hasPage = typeof location !== "undefined" && typeof history !== "undefined";
/** The preview switch in the address. Answers true when it was there. */
function previewSwitch(): boolean {
  const m = hasPage && /^#friends-(on|off)$/.exec(location.hash);
  if (!m) return false;
  write(PREVIEW_KEY, m[1] === "on" ? "1" : null);
  history.replaceState(null, "", `${location.pathname}${location.search}${m[1] === "on" ? "#friends" : "#today"}`);
  return true;
}
previewSwitch();
if (hasPage) addEventListener("hashchange", () => { if (previewSwitch()) location.reload(); });

/** VITE_FRIENDS=1 once supabase/migrations/0004_friends.sql has been run (supabase/FRIENDS.md). */
export const FRIENDS_ENABLED = SYNC_ENABLED && (env.VITE_FRIENDS === "1" || read(PREVIEW_KEY) === "1");

const TOKEN = /^[\w-]{16,64}$/;
/** The token of an invite address (#/i/…), or null. Always null while friends are off. */
export const inviteToken = (hash: string): string | null => {
  const t = FRIENDS_ENABLED && hash.startsWith("#/i/") ? hash.slice(4) : "";
  return TOKEN.test(t) ? t : null;
};

/** Come back to this address after signing in (and the setup, for a new learner). */
export function setPending(to: string | null, now = Date.now()) { write(PENDING_KEY, to && JSON.stringify({ to, at: now })); }
export function getPending(now = Date.now()): string | null {
  try {
    const p = JSON.parse(read(PENDING_KEY) ?? "null");
    return p && ((FRIENDS_ENABLED && p.to === "#friends") || inviteToken(p.to)) && now - p.at < PENDING_MS ? p.to : null;
  } catch { return null; }
}

/**
 * The email with the code also has a link, and it may open in another browser than the one that holds the
 * waiting invite (a chat's built-in one, for example). So that link carries the invite itself: ?invite=…
 */
export function inviteQuery(): string {
  const t = inviteToken(getPending() ?? "");
  return t ? `?invite=${t}` : "";
}
/** Takes ?invite=… out of the address and keeps it for after the sign-in. Before the first render. */
export function captureInvite(): void {
  if (!hasPage || !location.search.includes("invite=")) return;
  const q = new URLSearchParams(location.search), to = `#/i/${q.get("invite")}`;
  q.delete("invite");
  const rest = q.toString();
  history.replaceState(null, "", location.pathname + (rest ? `?${rest}` : "") + location.hash);
  if (inviteToken(to)) setPending(to);
}

/** The signed-in account's id, without loading supabase-js. */
export function sessionUser(): string | null {
  try { return JSON.parse(read(AUTH_KEY) ?? "null")?.user?.id ?? null; } catch { return null; }
}

// ---------- the dot: a new reaction waits ----------
let dot = false;
const subs = new Set<() => void>();
export function setDot(on: boolean) { if (on !== dot) { dot = on; subs.forEach((f) => f()); } }
const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useDot = () => useSyncExternalStore(sub, () => dot, () => false);
