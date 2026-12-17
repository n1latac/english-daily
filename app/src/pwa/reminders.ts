// Page side of reminders: the user's choice (this device only, not in backups) and the
// config the worker reads. See remind.ts for what works without a server.
import { CONFIG_CACHE, CONFIG_PATH, REMINDER_TAG, type ReminderConfig } from "./remind";
import { isStandalone, registration } from "./register";

export interface ReminderPrefs { time: string; notify: boolean }
const KEY = "english-daily:reminder";
export const DEFAULT_PREFS: ReminderPrefs = { time: "19:00", notify: false };

export function loadPrefs(): ReminderPrefs {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (p && typeof p.time === "string") return { time: p.time, notify: !!p.notify };
  } catch { /* fall through */ }
  return DEFAULT_PREFS;
}

export function savePrefs(p: ReminderPrefs) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private mode */ }
}

/**
 * What the notification switch can honestly do here:
 * ok — periodic background sync is allowed (installed Chrome/Edge app);
 * install — the browser could, but only in the installed app;
 * blocked — installed, but the browser has not allowed background sync (it decides by use);
 * denied — notifications are blocked in the browser's settings;
 * none — this browser can't wake the app without a server (Safari, Firefox).
 */
export type NotifySupport = "ok" | "install" | "blocked" | "denied" | "none";

type PeriodicSync = { register(tag: string, o: { minInterval: number }): Promise<void>; unregister(tag: string): Promise<void> };
const periodic = (r: ServiceWorkerRegistration | null) => (r as (ServiceWorkerRegistration & { periodicSync?: PeriodicSync }) | null)?.periodicSync;

export async function notifySupport(): Promise<NotifySupport> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("Notification" in window)
    || !("periodicSync" in ServiceWorkerRegistration.prototype)) return "none";
  if (Notification.permission === "denied") return "denied";
  if (!isStandalone()) return "install";
  try {
    const s = await navigator.permissions.query({ name: "periodic-background-sync" as PermissionName });
    return s.state === "granted" ? "ok" : "blocked";
  } catch { return "blocked"; }
}

export async function enableNotify(): Promise<NotifySupport> {
  const s = await notifySupport();
  if (s !== "ok") return s;
  if (Notification.permission !== "granted" && (await Notification.requestPermission()) !== "granted") return "denied";
  const ps = periodic(registration() ?? (await navigator.serviceWorker.ready));
  if (!ps) return "none";
  try { await ps.register(REMINDER_TAG, { minInterval: 60 * 60 * 1000 }); } catch { return "blocked"; }
  return "ok";
}

export async function disableNotify() {
  try { await periodic(registration())?.unregister(REMINDER_TAG); } catch { /* not registered */ }
  try { await (await caches.open(CONFIG_CACHE)).delete(configUrl()); } catch { /* no Cache Storage */ }
}

const configUrl = () => new URL(CONFIG_PATH, new URL(import.meta.env.BASE_URL, location.href)).href;

/** Keep the worker's copy current; `shown` survives so one reminder a day stays one. */
export async function writeConfig(c: Omit<ReminderConfig, "shown">) {
  if (typeof caches === "undefined") return;
  try {
    const cache = await caches.open(CONFIG_CACHE);
    const old = await cache.match(configUrl()).then((r) => (r ? (r.json() as Promise<ReminderConfig>) : null)).catch(() => null);
    const next: ReminderConfig = { ...c, ...(old?.shown ? { shown: old.shown } : {}) };
    await cache.put(configUrl(), new Response(JSON.stringify(next), { headers: { "content-type": "application/json" } }));
  } catch { /* storage full or blocked */ }
}

export function clearReminders() {
  try { localStorage.removeItem(KEY); } catch { /* private mode */ }
  void disableNotify();
}

export function saveFile(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
