// Service worker. Built on its own by the `pwa` plugin in vite.config.ts, which replaces
// self.__PRECACHE with every file of the build (index.html as "./") and __VERSION__ with
// a hash of their contents, so each deploy that changes anything is a new worker.
//
// - install: download everything into a cache of this version; wait (no skipWaiting):
//   the page shows «Доступна новая версия» and sends SKIP_WAITING when the user agrees.
// - fetch: precached files from the cache, page loads (the app routes by #hash) get index.html.
// - periodicsync: the reminder (see remind.ts).
import { CONFIG_CACHE, CONFIG_PATH, localKey, REMINDER_TAG, shouldRemind, type ReminderConfig } from "./remind";

// Minimal worker types: the DOM lib the app compiles with has no ServiceWorkerGlobalScope.
type Ev = Event & { waitUntil(p: Promise<unknown>): void };
type FetchEv = Ev & { request: Request; respondWith(r: Promise<Response> | Response): void };
type SyncEv = Ev & { tag: string };
type ClickEv = Ev & { notification: Notification & { data?: { url?: string } } };
type WinClient = { url: string; visibilityState: DocumentVisibilityState; focus(): Promise<unknown>; navigate(u: string): Promise<unknown> };
interface Scope {
  __PRECACHE: string[];
  registration: ServiceWorkerRegistration;
  clients: { claim(): Promise<void>; matchAll(o: object): Promise<WinClient[]>; openWindow(u: string): Promise<unknown> };
  skipWaiting(): Promise<void>;
  addEventListener(type: string, fn: (e: never) => void): void;
}
const sw = self as unknown as Scope;

const VERSION = "__VERSION__";
const CACHE = `ed-app-${VERSION}`;
const scope = sw.registration.scope;
const abs = (p: string) => new URL(p, scope).href;
const PRECACHE = sw.__PRECACHE.map(abs);
const INDEX = abs("./");

sw.addEventListener("install", (e: Ev) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE.map((u) => new Request(u, { cache: "reload" })))));
});

sw.addEventListener("activate", (e: Ev) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("ed-app-") && k !== CACHE) await caches.delete(k);
    await sw.clients.claim();
  })());
});

sw.addEventListener("message", (e: MessageEvent) => {
  if (e.data?.type === "SKIP_WAITING") void sw.skipWaiting();
});

sw.addEventListener("fetch", (e: FetchEv) => {
  const req = e.request;
  if (req.method !== "GET" || !req.url.startsWith(scope)) return;
  if (req.mode === "navigate") {
    // one page: any address inside the scope is the app
    e.respondWith(caches.match(INDEX, { cacheName: CACHE }).then((r) => r ?? fetch(req)).catch(() => fetch(req)));
    return;
  }
  const url = req.url.split("#")[0];
  e.respondWith(caches.match(url, { cacheName: CACHE }).then((r) => r ?? fetch(req)));
});

// ---------- reminder ----------

async function readConfig(): Promise<ReminderConfig | null> {
  const r = await (await caches.open(CONFIG_CACHE)).match(abs(CONFIG_PATH));
  return r ? r.json() : null;
}

async function remind() {
  const c = await readConfig();
  if (!c || !shouldRemind(c, new Date())) return;
  // the app is open in front of the user: no need
  const open = await sw.clients.matchAll({ type: "window", includeUncontrolled: true });
  if (open.some((w) => w.visibilityState === "visible")) return;
  await sw.registration.showNotification(c.title, {
    body: c.body, tag: REMINDER_TAG, icon: abs("icon-192.png"), badge: abs("icon-192.png"), data: { url: c.url },
  });
  const shown: ReminderConfig = { ...c, shown: localKey(new Date()) };
  await (await caches.open(CONFIG_CACHE)).put(abs(CONFIG_PATH), new Response(JSON.stringify(shown), { headers: { "content-type": "application/json" } }));
}

sw.addEventListener("periodicsync", (e: SyncEv) => {
  if (e.tag === REMINDER_TAG) e.waitUntil(remind());
});

sw.addEventListener("notificationclick", (e: ClickEv) => {
  e.notification.close();
  const url = e.notification.data?.url ?? INDEX;
  e.waitUntil((async () => {
    const wins = await sw.clients.matchAll({ type: "window", includeUncontrolled: true });
    const w = wins[0];
    if (w) { await w.focus(); await w.navigate(url).catch(() => {}); } else await sw.clients.openWindow(url);
  })());
});
