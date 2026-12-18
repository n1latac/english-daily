// «Аккаунт» (P2-2): sign in by email link, sync status, sign out, delete. A lazy chunk; supabase-js
// (in the engine chunk) loads only when the learner is signed in, comes back from a link, or sends one.
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import type { UiLang } from "../types";
import { AUTH_KEY, hasSession, pendingReturn } from "./config";
import { useSyncStatus } from "./status";
import { accT } from "./strings";
import type { ProfileChoice } from "./sync";
import "../styles/account.css";

type Engine = typeof import("./engine");
let engineMod: Promise<Engine> | null = null;
const engine = () => (engineMod ??= import("./engine"));
const LOCALE: Record<UiLang, string> = { ru: "ru-RU", uk: "uk-UA", en: "en-GB" };

export default function AccountPanel({ lang, notify, style, standalone }: { lang: UiLang; notify?(text: string): void; style?: CSSProperties; standalone?: boolean }) {
  const t = accT(lang);
  const status = useSyncStatus();
  const [email, setEmail] = useState("");
  const [phase, setPhase] = useState<"idle" | "sending" | "sent">("idle");
  const [sendError, setSendError] = useState("");
  const [sure, setSure] = useState<null | "out" | "delete">(null);
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState<ProfileChoice | null>(null);
  const sentTo = useRef("");

  useEffect(() => {
    let off = () => {};
    let alive = true;
    const run = () => engine().then((m) => {
      if (!alive) return;
      off();
      off = m.onChoice(setChoice);
      setChoice(m.currentChoice());
      return m.start();
    });
    if (hasSession() || pendingReturn()) void run();
    // the link was opened in another tab of this browser: that tab signed in, this one follows
    const onStorage = (e: StorageEvent) => { if (e.key === AUTH_KEY && e.newValue) void run(); };
    addEventListener("storage", onStorage);
    return () => { alive = false; off(); removeEventListener("storage", onStorage); };
  }, []);

  const linkError = status.state === "off" && !!status.error?.startsWith("link:");
  // with a stored session the engine is starting: no sign-in form flashing meanwhile
  const signedIn = status.state !== "off" || (hasSession() && !linkError);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const to = email.trim();
    if (!to) return;
    setPhase("sending");
    setSendError("");
    const err = await engine().then((m) => m.sendLink(to)).catch((x) => String(x?.message ?? x));
    if (err) { setPhase("idle"); setSendError(err === "rate" ? t("err.rate") : t("err.send", { x: err })); return; }
    sentTo.current = to;
    setPhase("sent");
  };

  const act = async (fn: (m: Engine) => Promise<unknown>) => {
    setBusy(true);
    try { await fn(await engine()); } finally { setBusy(false); setSure(null); }
  };

  const label = (() => {
    if (status.state === "synced" && status.at) {
      const time = new Intl.DateTimeFormat(LOCALE[lang], { hour: "2-digit", minute: "2-digit" }).format(new Date(status.at));
      return t("st.syncedAt", { time });
    }
    return t(`st.${status.state === "off" ? "syncing" : status.state}`);
  })();

  return (
    <section className={`card acc${standalone ? " is-page" : ""}`} style={style} data-testid="account" aria-labelledby="acc-h">
      <h2 id="acc-h">{standalone ? t("page.title") : t("title")}</h2>

      {signedIn ? (
        <>
          <p className="acc-status" data-state={status.state} data-testid="sync-status" role="status">
            <i className="acc-dot" aria-hidden="true" /><span>{label}</span>
          </p>
          {status.email && <p className="note">{t("signedIn", { email: status.email })}</p>}

          {choice && (
            <div className="acc-choice" role="group" aria-labelledby="acc-choice-h" data-testid="acc-choice">
              <h3 id="acc-choice-h">{t("choice.title")}</h3>
              <p className="note">{t("choice.lead")}</p>
              {(["local", "remote"] as const).map((side, i) => (
                <button key={side} type="button" className="acc-opt" style={{ "--i": i } as CSSProperties} data-testid={`acc-choice-${side}`}
                  onClick={() => void engine().then((m) => m.resolveChoice(side))}>
                  <b>{t(`choice.${side}`)}</b>
                  <span>{t("choice.side", { level: choice[side].level, target: choice[side].targetLevel, date: choice[side].startDate, days: choice[side].days })}</span>
                </button>
              ))}
            </div>
          )}

          {sure === "out" ? (
            <div className="acc-confirm" role="group">
              <p>{t("signOutSure")}</p>
              <div className="row">
                <button type="button" className="pill is-danger" disabled={busy} data-testid="acc-signout-yes"
                  onClick={() => void act(async (m) => { await m.signOut(); notify?.(t("signedOut")); })}>{t("signOut")}</button>
                <button type="button" className="pill ghost" onClick={() => setSure(null)}>{t("cancel")}</button>
              </div>
            </div>
          ) : sure === "delete" ? (
            <div className="acc-confirm is-danger" role="group">
              <p>{t("deleteSure")}</p>
              <div className="row">
                <button type="button" className="pill is-danger" disabled={busy} data-testid="acc-delete-yes"
                  onClick={() => void act(async (m) => { const err = await m.deleteAccount(); notify?.(err ? t("err.send", { x: err }) : t("deleted")); })}>{t("deleteYes")}</button>
                <button type="button" className="pill ghost" onClick={() => setSure(null)}>{t("cancel")}</button>
              </div>
            </div>
          ) : (
            <div className="row">
              <button type="button" className="pill" disabled={status.state === "syncing"} data-testid="acc-sync" onClick={() => void engine().then((m) => m.syncNow())}>{t("syncNow")}</button>
              <button type="button" className="pill ghost" data-testid="acc-signout" onClick={() => setSure("out")}>{t("signOut")}</button>
              <button type="button" className="link acc-del" data-testid="acc-delete" onClick={() => setSure("delete")}>{t("delete")}</button>
            </div>
          )}
        </>
      ) : (
        <>
          <p className="note">{standalone ? t("page.lead") : t("lead")}</p>
          {linkError && <p className="acc-err" role="alert">{t("err.link")}</p>}
          {phase === "sent" ? (
            <div className="acc-sent" role="status" data-testid="acc-sent">
              <i className="acc-mail" aria-hidden="true" />
              <p>{t("sent", { email: sentTo.current })}</p>
              <button type="button" className="link" onClick={() => setPhase("idle")}>{t("again")}</button>
            </div>
          ) : (
            <form className="field acc-form" onSubmit={send}>
              <label htmlFor="acc-email">{t("email")}</label>
              <input id="acc-email" data-testid="acc-email" type="email" inputMode="email" autoComplete="email" autoCapitalize="off" spellCheck={false} required
                placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
              <button type="submit" className="pill is-primary" data-testid="acc-send" disabled={!email.trim() || phase === "sending"}>
                {phase === "sending" ? t("sending") : t("send")}
              </button>
              {sendError && <p className="acc-err" role="alert">{sendError}</p>}
            </form>
          )}
        </>
      )}
      <p className="note acc-where">{t("where")} <a href="#privacy">{t("privacy")}</a></p>
    </section>
  );
}
