// The friends_* functions of supabase/migrations/0004_friends.sql, with types and plain reasons for failures.
import { supabase } from "../sync/client";
import type { DateKey } from "../types";
import type { Figures } from "./figures";

export const KINDS = ["star", "flame", "heart", "sun"] as const;
export type Kind = (typeof KINDS)[number];

export interface Friend { id: string; name: string; streak: number; today: boolean; week: number; reacted?: Kind | null }
export interface Member { id: string; name: string; done: number; today: boolean; me: boolean; reacted: Kind | null }
export interface Group { id: string; name: string; start: DateKey; mine: boolean; members: Member[] }
export interface Received { id: string; name: string; kind: Kind; day: DateKey; seen: boolean }
export interface Overview {
  me: Friend | null;
  friends: Friend[]; groups: Group[]; reactions: Received[];
  invites: { group: string | null; expires: string }[];
  blocked: { id: string; name: string }[];
}
export type InviteStatus = "ok" | "own" | "already" | "full" | "mine_full" | "blocked" | "expired" | "gone";
export interface Preview { status: InviteStatus; name?: string; group?: string | null }

/** net: no connection; missing: the SQL has not been run; auth: the session ended; the rest are the server's own words. */
export type Fail = "net" | "missing" | "auth" | "off" | "name" | "limit" | "rate" | "unknown" | "other";
export class FriendsError extends Error {
  constructor(readonly fail: Fail, detail = "") { super(`friends: ${fail} ${detail}`.trim()); }
}

export function failOf(e: { message?: string; code?: string } | null, status = 0): Fail {
  const msg = e?.message ?? "", code = e?.code ?? "";
  const own = /^friends_(off|name|limit|rate|unknown)$/.exec(msg);
  if (own) return own[1] as Fail;
  if (code === "PGRST202" || code === "PGRST205" || code === "42883" || code === "42P01") return "missing";
  // «permission denied for function»: called without a valid session
  if (status === 401 || code === "28000" || code === "42501" || /^PGRST30/.test(code)) return "auth";
  if (/fetch|network|load failed/i.test(msg) || (typeof navigator !== "undefined" && navigator.onLine === false)) return "net";
  return "other";
}

async function call<R>(fn: string, args?: Record<string, unknown>): Promise<R> {
  let res;
  try { res = await supabase().rpc(`friends_${fn}`, args); } catch (e) { throw new FriendsError("net", String(e)); }
  if (res.error) throw new FriendsError(failOf(res.error, res.status), res.error.message);
  return res.data as R;
}

export const api = {
  overview: () => call<Overview>("overview"),
  saveName: (name: string) => call<void>("save_name", { p_name: name }),
  publish: (f: Figures) => call<boolean>("publish", { p_streak: f.streak, p_until: f.until, p_offset: f.offset, p_days: f.days }),
  off: () => call<void>("off"),
  invite: (group: string | null) => call<{ token: string; expires: string }>("invite_create", { p_group: group }),
  revoke: (group: string | null) => call<void>("invite_revoke", { p_group: group }),
  preview: (token: string) => call<Preview>("invite_preview", { p_token: token }),
  accept: (token: string, name: string) => call<{ status: InviteStatus; group?: string | null }>("invite_accept", { p_token: token, p_name: name }),
  remove: (id: string) => call<void>("remove", { p_user: id }),
  block: (id: string) => call<void>("block", { p_user: id }),
  unblock: (id: string) => call<void>("unblock", { p_user: id }),
  react: (id: string, kind: Kind | null) => call<void>("react", { p_user: id, p_kind: kind }),
  seen: () => call<void>("reactions_seen"),
  createGroup: (name: string, start: DateKey) => call<string>("group_create", { p_name: name, p_start: start }),
  leaveGroup: (id: string) => call<void>("group_leave", { p_group: id }),
  removeMember: (group: string, id: string) => call<void>("group_remove", { p_group: group, p_user: id }),
  closeGroup: (id: string) => call<void>("group_close", { p_group: id }),
};
