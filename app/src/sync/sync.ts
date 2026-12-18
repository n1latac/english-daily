// One sync round (pull, then push) over a Remote and a KeyValue. No browser globals here, so the
// unit tests drive it with a fake server; engine.ts adds timers, events and supabase-js.
import type { KeyValue } from "../storage";
import type { Profile } from "../types";
import { applyRows, assertNoSecrets, readLocal, toRows, writeLocal } from "./rows";
import { applyPull, emptyShadow, markPushed, outbox, type Shadow } from "./queue";
import type { Remote } from "./remote";
import { SYNC_KEY } from "./config";

export interface ProfileSide { level: string; targetLevel: string; startDate: string; days: number }
export interface ProfileChoice { local: ProfileSide; remote: ProfileSide }

export interface SyncDeps {
  remote: Remote;
  kv: KeyValue;
  now(): string;
  today(): string;
  /** The server holds another learner's profile (first sync of this device): which one stays. */
  ask(choice: ProfileChoice): Promise<"local" | "remote">;
  /** Local data changed from the server's side: the app should read it again. */
  applied(): void;
}

export function loadShadow(kv: KeyValue): Shadow | null {
  try {
    const s = JSON.parse(kv.getItem(SYNC_KEY) ?? "null");
    return s && typeof s.user === "string" && s.rows && s.dirty ? s : null;
  } catch { return null; }
}
const saveShadow = (kv: KeyValue, s: Shadow) => { try { kv.setItem(SYNC_KEY, JSON.stringify(s)); } catch (e) { console.warn("english-daily: sync state", e); } };

const side = (p: Profile, days: number): ProfileSide => ({ level: p.level, targetLevel: p.targetLevel, startDate: p.startDate, days });
const activeDays = (h: Record<string, { done?: Record<string, boolean> }>) =>
  Object.values(h).filter((r) => r && Object.values(r.done ?? {}).some(Boolean)).length;

/** Pull and merge, then push what is left in the queue. Throws on network or server errors. */
export async function syncOnce(d: SyncDeps): Promise<{ user: string; email?: string; pulled: number; pushed: number } | null> {
  const user = await d.remote.user();
  if (!user) return null;
  let shadow = loadShadow(d.kv);
  const first = !shadow || shadow.user !== user.id;
  if (!shadow || first) shadow = emptyShadow(user.id);

  // ---- pull ----
  const remote = await d.remote.pull(shadow.since);
  const before = readLocal(d.kv, d.today());
  let profile: "local" | "remote" | undefined;
  if (first) {
    const rp = remote.find((r) => r.table === "profiles");
    const rid = rp && typeof rp.data.id === "string" ? rp.data.id : null;
    if (rp && before.profile && rid && rid !== before.profile.id) {
      const remoteDays = remote.filter((r) => r.table === "days" && Object.values((r.data.done ?? {}) as Record<string, boolean>).some(Boolean)).length;
      profile = await d.ask({ local: side(before.profile, activeDays(before.history)), remote: side(rp.data as unknown as Profile, remoteDays) });
    }
  }
  // the learner may have kept working while the request was out: merge into what is stored now
  const local = readLocal(d.kv, d.today());
  const pulled = applyPull(toRows(local), remote, shadow, { profile });
  shadow = pulled.shadow;
  if (pulled.take.length) {
    const next = applyRows(local, pulled.take, d.today());
    writeLocal(d.kv, next, local);
    d.applied();
  }
  saveShadow(d.kv, shadow);

  // ---- push ----
  const rows = toRows(readLocal(d.kv, d.today()));
  const { push, dirty } = outbox(rows, shadow, d.now());
  shadow = { ...shadow, dirty };
  saveShadow(d.kv, shadow);
  if (push.length) {
    assertNoSecrets(push, d.kv);
    await d.remote.push(push, user.id);
    shadow = markPushed(shadow, push);
    saveShadow(d.kv, shadow);
  }
  return { user: user.id, email: user.email, pulled: pulled.take.length, pushed: push.length };
}

/** Rows waiting for the server (for the indicator). */
export function pendingCount(kv: KeyValue, today: string, now: string): number {
  const shadow = loadShadow(kv);
  if (!shadow) return 0;
  return outbox(toRows(readLocal(kv, today)), shadow, now).push.length;
}
