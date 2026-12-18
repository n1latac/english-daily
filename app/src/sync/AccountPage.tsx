// #account: the sign-in page, for everyone — a new device without a profile, and a learner who already
// studies here and wants the progress in the cloud. The route line (HelloLine) writes «hello» up to the
// card and follows the steps: the email, each digit of the code, a wrong code, the arrival.
// A lazy chunk with its own styles; App.tsx decides when it shows. Someone already signed in goes to Settings.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ComponentType } from "react";
import type { UiLang } from "../types";
import { makeT } from "../i18n";
import { announce } from "../components/announce";
import { vibrate } from "../components/motion";
import { LangLinks, Logo } from "../landing/Landing";
import { langHref } from "../landing/lang";
import { cameBack, hasSession } from "./config";
import { Choice, engine, statusText, useAccount } from "./account";
import HelloLine from "./HelloLine";
import SignIn, { type SignInView } from "./SignIn";
import { accT } from "./strings";
import "../styles/account.css";
import "../styles/signin.css";

/** How long the arrival stays before the app opens by itself. */
const ARRIVAL_MS = 3200;
const WIDE = "(min-width: 900px)";
const media = () => (typeof matchMedia === "function" ? matchMedia(WIDE) : null);
const useWide = () => useSyncExternalStore((f) => { const m = media(); m?.addEventListener("change", f); return () => m?.removeEventListener("change", f); }, () => !!media()?.matches);

interface Props {
  lang: UiLang;
  /** There is a profile on this device (it may appear while the page is open: the cloud's one). */
  hasProfile: boolean;
  /** The screen the visitor came from. */
  back: string;
  Theme: ComponentType<{ label: string }>;
}

export default function AccountPage({ lang, hasProfile, back, Theme }: Props) {
  const t = accT(lang), ui = makeT(lang);
  const wide = useWide();
  const page = useRef<HTMLDivElement>(null);
  const [arrived, setArrived] = useState(false);
  const [view, setView] = useState<SignInView>({ step: "email", digits: 0, busy: false, bad: 0 });
  // already signed in before this page opened: nothing to celebrate
  const [quiet] = useState(() => hasSession() && !cameBack());
  const [had] = useState(hasProfile);
  const { status, choice, linkError, signedIn } = useAccount(arrived);
  const onIn = useCallback(() => setArrived(true), []);
  const isIn = arrived || status.state !== "off";
  const party = isIn && !quiet;
  const toSettings = quiet && had;
  const synced = status.state === "synced";

  useEffect(() => { if (toSettings) location.replace("#settings"); }, [toSettings]);
  useEffect(() => {
    document.documentElement.lang = lang;
    const prev = document.title;
    document.title = `${t("page.title")} · English Daily`;
    return () => { document.title = prev; };
  }, [lang]); // eslint-disable-line react-hooks/exhaustive-deps
  // the page came in place of another one: keyboard and screen reader start from its heading
  useEffect(() => { page.current?.querySelector<HTMLElement>(".si-h")?.focus({ preventScroll: true }); }, []);
  useEffect(() => { if (party) { vibrate(12); announce(t("welcome")); } }, [party]); // eslint-disable-line react-hooks/exhaustive-deps

  // everything is here: today's plan opens by itself, after a look at the arrival
  const since = useRef(0);
  useEffect(() => { if (isIn) since.current = performance.now(); }, [isIn]);
  const ready = synced && hasProfile && !choice;
  useEffect(() => {
    if (!ready || toSettings) return;
    const id = setTimeout(() => { location.hash = "#today"; }, quiet ? 0 : Math.max(900, since.current + ARRIVAL_MS - performance.now()));
    return () => clearTimeout(id);
  }, [ready, quiet, toSettings]);

  const at = signedIn ? 6 : view.step === "email" ? 6 : view.digits;
  const caption = isIn ? "" : view.step === "code" ? t("cap.code") : t("cap.hello");
  return (
    <div className="si" ref={page} data-testid="account-page" lang={lang}>
      <header className="ln-top">
        <Logo href={had ? "#today" : langHref(lang)} />
        {!had && <LangLinks lang={lang} t={ui} hash="#account" />}
        <Theme label={ui.t("theme")} />
      </header>
      <a className="si-back" href={back} data-testid="acc-back"><span aria-hidden="true">←</span> {t("page.back")}</a>
      <main className="si-scene">
        <div className="si-art">
          <HelloLine at={at} to={wide ? "side" : "top"} busy={view.busy || (signedIn && !synced && !choice)} arrived={party} bad={view.bad} />
          {caption && <p key={view.step} className="si-cap" aria-hidden="true">{caption}</p>}
        </div>
        <div className="si-side">
          <section className="si-card" data-testid="account">
            {!signedIn ? (
              <SignIn t={t} title={t(had ? "page.keepTitle" : "page.backTitle")} lead={t(had ? "page.keep" : "page.lead")}
                note={linkError ? t(/expired|invalid|otp/i.test(linkError) ? "err.link" : "err.return") : undefined} onIn={onIn} onView={setView} />
            ) : (
              <div className="si-step" key="in" data-testid={party ? "acc-arrived" : undefined}>
                <h1 className="si-h" tabIndex={-1}>{party ? t("welcome") : t("page.loading")}</h1>
                {party && !choice && <p className="si-lead">{t("welcomeSub")}</p>}
                {isIn && !choice && (
                  <p className="acc-status" data-state={status.state} data-testid="sync-status" role="status">
                    <i className="acc-dot" aria-hidden="true" /><span>{statusText(t, lang, status)}</span>
                  </p>
                )}
                {choice && <Choice t={t} choice={choice} />}
                {synced && !hasProfile && (
                  <div className="acc-empty" role="status">
                    <p>{t("page.empty")}</p>
                    <a className="pill is-primary si-btn" href="#start">{t("page.start")}</a>
                  </div>
                )}
                {isIn && hasProfile && !choice && status.state !== "syncing" && <a className="pill is-primary si-btn" href="#today" data-testid="acc-go">{t("page.go")}</a>}
                {isIn && !hasProfile && (status.state === "error" || status.state === "offline") && (
                  <button type="button" className="pill si-btn" onClick={() => void engine().then((m) => m.syncNow())}>{t("page.retry")}</button>
                )}
              </div>
            )}
          </section>
          {!signedIn && (
            <div className="si-foot">
              {had ? <p>{t("page.optional")}</p>
                : <a className="si-free" href="#start" data-testid="acc-free">{t("page.free")}</a>}
              <p>{t("where")} <a href="#privacy">{t("privacy")}</a></p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
