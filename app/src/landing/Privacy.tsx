// #privacy: what the app keeps, where, and what a «Поделиться» link carries. Plain text, ru/uk/en.
import { lazy, Suspense, useEffect, useMemo, type ComponentType, type CSSProperties } from "react";
import type { UiLang } from "../types";
import { makeT, type MsgKey } from "../i18n";
import { LangLinks, Logo } from "./Landing";
import { langHref } from "./lang";
import { FRIENDS_ENABLED } from "../friends/config";

const FriendsPart = lazy(() => import("../friends/PrivacyPart"));

const PARTS = ["what", "where", "account", "share", "move", "writing", "talk", "none", "others"] as const;

export default function Privacy({ lang, hasProfile, Theme }: { lang: UiLang; hasProfile: boolean; Theme: ComponentType<{ label: string }> }) {
  const t = useMemo(() => makeT(lang), [lang]);
  useEffect(() => { try { window.scrollTo(0, 0); } catch { /* jsdom */ } }, []);
  const back = hasProfile ? "#settings" : langHref(lang);
  return (
    <div className="landing ln-privacy" data-testid="privacy" lang={lang}>
      <header className="ln-top">
        <Logo href={hasProfile ? "#today" : langHref(lang)} />
        {!hasProfile && <LangLinks lang={lang} t={t} hash="#privacy" />}
        <Theme label={t.t("theme")} />
      </header>
      <main className="prv">
        <a className="prv-back" href={back}>← {t.t("pv.back")}</a>
        <h1 className="ln-h2">{t.t("pv.title")}</h1>
        <p className="ln-lead">{t.t("pv.lead")}</p>
        <ol className="prv-list">
          {PARTS.map((p, i) => (
            <li key={p} style={{ "--i": i } as CSSProperties}>
              <h2>{t.t(`pv.${p}` as MsgKey)}</h2>
              <p>{t.t(`pv.${p}P` as MsgKey)}</p>
            </li>
          ))}
          {FRIENDS_ENABLED && <Suspense fallback={null}><FriendsPart lang={lang} i={PARTS.length} /></Suspense>}
        </ol>
        <p className="prv-updated">{t.t("pv.updated")}</p>
      </main>
    </div>
  );
}
