// The running sync: supabase-js session, debounced pushes, pulls on open and on return to the tab,
// retries with back-off, and the status for the indicator. Loaded lazily (boot.ts) only when the
// learner is signed in or opens the account section and signs in.
import { browserKeyValue, onLocalWrite } from "../storage";
import { keyOf } from "../engine/date";
import { consumeReturn, sendCode, signInGoogle, supabase, verifyCode as verify, type AuthFail } from "./client";
import { supabaseRemote } from "./remote";
import { syncOnce, type ProfileChoice } from "./sync";
import { getSyncStatus, resetSyncStatus, setSyncStatus } from "./status";
import { SYNC_KEY } from "./config";

/** Event the app listens to (state/useAppState.ts): stored data changed under it. */
export const APPLIED_EVENT = "english-daily:synced";
const DEBOUNCE_MS = 2500;
const RETRY_MS = [5_000, 30_000, 120_000, 600_000];

let started = false;
let running: Promise<void> | null = null;
let again = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let failures = 0;
let choose: ((x: "local" | "remote") => void) | null = null;
const listeners = new Set<(c: ProfileChoice | null) => void>();
let choice: ProfileChoice | null = null;

const kv = () => browserKeyValue();
const offline = () => typeof navigator !== "undefined" && navigator.onLine === false;

function setChoice(c: ProfileChoice | null) { choice = c; listeners.forEach((f) => f(c)); }
export const currentChoice = () => choice;
export function onChoice(f: (c: ProfileChoice | null) => void) { listeners.add(f); return () => { listeners.delete(f); }; }
export function resolveChoice(x: "local" | "remote") { choose?.(x); }

async function round() {
  if (!started) return;
  if (offline()) { setSyncStatus({ state: "offline" }); return; }
  setSyncStatus({ state: "syncing" });
  try {
    const res = await syncOnce({
      remote: supabaseRemote(supabase()),
      kv: kv(),
      now: () => new Date().toISOString(),
      today: () => keyOf(new Date()),
      ask: (c) => new Promise((resolve) => {
        setChoice(c);
        choose = (x) => { choose = null; setChoice(null); resolve(x); };
      }),
      applied: () => dispatchEvent(new Event(APPLIED_EVENT)),
    });
    if (!res) { resetSyncStatus(); return; }
    failures = 0;
    setSyncStatus({ state: "synced", email: res.email, at: new Date().toISOString(), error: undefined });
  } catch (e) {
    failures++;
    const net = offline() || e instanceof TypeError || /fetch|network/i.test(String((e as Error)?.message));
    setSyncStatus({ state: net ? "offline" : "error", error: net ? undefined : String((e as Error)?.message ?? e) });
    schedule(RETRY_MS[Math.min(failures - 1, RETRY_MS.length - 1)]);
  }
}

/** Runs a sync now, or right after the one in flight. */
export function syncNow(): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  if (running) { again = true; return running; }
  running = round().finally(() => {
    running = null;
    if (again) { again = false; void syncNow(); }
  });
  return running;
}

export function schedule(ms = DEBOUNCE_MS) {
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), ms);
}

let starting: Promise<void> | null = null;
/**
 * Starts the engine once per page: finishes a magic-link return, then syncs if there is a session.
 * A broken or expired link leaves its error in the status (state "off", `error`).
 */
export function start(): Promise<void> {
  return (starting ??= boot().finally(() => { starting = null; }));
}

async function boot() {
  const ret = await consumeReturn().catch((e) => ({ ok: false as const, error: String(e?.message ?? e) }));
  if (ret && !ret.ok) setSyncStatus({ state: "off", error: `link:${ret.error}` });
  if (started) { if (ret?.ok) await syncNow(); return; }
  const { data } = await supabase().auth.getSession();
  if (!data.session) {
    // main.tsx and the sign-in page both start the engine on a return: the later start finds the tokens
    // already taken, and must leave the error of the first one on the screen
    if (ret?.ok || !getSyncStatus().error?.startsWith("link:")) resetSyncStatus();
    return;
  }
  started = true;
  setSyncStatus({ state: "syncing", email: data.session.user.email, error: undefined });
  onLocalWrite(() => schedule());
  if (!wired) wire();
  await syncNow();
}

let wired = false;
function wire() {
  wired = true;
  addEventListener("online", () => { if (started) void syncNow(); });
  addEventListener("offline", () => { if (started) setSyncStatus({ state: "offline" }); });
  document.addEventListener("visibilitychange", () => {
    if (!started) return;
    if (document.visibilityState === "visible") void syncNow();
    // leaving the tab: send what is waiting instead of waiting for the debounce
    else if (timer) void syncNow();
  });
  supabase().auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT" && started) stop(); });
}

function stop() {
  started = false;
  clearTimeout(timer);
  onLocalWrite(null);
  try { kv().removeItem(SYNC_KEY); } catch { /* ignore */ }
  resetSyncStatus();
}

export { sendCode, signInGoogle };

/** Checks the code and, when it fits, starts syncing (the screen shows the arrival meanwhile). */
export async function verifyCode(email: string, token: string): Promise<AuthFail | null> {
  const fail = await verify(email, token);
  if (!fail) void start();
  return fail;
}

/** Signs out on this device; the data on it stays. `flush`: send what is waiting first. */
export async function signOut(flush = true) {
  if (flush && started && !offline() && !choice) await syncNow().catch(() => {});
  stop();
  await supabase().auth.signOut({ scope: "local" });
}

/** Deletes the account and everything on the server; the data on this device stays. */
export async function deleteAccount(): Promise<string | null> {
  const { error } = await supabase().rpc("delete_my_account");
  if (error) return error.message;
  await supabase().auth.signOut({ scope: "local" });
  stop();
  return null;
}
