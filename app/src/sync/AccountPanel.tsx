// «Аккаунт»: boarding the route. Sign in with a 6-digit code from the email (or Google, once it is set up),
// then the sync status, sign out, delete. A lazy chunk; supabase-js (in the engine chunk) loads only when
// the learner is signed in, comes back from a link, or starts signing in.
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import type { UiLang } from "../types";
import { AUTH_KEY, GOOGLE_ENABLED, hasSession, pendingReturn } from "./config";
import { useSyncStatus } from "./status";
import { accT, type AccKey } from "./strings";
import type { ProfileChoice } from "./sync";
import type { AuthFail } from "./client";
import CodeInput, { CODE_LEN } from "./CodeInput";
import { announce } from "../components/announce";
import { sparks, vibrate } from "../components/motion";
import "../styles/account.css";

type Engine = typeof import("./engine");
let engineMod: Promise<Engine> | null = null;
const engine = () => (engineMod ??= import("./engine"));
const LOCALE: Record<UiLang, string> = { ru: "ru-RU", uk: "uk-UA", en: "en-GB" };
const RESEND_S = 60;
/** Supabase keeps a code for an hour: a «wrong» code after that is an old one. */
const CODE_TTL_MS = 60 * 60_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

type T = ReturnType<typeof accT>;
export const failText = (t: T, f: AuthFail, old = false) =>
  f.kind === "rate" ? t("err.rate", { n: f.minutes }) : f.kind === "net" ? t("err.net") : f.kind === "bad" ? t(old ? "err.expired" : "err.bad") : t("err.send");

/** Three stations of boarding: email → code → on board. The line fills up to where the learner is. */
function Stops({ t, at }: { t: T; at: number }) {
  const names: AccKey[] = ["r.email", "r.code", "r.done"];
  return (
    <div className="acc-route" role="img" aria-label={t("route", { n: at + 1, x: t(names[at]) })} style={{ "--p": at / 2 } as CSSProperties}>
      <span className="acc-track" aria-hidden="true"><span /></span>
      <ol aria-hidden="true">
        {names.map((k, i) => (
          <li key={k} className={i < at ? "done" : i === at ? "now" : ""}><i key={i === at ? "now" : "x"} /><span>{t(k)}</span></li>
        ))}
      </ol>
    </div>
  );
}

const GoogleMark = () => (
  <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
    <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z" />
    <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18Z" />
    <path fill="#FBBC05" d="M3.97 10.72A5.4 5.4 0 0 1 3.68 9c0-.6.1-1.18.29-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.05l3.01-2.33Z" />
    <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z" />
  </svg>
);

/** Signing in: the email, then the code from it. `onIn` fires once the code fitted. */
export function SignIn({ t, onIn, focus }: { t: T; onIn(): void; focus?: boolean }) {
  const [email, setEmail] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [info, setInfo] = useState("");
  const [code, setCode] = useState("");
  const [shake, setShake] = useState(0);
  const [sentAt, setSentAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const emailEl = useRef<HTMLInputElement>(null);
  const codeEl = useRef<HTMLInputElement>(null);
  const to = useRef("");

  // «save your progress» card, «Войти» on the landing: straight to typing the email
  useEffect(() => {
    if (!focus) return;
    const id = setTimeout(() => emailEl.current?.focus({ preventScroll: true }), 360);
    return () => clearTimeout(id);
  }, [focus]);
  useEffect(() => { if (step === "code") codeEl.current?.focus({ preventScroll: true }); }, [step]);
  const wait = Math.max(0, Math.ceil((sentAt + RESEND_S * 1000 - now) / 1000));
  useEffect(() => {
    if (step !== "code" || wait <= 0) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [step, wait > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (again = false) => {
    setBusy(true); setErr(""); setInfo("");
    const fail = await engine().then((m) => m.sendCode(to.current)).catch(() => ({ kind: "net" } as AuthFail));
    setBusy(false);
    if (fail) { setErr(failText(t, fail)); announce(failText(t, fail)); return; }
    const at = Date.now();
    setSentAt(at); setNow(at); setCode("");
    if (again) { setInfo(t("resent")); announce(t("resent")); codeEl.current?.focus({ preventScroll: true }); }
    else { setStep("code"); announce(t("sent", { email: to.current })); }
  };

  const submitEmail = (e: FormEvent) => {
    e.preventDefault();
    const v = email.trim();
    if (!v) { setErr(t("err.empty")); emailEl.current?.focus(); return; }
    if (!EMAIL_RE.test(v)) { setErr(t("err.typo")); emailEl.current?.focus(); return; }
    to.current = v;
    void send();
  };

  const check = async (value: string) => {
    if (busy || value.length !== CODE_LEN) return;
    setBusy(true); setErr(""); setInfo("");
    const fail = await engine().then((m) => m.verifyCode(to.current, value)).catch(() => ({ kind: "net" } as AuthFail));
    setBusy(false);
    if (!fail) { onIn(); return; }
    const text = failText(t, fail, Date.now() - sentAt > CODE_TTL_MS);
    setErr(text); announce(text);
    if (fail.kind === "bad") { setCode(""); setShake((n) => n + 1); vibrate(20); }
    requestAnimationFrame(() => codeEl.current?.focus({ preventScroll: true }));
  };

  const google = async () => {
    setBusy(true); setErr("");
    const fail = await engine().then((m) => m.signInGoogle()).catch(() => ({ kind: "net" } as AuthFail));
    // on success the page is already leaving for Google
    if (fail) { setBusy(false); setErr(failText(t, fail)); }
  };

  return (
    <>
      <Stops t={t} at={step === "email" ? 0 : 1} />
      {step === "email" ? (
        <div className="acc-step" key="email">
          <form className="field acc-form" onSubmit={submitEmail} noValidate>
            <label htmlFor="acc-email">{t("email")}</label>
            <input ref={emailEl} id="acc-email" data-testid="acc-email" type="email" inputMode="email" autoComplete="email" autoCapitalize="off" spellCheck={false}
              enterKeyHint="send" placeholder="name@example.com" value={email} aria-invalid={!!err || undefined} aria-describedby={err ? "acc-err" : undefined}
              onFocus={() => void engine()} onChange={(e) => { setEmail(e.target.value); if (err) setErr(""); }} />
            <button type="submit" className="pill is-primary acc-go" data-testid="acc-send" aria-busy={busy || undefined} disabled={busy}>
              {busy ? t("sending") : t("send")}
            </button>
            {err && <p className="acc-err" id="acc-err" role="alert" data-testid="acc-err">{err}</p>}
          </form>
          {GOOGLE_ENABLED && (
            <>
              <p className="acc-or"><span>{t("or")}</span></p>
              <button type="button" className="pill acc-google" data-testid="acc-google" disabled={busy} onClick={() => void google()}><GoogleMark />{t("google")}</button>
            </>
          )}
        </div>
      ) : (
        <div className="acc-step" key="code" data-testid="acc-sent">
          <div className="acc-sent">
            <i className="acc-mail" aria-hidden="true" />
            <p><b>{t("sent", { email: to.current })}</b><br /><span className="note">{t("sentHint")}</span></p>
          </div>
          <button type="button" className="link acc-change" data-testid="acc-change" disabled={busy}
            onClick={() => { setStep("email"); setErr(""); setInfo(""); setCode(""); requestAnimationFrame(() => emailEl.current?.focus()); }}>{t("change")}</button>
          <form className="field acc-form" onSubmit={(e) => { e.preventDefault(); void check(code); }}>
            <label htmlFor="acc-code">{t("code")}</label>
            <CodeInput ref={codeEl} value={code} onChange={(v) => { setCode(v); if (err) setErr(""); }} onComplete={(v) => void check(v)}
              label={t("code")} disabled={busy} invalid={!!err} shake={shake} describedBy={err ? "acc-err" : undefined} />
            {busy && <p className="note acc-busy" role="status">{t("checking")}</p>}
            {err && <p className="acc-err" id="acc-err" role="alert" data-testid="acc-err">{err}</p>}
            {info && !err && <p className="note acc-info" role="status">{info}</p>}
          </form>
          {wait > 0
            ? <p className="note acc-wait" data-testid="acc-wait">{t("resendIn", { s: wait })}</p>
            : <button type="button" className="link acc-resend" data-testid="acc-resend" disabled={busy} onClick={() => void send(true)}>{t("resend")}</button>}
        </div>
      )}
    </>
  );
}

/** The short celebration once the code fitted: the last station lights up, sparks fly out of it. */
function Arrived({ t }: { t: T }) {
  const fx = useRef<HTMLDivElement>(null);
  const dot = useRef<HTMLDivElement>(null);
  useEffect(() => { sparks(fx.current, dot.current?.querySelector(".now i")); vibrate(12); announce(t("welcome")); }, [t]);
  return (
    <div className="acc-arrived" data-testid="acc-arrived">
      <div ref={dot}><Stops t={t} at={2} /></div>
      <div className="acc-fx" ref={fx} aria-hidden="true" />
      <h3>{t("welcome")}</h3>
      <p className="note">{t("welcomeSub")}</p>
    </div>
  );
}

export default function AccountPanel({ lang, notify, style, standalone, focus }: { lang: UiLang; notify?(text: string): void; style?: CSSProperties; standalone?: boolean; focus?: boolean }) {
  const t = accT(lang);
  const status = useSyncStatus();
  const [arrived, setArrived] = useState(false);
  const [sure, setSure] = useState<null | "out" | "delete">(null);
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState<ProfileChoice | null>(null);

  useEffect(() => {
    let alive = true;
    const run = () => engine().then((m) => (alive ? m.start() : undefined));
    if (arrived || hasSession() || pendingReturn()) void run();
    // the link was opened in another tab of this browser: that tab signed in, this one follows
    const onStorage = (e: StorageEvent) => { if (e.key === AUTH_KEY && e.newValue) void run(); };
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
  // signed out or deleted here: back to the sign-in form, without the welcome
  const wasOn = useRef(false);
  useEffect(() => {
    if (status.state !== "off") wasOn.current = true;
    else if (wasOn.current) { wasOn.current = false; setArrived(false); }
  }, [status.state]);

  const linkError = status.state === "off" && !!status.error?.startsWith("link:");
  // with a stored session the engine is starting: no sign-in form flashing meanwhile
  const signedIn = arrived || status.state !== "off" || (hasSession() && !linkError);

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
      <h2 id="acc-h">{standalone && !signedIn ? t("page.title") : t("title")}</h2>

      {signedIn ? (
        <>
          {arrived && <Arrived t={t} />}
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
          <p className="acc-lead">{standalone ? t("page.lead") : t("lead")}</p>
          {!standalone && <p className="acc-status" data-state="local" data-testid="sync-status"><i className="acc-dot" aria-hidden="true" /><span>{t("local")}</span></p>}
          {linkError && <p className="acc-err" role="alert">{t("err.link")}</p>}
          <SignIn t={t} focus={focus} onIn={() => setArrived(true)} />
        </>
      )}
      <p className="note acc-where">{t("where")} <a href="#privacy">{t("privacy")}</a></p>
    </section>
  );
}
