// «Аккаунт» in Settings. Signed out: one line on where the progress lives and the way to the sign-in
// page. Signed in: the sync status, sign out, delete, and the question about two profiles if it is open.
import { useState, type CSSProperties } from "react";
import type { UiLang } from "../types";
import { Choice, engine, statusText, useAccount, type Engine } from "./account";
import { accT } from "./strings";
import "../styles/account.css";

export default function AccountPanel({ lang, notify, style }: { lang: UiLang; notify?(text: string): void; style?: CSSProperties }) {
  const t = accT(lang);
  const { status, choice, signedIn } = useAccount(false);
  const [sure, setSure] = useState<null | "out" | "delete">(null);
  const [busy, setBusy] = useState(false);

  const act = async (fn: (m: Engine) => Promise<unknown>) => {
    setBusy(true);
    try { await fn(await engine()); } finally { setBusy(false); setSure(null); }
  };

  if (!signedIn) {
    return (
      <section className="card acc is-out" style={style} data-testid="account" aria-labelledby="acc-h">
        <svg className="acc-way" viewBox="0 0 92 44" aria-hidden="true">
          <path className="w-plan" d="M14 22H78" /><path className="w-done" d="M14 22H34" />
          <circle className="w-here" cx="14" cy="22" r="9" /><circle className="w-next" cx="78" cy="22" r="9" />
        </svg>
        <div className="acc-out-t">
          <h2 id="acc-h">{t("out.title")}</h2>
          <p className="note" data-state="local" data-testid="sync-status">{t("out.text")}</p>
        </div>
        <a className="pill is-primary" href="#account" data-testid="acc-open">{t("out.go")}</a>
      </section>
    );
  }
  return (
    <section className="card acc" style={style} data-testid="account" aria-labelledby="acc-h">
      <h2 id="acc-h">{t("title")}</h2>
      <p className="acc-status" data-state={status.state} data-testid="sync-status" role="status">
        <i className="acc-dot" aria-hidden="true" /><span>{statusText(t, lang, status)}</span>
      </p>
      {status.email && <p className="note">{t("signedIn", { email: status.email })}</p>}
      {choice && <Choice t={t} choice={choice} />}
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
      <p className="note acc-where">{t("where")} <a href="#privacy">{t("privacy")}</a></p>
    </section>
  );
}
