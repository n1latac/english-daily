// #/i/<token>: someone invites the learner. A page of its own, shown with or without a profile and an account:
// who invites, what they will see, and one button. Signed out, the button leads through the sign-in (and the
// setup, for a new learner) and back here (config.ts → pending).
import { useEffect, useRef, useState, type ComponentType } from "react";
import type { UiLang } from "../types";
import { makeT } from "../i18n";
import { announce } from "../components/announce";
import { vibrate } from "../components/motion";
import { LangLinks, Logo } from "../landing/Landing";
import { langHref } from "../landing/lang";
import { hasSession } from "../sync/config";
import { api, type Fail, type InviteStatus, type Preview } from "./api";
import { getPending, setPending } from "./config";
import { getLive, refresh, renew } from "./live";
import { isIos, isStandalone } from "../pwa/register";
import { copyText } from "./copy";
import Meet from "./Meet";
import { failText, goodName, NameField, reasonOf, tidy } from "./parts";
import { frT, type FrKey } from "./strings";
import "./friends.css";

/** What to say when there is nothing to accept. */
const SAY: Record<Exclude<InviteStatus, "ok">, [FrKey, FrKey]> = {
  own: ["p.own", "p.ownP"], already: ["p.already", "p.alreadyP"], full: ["p.full", "p.fullP"], mine_full: ["p.mineFull", "p.mineFullP"],
  blocked: ["p.blocked", "p.blockedP"], expired: ["p.expired", "p.expiredP"], gone: ["p.gone", "p.goneP"],
};

export default function InvitePage({ token, lang, hasProfile, myName, Theme }: {
  token: string; lang: UiLang; hasProfile: boolean; myName: string; Theme: ComponentType<{ label: string }>;
}) {
  const t = frT(lang), ui = makeT(lang);
  const signedIn = hasSession();
  const [inv, setInv] = useState<Preview | null>(null);
  const [fail, setFail] = useState<Fail | null>(null);
  const [name, setName] = useState((getLive().data?.me?.name ?? myName).slice(0, 24));
  const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [met, setMet] = useState(false);
  const h1 = useRef<HTMLHeadingElement>(null);
  const typed = useRef(false);

  const load = () => {
    setFail(null); setInv(null);
    api.preview(token).then(setInv, (e) => setFail(reasonOf(e)));
  };
  useEffect(() => {
    // back at this very invite: nothing waits any more
    if (hasSession() && getPending() === `#/i/${token}`) setPending(null);
    load();
    // already has friends elsewhere: the same name comes filled in
    if (hasSession() && !getLive().data) void refresh().then(() => { const n = getLive().data?.me?.name; if (n && !typed.current) setName(n); });
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    document.documentElement.lang = lang;
    const prev = document.title;
    document.title = `${t("p.title")} · English Daily`;
    return () => { document.title = prev; };
  }, [lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const ready = !!inv || !!fail;
  useEffect(() => { if (ready) h1.current?.focus({ preventScroll: true }); }, [ready, met]);

  const accept = async () => {
    if (busy) return;
    if (!goodName(name)) { setBad(true); document.getElementById("fr-name")?.focus(); return; }
    setBusy(true); setFail(null);
    try {
      const r = await api.accept(token, tidy(name));
      if (r.status === "ok") { renew(); void refresh(); setMet(true); vibrate(12); announce(t(inv?.group ? "p.doneGroup" : "p.done", { group: inv?.group ?? "" })); }
      else setInv((x) => ({ ...x, status: r.status }));
    } catch (e) { setFail(reasonOf(e)); } finally { setBusy(false); }
  };

  const vars = { name: inv?.name ?? "", group: inv?.group ?? "" };
  const ok = inv?.status === "ok";
  const say = inv && inv.status !== "ok" ? SAY[inv.status] : null;
  const title = met ? t(vars.group ? "p.doneGroup" : "p.done", vars)
    : ok ? t(vars.group ? "p.group" : "p.friend", vars)
      : say ? t(inv?.status === "already" && vars.group ? "p.alreadyGroup" : say[0], vars)
        : fail ? t("p.failed") : t("p.loading");
  const home = hasProfile ? "#today" : langHref(lang);
  const goOn = hasProfile ? <a className="pill is-primary fr-wide" href={signedIn ? "#friends" : "#today"} data-testid="inv-go">{t(signedIn ? "p.toFriends" : "p.toApp")}</a>
    : <a className="pill is-primary fr-wide" href="#start" data-testid="inv-go">{t("p.toStart")}</a>;
  return (
    <div className="fr-page" data-testid="invite-page" data-status={met ? "done" : inv?.status ?? (fail ? "fail" : "loading")} lang={lang}>
      <header className="ln-top">
        <Logo href={home} />
        {!hasProfile && <LangLinks lang={lang} t={ui} hash={`#/i/${token}`} />}
        <Theme label={ui.t("theme")} />
      </header>
      <main className="card fr-inv-card">
        <Meet her={ok || met || say ? inv?.name : undefined} me={signedIn || met ? tidy(name) || undefined : undefined} met={met || inv?.status === "already"} />
        <h1 ref={h1} tabIndex={-1} key={title}>{title}</h1>
        {met ? (
          <>
            <p className="fr-lead">{t("p.doneP", vars)}</p>
            {goOn}
          </>
        ) : ok ? (
          <>
            <p className="fr-lead">{t(vars.group ? "p.groupP" : "p.friendP")}</p>
            {signedIn ? (
              <form onSubmit={(e) => { e.preventDefault(); void accept(); }}>
                <NameField t={t} id="fr-name" label={t("name")} placeholder={t("namePh")} value={name} error={bad} onChange={(x) => { typed.current = true; setName(x); setBad(false); }} />
                <Sees2 title={t("in.see")} text={t("in.seeP")} never={t("in.never")} />
                {fail && <p className="fr-err" role="alert">{failText(t, fail)}</p>}
                <button type="submit" className="pill is-primary fr-wide" data-testid="inv-accept" aria-busy={busy || undefined} disabled={busy}>{t(busy ? "p.busy" : "p.accept")}</button>
              </form>
            ) : (
              <>
                <Sees2 title={t("in.see")} text={t("in.seeP")} never={t("in.never")} />
                <a className="pill is-primary fr-wide" href="#account" data-testid="inv-signin" onClick={() => setPending(`#/i/${token}`)}>{t("p.signin")}</a>
                <p className="note">{t("p.signinP")}</p>
                {isIos() && !isStandalone() && (
                  <div className="fr-app">
                    <p className="note">{t("p.app")}</p>
                    <button type="button" className="link" data-testid="inv-copy" onClick={() => void copyText(location.href).then((ok) => { setCopied(ok); if (ok) announce(t("inv.copied")); })}>{t(copied ? "inv.copied" : "inv.copy")}</button>
                  </div>
                )}
              </>
            )}
            <div className="fr-foot">
              {!hasProfile && <a className="link" href="#about" onClick={() => setPending(`#/i/${token}`)}>{t("p.what")}</a>}
              <a className="link" href={home} data-testid="inv-no" onClick={() => setPending(null)}>{t("p.no")}</a>
            </div>
          </>
        ) : say ? (
          <>
            <p className="fr-lead">{t(say[1])}</p>
            {goOn}
          </>
        ) : fail ? (
          <>
            <p className="fr-lead" role="alert">{failText(t, fail)}</p>
            {fail !== "missing" && <button type="button" className="pill is-primary fr-wide" onClick={load}>{t("retry")}</button>}
            <div className="fr-foot"><a className="link" href={home}>{t("p.toApp")}</a></div>
          </>
        ) : <div className="loading" aria-busy="true"><i /></div>}
      </main>
    </div>
  );
}

function Sees2({ title, text, never }: { title: string; text: string; never: string }) {
  return <div className="fr-sees"><h2>{title}</h2><p>{text}</p><p className="fr-lock">{never}</p></div>;
}
