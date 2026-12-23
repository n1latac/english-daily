// Friends as this device knows them: the last overview (kept for offline), when it came, own invite links.
// One small store; the screens subscribe, the background layer (Entry.tsx) and the screens refresh it.
import { useSyncExternalStore } from "react";
import { api, FriendsError, type Fail, type Kind, type Overview } from "./api";
import { figures, type Source } from "./figures";
import { getSyncStatus } from "../sync/status";
import { FRIENDS_KEY, read, sessionUser, setDot, write } from "./config";

/** The server keeps only a hash of a token, so the link itself can be shown again only from here. */
interface Link { token: string; expires: string }
interface Saved {
  user: string;
  data: Overview | null;
  at: number;
  /** The figures last sent, and the day they were sent on. */
  sent?: string;
  /** Friends were off when last asked (another device may turn them on): asked again after a while. */
  offAt?: number;
  links: Record<string, Link>;
}
export interface Live { data: Overview | null; at: number; fail: Fail | null; busy: boolean; links: Record<string, Link> }

const FRESH_MS = 60_000, OFF_MS = 6 * 3_600_000;
const FRIEND = "friend";
const blank = (user: string): Saved => ({ user, data: null, at: 0, links: {} });

function load(): Saved | null {
  const user = sessionUser();
  if (!user) return null;
  try {
    const s = JSON.parse(read(FRIENDS_KEY) ?? "null");
    return s?.user === user && s.links ? s : blank(user);
  } catch { return blank(user); }
}
let saved: Saved | null = load();
let fail: Fail | null = null;
let busy = 0;
let snap: Live;
const subs = new Set<() => void>();
function emit() {
  snap = { data: saved?.data ?? null, at: saved?.at ?? 0, fail, busy: busy > 0, links: saved?.links ?? {} };
  setDot(!!snap.data?.reactions?.some((r) => !r.seen));
  subs.forEach((f) => f());
}
emit();
export const getLive = () => snap;
export const useLive = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, getLive, getLive);

function save(patch: Partial<Saved>) {
  const user = sessionUser();
  if (!user) return;
  saved = { ...(saved?.user === user ? saved : blank(user)), ...patch };
  write(FRIENDS_KEY, JSON.stringify(saved));
  emit();
}
/** The account changed under us (signed out, or in as someone else): start from its own data. */
function follow() {
  if ((saved?.user ?? null) === sessionUser()) return;
  saved = load(); fail = null; emit();
}

const reason = (e: unknown): Fail => (e instanceof FriendsError ? e.fail : "other");

export async function refresh(): Promise<void> {
  follow();
  if (!sessionUser()) return;
  busy++; emit();
  try {
    const data = await api.overview();
    fail = null;
    if (data.me) {
      // links revoked or replaced on another device, or simply over
      const live = new Set(data.invites.map((i) => i.group ?? FRIEND));
      const links = Object.fromEntries(Object.entries(saved?.links ?? {}).filter(([k, l]) => live.has(k) && Date.parse(l.expires) > Date.now()));
      save({ data, at: Date.now(), links, offAt: undefined });
    } else save({ data: { ...EMPTY }, at: Date.now(), links: {}, sent: undefined, offAt: Date.now() });
  } catch (e) { fail = reason(e); } finally { busy--; emit(); }
}
const EMPTY: Overview = { me: null, friends: [], groups: [], reactions: [], invites: [], blocked: [] };

let rounds: Promise<void> = Promise.resolve();
/** Sends the figures when they changed (or the day did), then reads the overview if it is not fresh. */
export function round(src: Source, force = false): Promise<void> {
  return (rounds = rounds.then(() => one(src, force)).catch(() => {}));
}
async function one(src: Source, force: boolean) {
  follow();
  if (!saved) return;
  if (!force && saved.offAt && Date.now() - saved.offAt < OFF_MS) return;
  const f = figures(src), key = `${src.todayKey} ${JSON.stringify(f)}`;
  let sent = false;
  if (key !== saved.sent && !(saved.offAt && force)) {
    try {
      if (await api.publish(f)) { save({ sent: key, offAt: undefined }); sent = true; }
      else save({ offAt: Date.now(), sent: undefined });
    } catch (e) { fail = reason(e); emit(); if (fail === "net" || fail === "missing") return; }
  }
  const off = !!saved.offAt;
  if (force || sent || Date.now() - saved.at > FRESH_MS) await refresh();
  // believed to be off, and the server says they are on (an invite just accepted, another device): now send
  if (off && !sent && saved?.data?.me && !saved.offAt) await one(src, true);
}

/** Turns friends on. Waits its turn: a round that began earlier must not write «off» over it. The figures go
    up before the first look at the list, unless the days of other devices are still coming down. */
export function begin(name: string, src: () => Source): Promise<void> {
  const job = rounds.then(async () => {
    await api.saveName(name);
    renew();
    for (let i = 0; i < 30 && getSyncStatus().state === "syncing"; i++) await new Promise((r) => setTimeout(r, 100));
    await (getSyncStatus().state === "synced" ? one(src(), true) : refresh());
  });
  rounds = job.catch(() => {});
  return job;
}

/** An action, then the fresh picture. Throws the reason, for the screen to say. */
export async function act<R>(fn: () => Promise<R>): Promise<R> {
  const r = await fn();
  await refresh();
  return r;
}

export async function makeLink(group: string | null): Promise<Link> {
  const link = await api.invite(group);
  save({ links: { ...saved?.links, [group ?? FRIEND]: link } });
  void refresh();
  return link;
}
export const linkFor = (l: Live, group: string | null): Link | undefined => l.links[group ?? FRIEND];

/** Shown at once, put back if the server says no. */
export async function react(id: string, kind: Kind | null): Promise<void> {
  const before = saved?.data;
  if (!before) return;
  const mark = <X extends { id: string }>(x: X) => (x.id === id ? { ...x, reacted: kind } : x);
  save({ data: { ...before, friends: before.friends.map(mark), groups: before.groups.map((g) => ({ ...g, members: g.members.map(mark) })) } });
  try { await api.react(id, kind); } catch (e) { save({ data: before }); throw e; }
}

/** The learner has looked at the new reactions. */
export async function seen(): Promise<void> {
  if (!saved?.data?.reactions.some((r) => !r.seen)) return;
  try {
    await api.seen();
    if (saved?.data) save({ data: { ...saved.data, reactions: saved.data.reactions.map((r) => ({ ...r, seen: true })) } });
  } catch { /* the dot stays until next time */ }
}

/** Friends were turned on or off here: what was known about «off» and the last figures is stale. */
export function renew() { save({ offAt: undefined, sent: undefined }); }
