// A Supabase in memory for the friends tests (P2-6): accounts, the 0001 tables, and the friends_* functions of
// supabase/migrations/0004_friends.sql with the same answers. One instance serves several browsers, each signed
// in as someone. The access rules themselves are tested on a real Postgres: supabase/tests/run.sh.
import type { BrowserContext, Request } from "@playwright/test";
import { at, TODAY } from "./fixtures";

export const SUPABASE = "https://crrtlvzrtfxsnejbbftv.supabase.co";
export const CODE = "482913";
type Json = Record<string, unknown>;
interface Person { name: string; streak: number; today: boolean; week: number; days: string[] }
interface Invite { owner: string; group: string | null; state: "ok" | "expired" | "gone" | "full" | "mine_full" }
interface Group { id: string; name: string; start: string; owner: string; members: string[] }

const b64 = (x: object) => Buffer.from(JSON.stringify(x)).toString("base64url");
const now = () => Math.floor(at(TODAY).getTime() / 1000);
export const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export class FriendsServer {
  people = new Map<string, Person>();
  links = new Set<string>();
  blocks: { by: string; who: string; name: string }[] = [];
  groups: Group[] = [];
  invites = new Map<string, Invite>();
  reactions: { from: string; to: string; kind: string; seen: boolean; day: string }[] = [];
  profiles = new Map<string, Json>();
  days = new Map<string, Json[]>();
  otp: { email: string; redirect: string; used: boolean }[] = [];
  /** What Google answers next time: signed in, or the person pressed «Cancel». */
  google: "ok" | "denied" = "ok";
  /** Function calls, for «nothing was sent» checks. */
  calls: { fn: string; user: string | null; body: Json }[] = [];
  /** The SQL has not been run: every function is unknown. */
  missing = false;
  down = false;
  private n = 0;

  add(user: string, p: Partial<Person> & { name: string }) { this.people.set(user, { streak: 0, today: false, week: 0, days: [], ...p }); return user; }
  befriend(a: string, b: string) { this.links.add([a, b].sort().join()); }
  invite(owner: string, group: string | null = null, state: Invite["state"] = "ok") {
    const token = `tok${String(++this.n).padStart(19, "0")}`;
    this.invites.set(token, { owner, group, state });
    return token;
  }
  user(id: string) { return { id, email: `${id.slice(-2)}@example.com`, aud: "authenticated", role: "authenticated", app_metadata: { provider: "email" }, user_metadata: {}, created_at: "2026-12-01T00:00:00Z" }; }
  session(id: string) {
    const jwt = [b64({ alg: "HS256", typ: "JWT" }), b64({ sub: id, role: "authenticated", aud: "authenticated", exp: now() + 36_000, iat: now() }), "sig"].join(".");
    return { access_token: jwt, refresh_token: `r-${id}`, token_type: "bearer", expires_in: 36_000, expires_at: now() + 36_000, user: this.user(id) };
  }

  /** The address in the last email: Supabase's own /verify, which redirects back to the app. */
  emailLink() { const m = this.otp.at(-1)!; return `${SUPABASE}/auth/v1/verify?token=hash${this.otp.length}&type=magiclink&redirect_to=${encodeURIComponent(m.redirect)}`; }

  /**
   * Back to the app the way Supabase Auth does it: the query of redirect_to stays (?invite=…), the answer goes
   * into the #hash; provider errors are repeated in the query. An address outside the allowed ones
   * (…/english-daily/**) becomes the plain Site URL.
   */
  private back(req: Request, redirect: string | null, answer: Record<string, string>, alsoQuery = false) {
    const to = new URL(redirect && /\/english-daily\//.test(redirect) ? redirect : new URL("/english-daily/", req.headers().referer ?? "http://localhost").href);
    if (alsoQuery) Object.entries(answer).forEach(([k, v]) => to.searchParams.set(k, v));
    to.hash = new URLSearchParams(answer).toString();
    return { status: 303, headers: { location: to.href }, body: "" };
  }
  private tokens(id: string, more: Record<string, string>) {
    const s = this.session(id);
    return { access_token: s.access_token, expires_at: String(s.expires_at), expires_in: String(s.expires_in), refresh_token: s.refresh_token, token_type: "bearer", ...more };
  }

  /** Answers the whole project for this browser. `login`: whose account the emailed code opens. */
  async serve(context: BrowserContext, login: string) {
    const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
    await context.route(`${SUPABASE}/**`, async (route, req: Request) => {
      if (this.down) return route.abort("internetdisconnected");
      const url = new URL(req.url()), path = url.pathname;
      const token = req.headers().authorization?.split(".")[1];
      let me: string | null = null;
      try { me = JSON.parse(Buffer.from(token ?? "", "base64url").toString()).sub ?? null; } catch { /* the publishable key */ }
      if (path === "/auth/v1/otp") { this.otp.push({ email: String(req.postDataJSON().email), redirect: url.searchParams.get("redirect_to") ?? "", used: false }); return route.fulfill(json({})); }
      if (path === "/auth/v1/verify" && req.method() === "GET") {
        const mail = this.otp[Number(url.searchParams.get("token")!.slice(4)) - 1], old = mail.used;
        mail.used = true;
        return route.fulfill(this.back(req, url.searchParams.get("redirect_to"), old ? { error: "access_denied", error_code: "otp_expired", error_description: "Email link is invalid or has expired" } : this.tokens(login, { type: "magiclink" })));
      }
      if (path === "/auth/v1/authorize") {
        return route.fulfill(this.back(req, url.searchParams.get("redirect_to"), this.google === "ok" ? this.tokens(login, { provider_token: "ya29.fake" }) : { error: "access_denied", error_description: "The user denied access" }, this.google === "denied"));
      }
      if (path === "/auth/v1/verify") {
        // the code and the link are one and the same: either works once
        const mail = this.otp.at(-1), fits = req.postDataJSON().token === CODE && mail && !mail.used;
        if (fits) mail.used = true;
        return route.fulfill(fits ? json(this.session(login)) : json({ code: "otp_expired", msg: "Token has expired or is invalid" }, 403));
      }
      if (path === "/auth/v1/user") return route.fulfill(json(this.user(me ?? login)));
      if (path === "/auth/v1/logout") return route.fulfill({ status: 204 });
      const fn = /^\/rest\/v1\/rpc\/friends_(\w+)$/.exec(path)?.[1];
      if (fn) {
        const body = (req.postDataJSON() ?? {}) as Json;
        this.calls.push({ fn, user: me, body });
        if (this.missing) return route.fulfill(json({ code: "PGRST202", message: `Could not find the function public.friends_${fn}` }, 404));
        if (!me && fn !== "invite_preview") return route.fulfill(json({ code: "42501", message: "permission denied for function" }, 401));
        try { return route.fulfill(json(this.rpc(fn, me ?? "", body) ?? null)); } catch (e) { return route.fulfill(json({ code: "P0001", message: (e as Error).message }, 400)); }
      }
      const table = /^\/rest\/v1\/(\w+)$/.exec(path)?.[1];
      if (table && req.method() === "GET") {
        const p = me && this.profiles.get(me);
        if (table === "profiles") return route.fulfill(json(p ? [{ user_id: me, data: p, updated_at: "2026-12-10T10:00:00Z", server_at: "2026-12-10T10:00:00Z" }] : []));
        return route.fulfill(json(table === "days" && me ? this.days.get(me) ?? [] : []));
      }
      if (table) return route.fulfill({ status: 201, body: "" });
      return route.fulfill(json({ message: `unexpected ${path}` }, 500));
    });
  }

  private blocked(a: string, b: string) { return this.blocks.some((x) => (x.by === a && x.who === b) || (x.by === b && x.who === a)); }
  private linked(a: string, b: string) { return this.links.has([a, b].sort().join()); }
  private view(id: string) { const p = this.people.get(id)!; return { id, name: p.name, streak: p.streak, today: p.today, week: p.week }; }
  private reacted(from: string, to: string) { return this.reactions.find((r) => r.from === from && r.to === to && r.day === TODAY)?.kind ?? null; }
  private done(id: string, g: Group) { const p = this.people.get(id)!; return p.days.filter((d) => d >= g.start).length; }
  private state(i: Invite | undefined, me: string) {
    if (!i || i.state === "gone") return "gone";
    if (i.state === "expired") return "expired";
    if (me && i.owner === me) return "own";
    if (me && this.blocks.some((b) => b.by === i.owner && b.who === me)) return "gone";
    if (me && this.blocks.some((b) => b.by === me && b.who === i.owner)) return "blocked";
    if (me && (i.group ? this.groups.find((g) => g.id === i.group)?.members.includes(me) : this.linked(me, i.owner))) return "already";
    return i.state;
  }

  private rpc(fn: string, me: string, b: Json): unknown {
    const other = b.p_user as string, group = this.groups.find((g) => g.id === b.p_group);
    const related = () => this.people.has(other) && !this.blocked(me, other) && (this.linked(me, other) || this.groups.some((g) => g.members.includes(me) && g.members.includes(other)));
    const drop = (g: string | null) => this.invites.forEach((i) => { if (i.owner === me && i.group === g) i.state = "gone"; });
    const inv = this.invites.get(b.p_token as string);
    switch (fn) {
      case "overview": {
        if (!this.people.has(me)) return { me: null };
        return {
          me: this.view(me),
          friends: [...this.links].filter((l) => l.split(",").includes(me)).map((l) => l.split(",").find((x) => x !== me)!).map((id) => ({ ...this.view(id), reacted: this.reacted(me, id) })),
          groups: this.groups.filter((g) => g.members.includes(me)).map((g) => ({ id: g.id, name: g.name, start: g.start, mine: g.owner === me,
            members: g.members.filter((m) => !this.blocked(me, m)).map((m) => ({ id: m, name: this.people.get(m)!.name, done: this.done(m, g), today: this.people.get(m)!.today, me: m === me, reacted: this.reacted(me, m) })) })),
          reactions: this.reactions.filter((r) => r.to === me).map((r) => ({ id: r.from, name: this.people.get(r.from)!.name, kind: r.kind, day: r.day, seen: r.seen })),
          invites: [...this.invites.values()].filter((i) => i.owner === me && i.state === "ok").map((i) => ({ group: i.group, expires: "2026-12-23T12:00:00Z" })),
          blocked: this.blocks.filter((x) => x.by === me).map((x) => ({ id: x.who, name: x.name })),
        };
      }
      case "save_name": { const p = this.people.get(me); if (p) p.name = b.p_name as string; else this.add(me, { name: b.p_name as string }); return; }
      case "publish": {
        const p = this.people.get(me); if (!p) return false;
        const days = b.p_days as string[];
        Object.assign(p, { streak: b.p_streak, days, today: days.includes(TODAY), week: days.filter((d) => d >= "2026-12-14").length });
        return true;
      }
      case "off": this.forget(me); return;
      case "invite_create": if (!this.people.has(me)) throw new Error("friends_off"); drop((b.p_group as string) ?? null); return { token: this.invite(me, (b.p_group as string) ?? null), expires: "2026-12-23T12:00:00Z" };
      case "invite_revoke": drop((b.p_group as string) ?? null); return;
      case "invite_preview": {
        const status = this.state(inv, me);
        return status === "gone" || status === "expired" ? { status } : { status, name: this.people.get(inv!.owner)!.name, group: this.groups.find((g) => g.id === inv!.group)?.name ?? null };
      }
      case "invite_accept": {
        const status = this.state(inv, me);
        if (status !== "ok") return { status };
        this.rpc("save_name", me, b);
        if (inv!.group) this.groups.find((g) => g.id === inv!.group)!.members.push(me); else this.befriend(me, inv!.owner);
        return { status, group: inv!.group };
      }
      case "remove": this.links.delete([me, other].sort().join()); drop(null); return;
      case "block": if (!related()) throw new Error("friends_unknown"); this.blocks.push({ by: me, who: other, name: this.people.get(other)!.name }); this.links.delete([me, other].sort().join()); return;
      case "unblock": this.blocks = this.blocks.filter((x) => x.by !== me || x.who !== other); return;
      case "react":
        if (!related()) throw new Error("friends_unknown");
        this.reactions = this.reactions.filter((r) => r.from !== me || r.to !== other || r.day !== TODAY);
        if (b.p_kind) this.reactions.push({ from: me, to: other, kind: b.p_kind as string, seen: false, day: TODAY });
        return;
      case "reactions_seen": this.reactions.forEach((r) => { if (r.to === me) r.seen = true; }); return;
      case "group_create": { const id = uid(900 + ++this.n); this.groups.push({ id, name: b.p_name as string, start: b.p_start as string, owner: me, members: [me] }); return id; }
      case "group_leave": group!.members = group!.members.filter((m) => m !== me); return;
      case "group_remove": if (group?.owner !== me) throw new Error("friends_unknown"); group.members = group.members.filter((m) => m !== other); drop(group.id); return;
      case "group_close": if (group?.owner !== me) throw new Error("friends_unknown"); this.groups = this.groups.filter((g) => g !== group); return;
    }
    throw new Error(`no such function: ${fn}`);
  }
  private forget(id: string) {
    this.people.delete(id);
    this.links.forEach((l) => { if (l.includes(id)) this.links.delete(l); });
    this.groups = this.groups.filter((g) => g.owner !== id);
    this.groups.forEach((g) => { g.members = g.members.filter((m) => m !== id); });
    this.reactions = this.reactions.filter((r) => r.from !== id && r.to !== id);
  }
}
