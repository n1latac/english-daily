// The offline queue and the pull, as pure functions over rows.
//
// The device remembers a fingerprint of every row as the server last had it (the «shadow»,
// kept in localStorage under SYNC_KEY). The queue is simply every local row whose fingerprint
// differs from the shadow: it survives reloads and offline days by construction, and a change
// made offline is sent with the next successful push. A row leaves the queue when the server
// has accepted it.
//
// A pull compares three versions of each incoming row — local, shadow, server:
//   local unchanged since the last sync → take the server's;
//   both changed                         → merge (merge.ts), the result goes back to the queue.
import { mergeRow } from "./merge";
import { rowKey, type Row } from "./rows";

export interface Shadow {
  user: string;
  /** server_at of the newest row seen: the next pull asks for rows after it (minus a margin) */
  since: string;
  /** rowKey → fingerprint of the row as the server has it */
  rows: Record<string, string>;
  /** rowKey → when this device first changed it after the last sync (rows without a time of their own) */
  dirty: Record<string, string>;
}

export const emptyShadow = (user: string): Shadow => ({ user, since: "", rows: {}, dirty: {} });

/** JSON with sorted keys: the server (jsonb) does not keep key order. */
export function stable(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map((v) => (v === undefined ? "null" : stable(v))).join(",")}]`;
  if (x && typeof x === "object") {
    return `{${Object.keys(x).sort().filter((k) => (x as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stable((x as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return JSON.stringify(x) ?? "null";
}

/** 53-bit string hash (cyrb53). */
function cyrb53(s: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export const fingerprint = (r: Row) => (r.deleted ? "deleted" : cyrb53(stable(r.data)));

/**
 * What has to go to the server: rows that differ from the shadow, plus a tombstone for every card
 * the server has and this device no longer does. Rows without a time of their own get the time
 * the change was first noticed. Returns the rows and the updated `dirty` map.
 */
export function outbox(rows: Row[], shadow: Shadow, now: string): { push: Row[]; dirty: Shadow["dirty"] } {
  const dirty: Shadow["dirty"] = {};
  const push: Row[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const k = rowKey(r);
    seen.add(k);
    if (shadow.rows[k] === fingerprint(r)) continue;
    dirty[k] = shadow.dirty[k] ?? now;
    push.push(r.updatedAt ? r : { ...r, updatedAt: dirty[k] });
  }
  for (const k of Object.keys(shadow.rows)) {
    if (!k.startsWith("cards/") || seen.has(k) || shadow.rows[k] === "deleted") continue;
    dirty[k] = shadow.dirty[k] ?? now;
    push.push({ table: "cards", id: k.slice(6), data: {}, deleted: true, updatedAt: dirty[k] });
  }
  return { push, dirty };
}

/** After the server accepted `pushed`: they are what the server has now. */
export function markPushed(shadow: Shadow, pushed: Row[]): Shadow {
  const rows = { ...shadow.rows };
  const dirty = { ...shadow.dirty };
  for (const r of pushed) {
    const k = rowKey(r);
    rows[k] = fingerprint(r);
    delete dirty[k];
  }
  return { ...shadow, rows, dirty };
}

export interface PullOptions {
  /** The profile on the server is another learner's (another id): which one stays. Default: merge as usual. */
  profile?: "local" | "remote";
}

/**
 * Incoming server rows against the local ones. Returns the rows to write locally (server copies or
 * merges) and the new shadow. Merged rows differ from the server's, so the next outbox sends them.
 */
export function applyPull(local: Row[], remote: Row[], shadow: Shadow, opts: PullOptions = {}): { take: Row[]; shadow: Shadow } {
  const mine = new Map(local.map((r) => [rowKey(r), r]));
  const rows = { ...shadow.rows };
  let since = shadow.since;
  const take: Row[] = [];
  for (const r of remote) {
    const k = rowKey(r);
    if (r.serverAt && r.serverAt > since) since = r.serverAt;
    const rh = fingerprint(r);
    rows[k] = rh;
    const l = mine.get(k);
    // missing here: new on the server, or deleted on this device (then it stays deleted unless the server's copy changed since)
    if (!l) { if (!r.deleted && rh !== shadow.rows[k]) take.push(r); continue; }
    const lh = fingerprint(l);
    if (lh === rh) continue;
    if (r.table === "profiles" && opts.profile) { if (opts.profile === "remote") take.push(r); continue; }
    if (lh === shadow.rows[k]) { take.push(r); continue; }
    const merged = mergeRow(l, r, shadow.dirty[k] ?? l.updatedAt);
    if (fingerprint(merged) !== lh) take.push(merged);
  }
  return { take, shadow: { ...shadow, rows, since } };
}
