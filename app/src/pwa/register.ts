// Page side of the PWA: registers the worker, notices a new version, keeps the install
// prompt. A tiny store read with useSyncExternalStore (usePwa), no context needed.
import { useSyncExternalStore } from "react";

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export interface PwaState {
  /** A new version is downloaded and waits for «Обновить». */
  update: boolean;
  /** Chrome/Edge/Samsung: the install dialog can be opened from our own button. */
  canInstall: boolean;
  /** Opened from the home screen / as an app window. */
  standalone: boolean;
  /** The worker controls the page: the app opens without network. */
  offline: boolean;
  /** Installed in this session (appinstalled). */
  installed: boolean;
}

let state: PwaState = {
  update: false,
  canInstall: false,
  standalone: isStandalone(),
  offline: typeof navigator !== "undefined" && !!navigator.serviceWorker?.controller,
  installed: false,
};
let prompt: InstallPrompt | null = null;
let reg: ServiceWorkerRegistration | null = null;
let reloading = false;
const subs = new Set<() => void>();

const set = (patch: Partial<PwaState>) => { state = { ...state, ...patch }; subs.forEach((f) => f()); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export function usePwa(): PwaState {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (typeof matchMedia === "function" && matchMedia("(display-mode: standalone)").matches)
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** iPhone/iPad (iPadOS reports itself as a Mac with touch). Install there only by «Поделиться → На экран Домой». */
export function isIos(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  if (/Android/.test(ua)) return false;
  return /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export async function install(): Promise<boolean> {
  if (!prompt) return false;
  const p = prompt;
  prompt = null;
  set({ canInstall: false });
  await p.prompt();
  const { outcome } = await p.userChoice;
  return outcome === "accepted";
}

/** Take the waiting version and reload once it controls the page. */
export function applyUpdate() {
  const w = reg?.waiting;
  if (!w) { location.reload(); return; }
  reloading = true;
  w.postMessage({ type: "SKIP_WAITING" });
}

export function registration(): ServiceWorkerRegistration | null { return reg; }

/** Call once at start-up. The worker is registered only in production builds. */
export function initPwa() {
  if (typeof window === "undefined") return;
  addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // no mini-infobar: our own quiet button in Settings
    prompt = e as InstallPrompt;
    set({ canInstall: true });
  });
  addEventListener("appinstalled", () => { prompt = null; set({ canInstall: false, installed: true }); });
  matchMedia?.("(display-mode: standalone)").addEventListener?.("change", () => set({ standalone: isStandalone() }));

  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  const sw = navigator.serviceWorker;
  const hadController = !!sw.controller;
  sw.addEventListener("controllerchange", () => {
    set({ offline: true });
    if (!hadController) return; // first install: nothing to reload
    // the user asked, or the tab is in the background (another tab took the update)
    if (reloading || document.visibilityState === "hidden") location.reload();
    else set({ update: true });
  });

  const watch = (r: ServiceWorkerRegistration) => {
    if (r.waiting && sw.controller) set({ update: true });
    r.addEventListener("updatefound", () => {
      const n = r.installing;
      n?.addEventListener("statechange", () => { if (n.state === "installed" && sw.controller) set({ update: true }); });
    });
  };

  const go = () => {
    const base = import.meta.env.BASE_URL;
    sw.register(`${base}sw.js`, { scope: base }).then((r) => {
      reg = r;
      watch(r);
      void sw.ready.then(() => set({ offline: true }));
      // look for a new version when the app comes back to the front, and hourly while open
      const check = () => { if (navigator.onLine) r.update().catch(() => {}); };
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
      setInterval(check, 60 * 60 * 1000);
    }).catch(() => { /* private mode, blocked: the app still works online */ });
  };
  // after the first screen: the worker's downloads must not compete with it
  if (document.readyState === "complete") go(); else addEventListener("load", go, { once: true });
}
