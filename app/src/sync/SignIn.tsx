// Signing in: Google, or the email and then the 6-digit code from it. Used by the sign-in page, which
// draws the route line next to it and follows along through `onView`.
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { AuthFail } from "./client";
import { GOOGLE_ENABLED } from "./config";
import { engine, failText, type AccT } from "./account";
import CodeInput, { CODE_LEN } from "./CodeInput";
import { announce } from "../components/announce";
import { vibrate } from "../components/motion";

const RESEND_S = 60;
/** The server keeps a code for an hour: a «wrong» code after that is an old one. */
const CODE_TTL_MS = 60 * 60_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const GoogleMark = () => (
  <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
    <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z" />
    <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18Z" />
    <path fill="#FBBC05" d="M3.97 10.72A5.4 5.4 0 0 1 3.68 9c0-.6.1-1.18.29-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.05l3.01-2.33Z" />
    <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z" />
  </svg>
);

/** The least scrolling that shows the whole field (with `scroll-margin`, so something around it too). */
const inView = (el: Element | null) => el?.scrollIntoView?.({ block: "nearest" });

/** What the route line needs to know: how far the visitor is. */
export interface SignInView { step: "email" | "code"; digits: number; busy: boolean; /** bumped on each failure */ bad: number }

interface Props { t: AccT; title: string; lead: string; /** an error brought from outside: an old link, Google said no */ note?: string; onIn(): void; onView?(v: SignInView): void }

/** `onIn` fires once the code fitted. */
export default function SignIn({ t, title, lead, note, onIn, onView }: Props) {
  const [email, setEmail] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState<null | "google" | "send" | "check">(null);
  const [err, setErr] = useState<null | { at: "google" | "email" | "code"; text: string }>(null);
  const [info, setInfo] = useState("");
  const [code, setCode] = useState("");
  const [bad, setBad] = useState(0);
  const [shake, setShake] = useState(0);
  const [sentAt, setSentAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const emailEl = useRef<HTMLInputElement>(null);
  const codeEl = useRef<HTMLInputElement>(null);
  const to = useRef("");

  useEffect(() => { if (step === "code") { codeEl.current?.focus({ preventScroll: true }); inView(codeEl.current); } }, [step]);
  // the phone's keyboard opened: keep the field being typed in above it
  useEffect(() => {
    const on = () => { const el = document.activeElement; if (el && (el === emailEl.current || el === codeEl.current)) inView(el); };
    const vv = globalThis.visualViewport;
    vv?.addEventListener("resize", on);
    return () => vv?.removeEventListener("resize", on);
  }, []);
  useEffect(() => { onView?.({ step, digits: code.length, busy: !!busy, bad }); }, [step, code.length, busy, bad, onView]);
  const wait = Math.max(0, Math.ceil((sentAt + RESEND_S * 1000 - now) / 1000));
  useEffect(() => {
    if (step !== "code" || wait <= 0) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [step, wait > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const failed = (at: "google" | "email" | "code", text: string) => { setErr({ at, text }); setBad((n) => n + 1); };

  const send = async (again = false) => {
    setBusy("send"); setErr(null); setInfo("");
    const fail = await engine().then((m) => m.sendCode(to.current)).catch(() => ({ kind: "net" } as AuthFail));
    setBusy(null);
    if (fail) { failed(again ? "code" : "email", failText(t, fail)); return; }
    const at = Date.now();
    setSentAt(at); setNow(at); setCode("");
    if (again) { setInfo(t("resent")); codeEl.current?.focus({ preventScroll: true }); }
    else { setStep("code"); announce(t("sent", { email: to.current })); }
  };

  const submitEmail = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const v = email.trim();
    if (!EMAIL_RE.test(v)) { failed("email", t(v ? "err.typo" : "err.empty")); emailEl.current?.focus(); return; }
    to.current = v;
    void send();
  };

  const check = async (value: string) => {
    if (busy || value.length !== CODE_LEN) return;
    setBusy("check"); setErr(null); setInfo("");
    const fail = await engine().then((m) => m.verifyCode(to.current, value)).catch(() => ({ kind: "net" } as AuthFail));
    setBusy(null);
    if (!fail) { onIn(); return; }
    failed("code", failText(t, fail, Date.now() - sentAt > CODE_TTL_MS));
    if (fail.kind === "bad") { setCode(""); setShake((n) => n + 1); vibrate(20); }
    requestAnimationFrame(() => codeEl.current?.focus({ preventScroll: true }));
  };

  const google = async () => {
    if (busy) return;
    setBusy("google"); setErr(null);
    const fail = await engine().then((m) => m.signInGoogle()).catch(() => ({ kind: "net" } as AuthFail));
    // on success the page is already leaving for Google
    if (fail) { setBusy(null); failed("google", failText(t, fail)); }
  };
  // «back» from Google may bring this very page out of the browser's memory, still waiting
  useEffect(() => {
    const on = (e: PageTransitionEvent) => { if (e.persisted) setBusy(null); };
    addEventListener("pageshow", on);
    return () => removeEventListener("pageshow", on);
  }, []);

  const error = (at: "google" | "email" | "code") => err?.at === at && <p className="acc-err" id="acc-err" role="alert" data-testid="acc-err">{err.text}</p>;

  if (step === "email") {
    return (
      <div className="si-step" key="email">
        <h1 className="si-h" tabIndex={-1}>{title}</h1>
        <p className="si-lead">{lead}</p>
        {note && !err && <p className="acc-err" role="alert" data-testid="acc-note">{note}</p>}
        {GOOGLE_ENABLED && (
          <>
            <button type="button" className="pill si-btn" data-testid="acc-google" aria-busy={busy === "google" || undefined} disabled={!!busy} onClick={() => void google()}>
              <GoogleMark />{t(busy === "google" ? "googleGo" : "google")}
            </button>
            {error("google")}
            <p className="si-or"><span>{t("or")}</span></p>
          </>
        )}
        <form className="si-form" onSubmit={submitEmail} noValidate>
          <label htmlFor="acc-email">{t("email")}</label>
          <input ref={emailEl} id="acc-email" className="si-input" data-testid="acc-email" type="email" inputMode="email" autoComplete="email" autoCapitalize="off" spellCheck={false}
            enterKeyHint="send" placeholder="name@example.com" value={email} aria-invalid={err?.at === "email" || undefined} aria-describedby={err?.at === "email" ? "acc-err" : undefined}
            onFocus={(e) => { inView(e.currentTarget); void engine().catch(() => {}); }} onChange={(e) => { setEmail(e.target.value); if (err) setErr(null); }} />
          {error("email")}
          <button type="submit" className="pill is-primary si-btn" data-testid="acc-send" aria-busy={busy === "send" || undefined} disabled={!!busy}>
            {t(busy === "send" ? "sending" : "send")}
          </button>
        </form>
      </div>
    );
  }
  return (
    <div className="si-step is-code" key="code" data-testid="acc-sent">
      <h1 className="si-h" tabIndex={-1}>{t("codeTitle")}</h1>
      <p className="si-lead">{t("sent", { email: "" })}<b className="si-to">{to.current}</b></p>
      <form className="si-form" onSubmit={(e) => { e.preventDefault(); void check(code); }}>
        <CodeInput ref={codeEl} value={code} onChange={(v) => { setCode(v); if (err) setErr(null); }} onComplete={(v) => void check(v)}
          label={t("code")} disabled={!!busy} invalid={err?.at === "code"} shake={shake} describedBy={err?.at === "code" ? "acc-err" : "acc-hint"} />
        {error("code")}
        {busy === "check" && <p className="note" role="status">{t("checking")}</p>}
        {info && !err && !busy && <p className="note" role="status">{info}</p>}
      </form>
      <p className="note" id="acc-hint">{t("sentHint")}</p>
      <div className="si-again">
        {wait > 0
          ? <p className="note si-wait" data-testid="acc-wait">{t("resendIn", { s: wait })}</p>
          : <button type="button" className="link" data-testid="acc-resend" disabled={!!busy} onClick={() => void send(true)}>{t("resend")}</button>}
        <button type="button" className="link" data-testid="acc-change" disabled={!!busy}
          onClick={() => { setStep("email"); setErr(null); setInfo(""); setCode(""); requestAnimationFrame(() => emailEl.current?.focus()); }}>{t("change")}</button>
      </div>
    </div>
  );
}
