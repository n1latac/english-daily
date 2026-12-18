// Shared by the sign-in page (AccountPage) and the account card in Settings (AccountPanel): the running
// engine, the «which profile stays» question and the error texts.
import { useEffect, useState, type CSSProperties } from "react";
import type { ProfileChoice } from "./sync";
import type { AuthFail } from "./client";
import { AUTH_KEY, cameBack, hasSession, pendingReturn } from "./config";
import { getSyncStatus, resetSyncStatus, useSyncStatus, type SyncStatus } from "./status";
import { accT } from "./strings";
import type { UiLang } from "../types";

export type Engine = typeof import("./engine");
let engineMod: Promise<Engine> | null = null;
/** The engine with supabase-js: its own chunk. A failed download is tried again next time. */
export const engine = () => (engineMod ??= import("./engine").catch((e) => { engineMod = null; throw e; }));

export type AccT = ReturnType<typeof accT>;
export const failText = (t: AccT, f: AuthFail, old = false) =>
  f.kind === "rate" ? t("err.rate", { n: f.minutes }) : f.kind === "net" ? t("err.net") : f.kind === "bad" ? t(old ? "err.expired" : "err.bad") : t("err.send");

const LOCALE: Record<UiLang, string> = { ru: "ru-RU", uk: "uk-UA", en: "en-GB" };
export function statusText(t: AccT, lang: UiLang, status: SyncStatus): string {
  if (status.state === "synced" && status.at) {
    const time = new Intl.DateTimeFormat(LOCALE[lang], { hour: "2-digit", minute: "2-digit" }).format(new Date(status.at));
    return t("st.syncedAt", { time });
  }
  return t(`st.${status.state === "off" ? "syncing" : status.state}`);
}

/**
 * The account as a screen sees it. Starts the engine when there is something to sign in with (or once
 * `arrived`: the code fitted) and follows its status and its question about the two profiles.
 */
export function useAccount(arrived: boolean) {
  const status = useSyncStatus();
  const [choice, setChoice] = useState<ProfileChoice | null>(null);
  // a stored session, or a return from Google / a link that is still being checked: no sign-in form meanwhile
  const [waiting, setWaiting] = useState(() => hasSession() || pendingReturn() || cameBack());

  useEffect(() => {
    let alive = true;
    const run = () => {
      setWaiting(true);
      // a return that has already failed keeps its error: another start would wipe it
      void engine().then((m) => (alive && !getSyncStatus().error?.startsWith("link:") ? m.start() : undefined)).catch(() => {}).finally(() => { if (alive) setWaiting(false); });
    };
    if (arrived || hasSession() || pendingReturn() || cameBack()) run();
    // the link was opened in another tab of this browser: that tab signed in, this one follows
    const onStorage = (e: StorageEvent) => { if (e.key === AUTH_KEY && e.newValue) { if (getSyncStatus().state === "off") resetSyncStatus(); run(); } };
    addEventListener("storage", onStorage);
    return () => { alive = false; removeEventListener("storage", onStorage); };
  }, [arrived]);

  // Listen for the «which profile stays» question whenever the engine runs, whoever started it: on the
  // way back from Google main.tsx has taken the tokens, and the session is not stored yet at this point.
  const on = status.state !== "off";
  useEffect(() => {
    if (!on) { setChoice(null); return; }
    let off = () => {};
    let alive = true;
    void engine().then((m) => {
      if (!alive) return;
      off = m.onChoice(setChoice);
      setChoice(m.currentChoice());
    });
    return () => { alive = false; off(); };
  }, [on]);

  const linkError = !on && status.error?.startsWith("link:") ? status.error.slice(5) : null;
  return { status, choice, linkError, signedIn: arrived || on || (waiting && !linkError) };
}

/** The cloud holds another learner's profile: which one stays. Two big options, rising one after the other. */
export function Choice({ t, choice }: { t: AccT; choice: ProfileChoice }) {
  return (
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
  );
}
