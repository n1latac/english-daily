// #friends: who studies alongside the learner. Off until they invite someone or accept an invite; the first
// screen says what friends will see. Everything shown about people comes from friends_overview() on the server.
import { useCallback, useEffect, useRef, useState } from "react";
import Icon from "../components/Icon";
import { daysBetween } from "../engine";
import { useApp } from "../state/context";
import { hasSession } from "../sync/config";
import { useSyncStatus } from "../sync/status";
import { api, type Fail, type Friend, type Group, type Member, type Overview, type Received } from "./api";
import { setPending } from "./config";
import { act, begin, refresh, renew, round, seen, useLive } from "./live";
import { isIos, isStandalone } from "../pwa/register";
import { pastedInvite } from "./copy";
import GroupRoute from "./GroupRoute";
import Meet from "./Meet";
import { Face, failText, goodName, KindIcon, NameField, ReactButton, ReactTray, reasonOf, Sure, tidy, v, WeekDots } from "./parts";
import { GroupSheet, InviteSheet, PersonSheet, type Person } from "./sheets";
import { frT, type FrT } from "./strings";
import "./friends.css";

interface Ctx { t: FrT; days(n: number): string; tray: string | null; setTray(id: string | null): void; onFail(f: Fail): void; onPerson(p: Person): void }

/** «Серия: 12 дней · На этой неделе: 4 дня», only what there is to be glad about. */
function facts(c: Pick<Ctx, "t" | "days">, f: Friend): string[] {
  const out: string[] = [];
  if (f.streak > 0) out.push(c.t("streak", { n: f.streak, days: c.days(f.streak) }));
  if (f.week > 0) out.push(c.t("week", { n: f.week, days: c.days(f.week) }));
  return out.length || f.today ? out : [c.t("quiet")];
}

function FriendRow({ c, f, i }: { c: Ctx; f: Friend; i: number }) {
  const key = `f-${f.id}`, open = c.tray === key;
  return (
    <li className="fr-row" style={v({ "--i": i })} data-testid="fr-friend">
      <Face name={f.name} today={f.today} />
      <div className="fr-who">
        <b>{f.name}</b>
        {f.today && <span className="fr-now">{c.t("today")}</span>}
        <span className="fr-meta">{facts(c, f).map((x) => <span key={x}>{x}</span>)}</span>
        <WeekDots n={f.week} />
      </div>
      <ReactButton t={c.t} name={f.name} value={f.reacted ?? null} open={open} tray={key} onOpen={(o) => c.setTray(o ? key : null)} />
      <MoreButton label={c.t("more", { name: f.name })} onClick={() => c.onPerson({ id: f.id, name: f.name, friend: true, group: null })} />
      {open && <ReactTray t={c.t} id={f.id} name={f.name} value={f.reacted ?? null} tray={key} onOpen={() => c.setTray(null)} onFail={c.onFail} />}
    </li>
  );
}

const MoreButton = ({ label, onClick }: { label: string; onClick(): void }) => (
  <button type="button" className="icon-btn fr-more" aria-label={label} data-testid="fr-more" onClick={onClick}>
    <svg viewBox="0 0 22 22" aria-hidden="true"><g fill="currentColor"><circle cx="5" cy="11" r="1.8" /><circle cx="11" cy="11" r="1.8" /><circle cx="17" cy="11" r="1.8" /></g></svg>
  </button>
);

function MemberRow({ c, g, m, i, friends }: { c: Ctx; g: Group; m: Member; i: number; friends: Set<string> }) {
  const key = `${g.id}-${m.id}`, open = c.tray === key;
  return (
    <li className="fr-row is-slim" style={v({ "--i": i })} data-testid="fr-member">
      <Face name={m.name} today={m.today} me={m.me} />
      <div className="fr-who">
        <b>{m.name}{m.me && <small className="fr-you">{c.t("you")}</small>}</b>
        <span className="fr-meta"><span>{c.t("g.done", { n: m.done })}</span>{m.today && <span className="fr-now">{c.t("today")}</span>}</span>
      </div>
      {!m.me && <ReactButton t={c.t} name={m.name} value={m.reacted} open={open} tray={key} onOpen={(o) => c.setTray(o ? key : null)} />}
      {!m.me && <MoreButton label={c.t("more", { name: m.name })} onClick={() => c.onPerson({ id: m.id, name: m.name, friend: friends.has(m.id), group: g.mine ? g.id : null })} />}
      {open && <ReactTray t={c.t} id={m.id} name={m.name} value={m.reacted} tray={key} onOpen={() => c.setTray(null)} onFail={c.onFail} />}
    </li>
  );
}

function GroupCard({ c, g, i, friends, onInvite, notify }: { c: Ctx; g: Group; i: number; friends: Set<string>; onInvite(g: Group): void; notify(s: string): void }) {
  const { t: ui, todayKey } = useApp();
  const { t } = c;
  const [ask, setAsk] = useState(false);
  const day = daysBetween(g.start, todayKey) + 1;
  const sum = g.members.reduce((s, m) => s + m.done, 0);
  const end = async () => {
    try { await act(() => (g.mine ? api.closeGroup(g.id) : api.leaveGroup(g.id))); notify(t(g.mine ? "g.closed" : "g.left")); } catch (e) { c.onFail(reasonOf(e)); setAsk(false); }
  };
  return (
    <section className="card fr-group" style={v({ "--i": i })} data-testid="fr-group" aria-label={g.name}>
      <div className="fr-group-h">
        <div>
          <h3>{g.name}</h3>
          <p className="sub">{day < 1 ? t("g.soon", { date: ui.dayMonth(g.start) }) : day > 30 ? t("g.over") : t("g.day", { n: day })}</p>
        </div>
        {g.mine && day <= 30 && <button type="button" className="pill" data-testid="fr-group-invite" onClick={() => onInvite(g)}><Icon name="plus" />{t("invite")}</button>}
      </div>
      <GroupRoute members={g.members} />
      <p className="fr-sum">{sum ? t(day > 30 ? "g.sumOver" : "g.sum", { n: sum, days: c.days(sum) }) : t("g.sumNone")}</p>
      <ul className="fr-list" aria-label={t("g.people", { name: g.name })}>
        {g.members.map((m, k) => <MemberRow key={m.id} c={c} g={g} m={m} i={k} friends={friends} />)}
      </ul>
      {ask ? <Sure t={t} text={t(g.mine ? "g.closeSure" : "g.leaveSure")} yes={t(g.mine ? "g.close" : "g.leave")} onNo={() => setAsk(false)} onYes={end} />
        : <button type="button" className="link fr-quiet" data-testid="fr-group-end" onClick={() => setAsk(true)}>{t(g.mine ? "g.close" : "g.leave")}</button>}
    </section>
  );
}

/** Reactions of the last week. New ones pop in one after another; once seen, the dot in the header goes. */
function Got({ c, items }: { c: Ctx; items: Received[] }) {
  const { t: ui, todayKey } = useApp();
  // what was new when the screen opened stays marked until the learner leaves
  const [fresh] = useState(() => new Set(items.filter((r) => !r.seen).map((r) => r.id + r.day)));
  useEffect(() => { const h = setTimeout(() => void seen(), 1500); return () => clearTimeout(h); }, [items.length]);
  return (
    <section className="card fr-got" data-testid="fr-got" aria-labelledby="fr-got-h">
      <h2 id="fr-got-h">{c.t("got.title")}</h2>
      <ul>
        {items.slice(0, 6).map((r, i) => (
          <li key={r.id + r.day} className={fresh.has(r.id + r.day) ? "new" : ""} style={v({ "--i": i })}>
            <KindIcon kind={r.kind} />
            <span><b>{r.name}</b> <span className="fr-said">{c.t(`k.${r.kind}`)}</span></span>
            <small>{r.day >= todayKey ? c.t("got.today") : ui.short(r.day)}{fresh.has(r.id + r.day) && <i className="tag">{c.t("got.new")}</i>}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Sees({ t }: { t: FrT }) {
  return (
    <div className="fr-sees">
      <h3>{t("in.see")}</h3>
      <p>{t("in.seeP")}</p>
      <p className="fr-lock"><svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="2" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></svg>{t("in.never")}</p>
    </div>
  );
}

/** Friends are off (or nobody is signed in): what this is, what others will see, and one step to begin. */
function Intro({ t, days, signedIn, onDone }: { t: FrT; days(n: number): string; signedIn: boolean; onDone(next: "invite" | "group"): void }) {
  const app = useApp(), { profile, stats, status, todayKey } = app;
  const latest = useRef(app);
  latest.current = app;
  const here = status(todayKey), today = here === "full" || here === "part";
  const [name, setName] = useState((profile.name ?? "").slice(0, 24));
  const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<Fail | null>(null);
  const start = async (next: "invite" | "group") => {
    if (busy) return;
    if (!goodName(name)) { setBad(true); document.getElementById("fr-name")?.focus(); return; }
    setBusy(true); setFail(null);
    try {
      await begin(tidy(name), () => latest.current);
      onDone(next);
    } catch (e) { setFail(reasonOf(e)); } finally { setBusy(false); }
  };
  const shown = tidy(name);
  return (
    <div className="fr-intro" data-testid="fr-intro">
      <section className="card fr-hero">
        <Meet met={false} me={shown} />
        <h2>{t("in.title")}</h2>
        <p className="fr-lead">{t("in.lead")}</p>
        <Sees t={t} />
        {signedIn ? (
          <form onSubmit={(e) => { e.preventDefault(); void start("invite"); }}>
            <NameField t={t} id="fr-name" label={t("name")} placeholder={t("namePh")} value={name} error={bad} onChange={(x) => { setName(x); setBad(false); }} />
            {fail && <p className="fr-err" role="alert">{failText(t, fail)}</p>}
            <div className="fr-two">
              <button type="submit" className="pill is-primary" data-testid="fr-start" aria-busy={busy || undefined} disabled={busy}>{t("in.invite")}</button>
              <button type="button" className="pill" data-testid="fr-start-group" disabled={busy} onClick={() => void start("group")}>{t("in.group")}</button>
            </div>
            <p className="note">{t("in.off")}</p>
          </form>
        ) : (
          <>
            <a className="pill is-primary fr-wide" href="#account" data-testid="fr-signin" onClick={() => setPending("#friends")}>{t("in.go")}</a>
            <p className="note">{t("in.signin")}</p>
          </>
        )}
      </section>
      <section className="card fr-look">
        <h2 className="card-label">{t("me.title")}</h2>
        <ul className="fr-list is-sample" aria-hidden="true">
          <li className="fr-row">
            <Face name={shown || "?"} today={today} />
            <div className="fr-who"><b>{shown || t("namePh")}</b>
              {today && <span className="fr-now">{t("today")}</span>}
              <span className="fr-meta">{facts({ t, days }, { id: "", name: "", streak: stats.streak, today, week: stats.weeks.at(-1)?.activeDays ?? 0 }).map((x) => <span key={x}>{x}</span>)}</span>
              <WeekDots n={stats.weeks.at(-1)?.activeDays ?? 0} />
            </div>
          </li>
        </ul>
      </section>
    </div>
  );
}

function MyCard({ c, me, notify }: { c: Ctx; me: Friend; notify(s: string): void }) {
  const { t } = c;
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState(me.name);
  const [bad, setBad] = useState(false);
  const save = async () => {
    if (!goodName(name)) { setBad(true); return; }
    try { await act(() => api.saveName(tidy(name))); setEdit(false); notify(t("me.saved")); } catch (e) { c.onFail(reasonOf(e)); }
  };
  return (
    <section className="card fr-me" data-testid="fr-me" aria-labelledby="fr-me-h">
      <h2 className="card-label" id="fr-me-h">{t("me.title")}</h2>
      <div className="fr-row">
        <Face name={me.name} today={me.today} me />
        <div className="fr-who"><b>{me.name}</b>
          {me.today && <span className="fr-now">{t("today")}</span>}
          <span className="fr-meta">{facts(c, me).map((x) => <span key={x}>{x}</span>)}</span>
          <WeekDots n={me.week} />
        </div>
        {!edit && <button type="button" className="icon-btn" aria-label={t("me.name")} title={t("me.name")} data-testid="fr-rename" onClick={() => { setName(me.name); setEdit(true); }}><Icon name="edit" /></button>}
      </div>
      {edit && (
        <form className="fr-edit" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <NameField t={t} id="fr-name" label={t("name")} value={name} error={bad} onChange={(x) => { setName(x); setBad(false); }} />
          <div className="row">
            <button type="submit" className="pill is-primary">{t("save")}</button>
            <button type="button" className="pill ghost" onClick={() => setEdit(false)}>{t("cancel")}</button>
          </div>
        </form>
      )}
    </section>
  );
}

function Rest({ c, data, notify }: { c: Ctx; data: Overview; notify(s: string): void }) {
  const { t } = c;
  const [ask, setAsk] = useState(false);
  const off = async () => {
    try { await act(async () => { await api.off(); renew(); }); notify(t("set.offDone")); } catch (e) { c.onFail(reasonOf(e)); setAsk(false); }
  };
  return (
    <details className="card fr-rest" data-testid="fr-rest">
      <summary>{t("set.title")}<Icon name="down" /></summary>
      <div>
        <Sees t={t} />
        {data.blocked.length > 0 && (
          <>
            <h3>{t("blocked")}</h3>
            <ul className="fr-blocked">
              {data.blocked.map((b) => (
                <li key={b.id}><span>{b.name}</span>
                  <button type="button" className="pill sm" onClick={() => void act(() => api.unblock(b.id)).then(() => notify(t("set.unblocked")), (e) => c.onFail(reasonOf(e)))}>{t("set.unblock")}</button></li>
              ))}
            </ul>
          </>
        )}
        {ask ? <Sure t={t} text={t("set.offSure")} yes={t("set.off")} onNo={() => setAsk(false)} onYes={off} />
          : <button type="button" className="pill" data-testid="fr-off" onClick={() => setAsk(true)}>{t("set.off")}</button>}
      </div>
    </details>
  );
}

/** The app on an iPhone's Home Screen: links from chats open in Safari, which knows nothing of it. */
function Paste({ t }: { t: FrT }) {
  const [text, setText] = useState("");
  const [bad, setBad] = useState(false);
  const go = () => { const to = pastedInvite(text); if (to) location.hash = to; else setBad(true); };
  return (
    <form className="card fr-paste" data-testid="fr-paste" onSubmit={(e) => { e.preventDefault(); go(); }}>
      <h2>{t("paste.title")}</h2>
      <label className="fr-field"><span>{t("paste.lead")}</span>
        <input value={text} data-testid="fr-paste-in" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} aria-invalid={bad || undefined} placeholder="https://…" onChange={(e) => { setText(e.target.value); setBad(false); }} />
      </label>
      {bad && <p className="fr-err" role="alert">{t("paste.bad")}</p>}
      <button type="submit" className="pill">{t("paste.open")}</button>
    </form>
  );
}

export default function FriendsPage() {
  const app = useApp();
  const { t: ui, profile, notify, todayKey } = app;
  const t = frT(profile.uiLang);
  const live = useLive();
  const sync = useSyncStatus().state;
  const signedIn = hasSession();
  const [tray, setTray] = useState<string | null>(null);
  const [fail, setFail] = useState<Fail | null>(null);
  const [person, setPerson] = useState<Person | null>(null);
  const [invite, setInvite] = useState<{ open: boolean; group: { id: string; name: string } | null }>({ open: false, group: null });
  const [making, setMaking] = useState(false);
  const latest = useRef(app);
  latest.current = app;

  // figures go up only once the days of other devices have come down (synced); the list is read at once anyway
  const load = useCallback(() => (hasSession() ? sync === "synced" ? round(latest.current, true) : refresh() : Promise.resolve()), [sync]);
  const settled = sync === "synced" || sync === "off";
  useEffect(() => { if (signedIn) void load(); }, [signedIn, settled]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (fail) { const h = setTimeout(() => setFail(null), 6000); return () => clearTimeout(h); } }, [fail]);

  const c: Ctx = { t, days: ui.days, tray, setTray, onFail: setFail, onPerson: setPerson };
  const data = live.data;
  const on = !!data?.me;
  const time = live.at ? new Intl.DateTimeFormat(ui.locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(live.at) : "";
  const date = useCallback((iso: string) => new Intl.DateTimeFormat(ui.locale, { day: "numeric", month: "long" }).format(new Date(iso)), [ui.locale]);
  const say = (f: Fail) => (f === "net" && data ? t("offline", { time }) : failText(t, f));
  const notice = fail ?? live.fail;
  const friends = new Set(data?.friends.map((f) => f.id));

  return (
    <div className="fr" data-testid="friends">
      <div className="screen-head">
        <h1 className="h1">{t("title")}</h1>
        {signedIn && on && <button type="button" className="pill is-primary" data-testid="fr-invite-open" onClick={() => setInvite({ open: true, group: null })}><Icon name="plus" />{t("in.invite")}</button>}
      </div>
      {signedIn && notice && (
        <div className="fr-note" role="status" data-testid="fr-note" data-fail={notice}>
          <p>{say(notice)}</p>
          {notice === "auth" ? <a className="pill sm" href="#account" onClick={() => setPending("#friends")}>{t("in.go")}</a>
            : !fail && notice !== "missing" && <button type="button" className="pill sm" disabled={live.busy} onClick={() => void load()}>{t("retry")}</button>}
        </div>
      )}
      {!signedIn || (data && !on) ? <Intro t={t} days={ui.days} signedIn={signedIn} onDone={(next) => (next === "invite" ? setInvite({ open: true, group: null }) : setMaking(true))} />
        : !data ? (!live.fail && <div className="loading" aria-busy="true"><i /></div>)
          : (
            <div className="fr-cols">
              <div>
                {data.reactions.length > 0 && <Got c={c} items={data.reactions} />}
                <section className="card" aria-labelledby="fr-list-h">
                  <h2 id="fr-list-h">{t("list")}</h2>
                  {data.friends.length === 0
                    ? <div className="fr-empty"><Meet met={false} me={data.me!.name} /><p>{t("empty")}</p></div>
                    : <ul className="fr-list">{data.friends.map((f, i) => <FriendRow key={f.id} c={c} f={f} i={i} />)}</ul>}
                </section>
                <MyCard c={c} me={data.me!} notify={notify} />
              </div>
              <div>
                <div className="fr-h">
                  <h2>{t("groups")}</h2>
                  {data.groups.length > 0 && data.groups.length < 5 && <button type="button" className="pill" data-testid="fr-group-new" onClick={() => setMaking(true)}><Icon name="plus" />{t("g.new")}</button>}
                </div>
                {data.groups.length === 0 && (
                  <section className="card fr-empty">
                    <GroupRoute members={[{ id: "me", name: data.me!.name, done: 0, today: false, me: true, reacted: null }]} />
                    <p>{t("g.empty")}</p>
                    <button type="button" className="pill" data-testid="fr-group-new" onClick={() => setMaking(true)}>{t("g.create")}</button>
                  </section>
                )}
                {data.groups.map((g, i) => <GroupCard key={g.id} c={c} g={g} i={i} friends={friends} notify={notify} onInvite={(x) => setInvite({ open: true, group: { id: x.id, name: x.name } })} />)}
              </div>
              <Rest c={c} data={data} notify={notify} />
            </div>
          )}
      {isIos() && isStandalone() && <Paste t={t} />}
      {signedIn && on && (
        <>
          <InviteSheet t={t} open={invite.open} group={invite.group} date={date} notify={notify} onClose={() => setInvite((x) => ({ ...x, open: false }))} />
          <GroupSheet t={t} open={making} today={todayKey} onClose={() => setMaking(false)} onMade={(id, name) => { setMaking(false); setInvite({ open: true, group: { id, name } }); }} />
          <PersonSheet t={t} person={person} notify={notify} onClose={() => setPerson(null)} />
        </>
      )}
    </div>
  );
}
