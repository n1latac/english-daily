// Landing for people without a profile (and for everyone at #about). It is also prerendered
// into index.html at build time (prerender.tsx → vite.config.ts), so it has to render the
// same on the server: no window in render, browser-only work in effects and handlers.
// Motion (design/MOTION.md): the hero is the first screen, so it never starts at opacity 0 —
// it only settles on transform; sections below reveal on scroll with CSS scroll timelines.
import { useEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties, type ReactNode } from "react";
import type { UiLang } from "../types";
import { makeT, type T } from "../i18n";
import { UI_LANGS } from "../options";
import { play, sparks, EASE, vibrate } from "../components/motion";
import { langHref, saveLang } from "./lang";
import { SYNC_ENABLED } from "../sync/config";

const v = (o: Record<string, string | number>) => o as CSSProperties;
const LEVELS = ["A1", "A2", "B1", "B2", "C1"];
const REPO = "https://github.com/n1latac/english-daily";

export function Logo({ href }: { href: string }) {
  return (
    <a className="logo" href={href}>
      <svg viewBox="0 0 34 18" aria-hidden="true"><path d="M2 9h30" stroke="var(--c-accent)" strokeWidth="5" strokeLinecap="round" /><circle cx="17" cy="9" r="6" fill="var(--c-surface)" stroke="var(--c-ink)" strokeWidth="3" /></svg>
      English Daily
    </a>
  );
}

export function LangLinks({ lang, t, hash = "" }: { lang: UiLang; t: T; hash?: string }) {
  return (
    <nav className="ln-langs" aria-label={t.t("ln.lang")}>
      {UI_LANGS.map((l) => (
        <a key={l} href={langHref(l) + hash} hrefLang={l} lang={l} aria-current={l === lang ? "true" : undefined} data-testid={`ln-lang-${l}`}
          onClick={() => saveLang(l)}>{l.toUpperCase()}</a>
      ))}
    </nav>
  );
}

/** The hero's line: stations A1…C1, the walked part filled, the planned part dashed up to the goal. */
function HeroRoute({ t }: { t: T }) {
  return (
    <div className="ln-route" role="img" aria-label={t.t("ln.routeAria")}>
      <span className="ln-track" />
      <span className="ln-plan" />
      <span className="ln-fill" />
      <ol>
        {LEVELS.map((l, i) => (
          <li key={l} className={i < 1 ? "past" : i === 1 ? "here" : i === 3 ? "goal" : ""} style={v({ "--i": i })}>
            <i />
            <b>{l}</b>
            {i === 1 && <em className="ln-tag is-here">{t.t("ln.here")}</em>}
            {i === 3 && <em className="ln-tag is-goal">{t.t("ln.goal")}</em>}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** 28 days in month colours: the habit the app is about, drawn the way the calendar draws it. */
function DayDots() {
  // a fixed, believable month: mostly done, a rest day, one miss
  const pattern = "ffpffrf" + "fffpfrf" + "ffmffrf" + "fffffrn";
  return (
    <div className="ln-dots" aria-hidden="true">
      {[...pattern].map((c, i) => <i key={i} className={`d-${c}`} style={v({ "--i": i, "--c": `var(--c-m${[1, 3, 5, 8][Math.floor(i / 7)]})` })} />)}
    </div>
  );
}

function Step({ n, title, text, children }: { n: number; title: string; text: string; children: ReactNode }) {
  return (
    <li className="ln-step ln-reveal" style={v({ "--i": n })}>
      <span className="ln-stop" aria-hidden="true">{n}</span>
      <div className="ln-step-body">
        <h3>{title}</h3>
        <p>{text}</p>
        <div className="ln-mini" aria-hidden="true">{children}</div>
      </div>
    </li>
  );
}

function Demo({ t }: { t: T }) {
  const tasks = [
    { id: "d1", min: 10 }, { id: "d2", min: 10 }, { id: "d3", min: 10 },
  ] as const;
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [round, setRound] = useState(0);
  const count = tasks.filter((x) => done[x.id]).length;
  const all = count === tasks.length;
  const streak = all ? 7 : 6;
  const circle = useRef<HTMLSpanElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const left = tasks.filter((x) => !done[x.id]).reduce((s, x) => s + x.min, 0);

  const toggle = (id: string) => {
    const next = { ...done, [id]: !done[id] };
    setDone(next);
    vibrate();
    if (tasks.every((x) => next[x.id])) {
      // the day counts: the circle jumps, sparks in month colours (rule 4: only for the whole day)
      requestAnimationFrame(() => {
        play(circle.current, [{ transform: "scale(1)" }, { transform: "scale(1.18)" }, { transform: "scale(1)" }], { duration: 520, easing: EASE.pop, delay: 200 });
        sparks(layer.current, circle.current);
      });
    }
  };

  return (
    <div className={`ln-demo${all ? " is-done" : ""}`} data-testid="ln-demo">
      <div className="ln-demo-head">
        <span className="overline">{t.t("ln.demoDay")}</span>
        <span className="ln-streak">
          <span ref={circle} className="ln-streak-dot"><span key={streak} className="ln-streak-n">{streak}</span></span>
          {t.t("ln.demoStreak", { n: streak, days: t.days(streak) })}
        </span>
      </div>
      <div className="ln-bar" aria-hidden="true"><span style={v({ "--p": count / tasks.length })} /></div>
      <ul className="ln-tasks" key={round}>
        {tasks.map((x, i) => (
          <li key={x.id} style={v({ "--i": i })}>
            <label className={done[x.id] ? "is-on" : ""}>
              <input type="checkbox" checked={!!done[x.id]} onChange={() => toggle(x.id)} data-testid="ln-demo-task" />
              <span className="ln-check" aria-hidden="true"><i /></span>
              <span className="ln-task-t">{t.t(`ln.${x.id}`)}</span>
              <span className="ln-task-m">{t.t("min", { n: x.min })}</span>
            </label>
          </li>
        ))}
      </ul>
      <div className="ln-demo-foot" aria-live="polite">
        {all
          ? <><strong className="ln-done">{t.t("ln.demoDone")}</strong><button type="button" className="pill" onClick={() => { setDone({}); setRound((r) => r + 1); }}>{t.t("ln.demoAgain")}</button></>
          : <span>{t.t("ln.demoLeft", { n: left })}</span>}
      </div>
      <div className="sparks" ref={layer} aria-hidden="true" />
    </div>
  );
}

function Icon4({ name }: { name: "key" | "home" | "cloud" | "phone" }) {
  const p = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...p}>
      {name === "key" && <><circle cx="8" cy="12" r="4" /><path d="M12 12h9M18 12v3M21 12v2" /><path d="M3 3l18 18" opacity=".55" /></>}
      {name === "home" && <><path d="M4 11l8-7 8 7v9H4z" /><circle cx="12" cy="14" r="2.2" /></>}
      {name === "cloud" && <><path d="M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 11a3.5 3.5 0 0 0 1 7z" /><path d="M4 4l16 16" /></>}
      {name === "phone" && <><rect x="7" y="2.5" width="10" height="19" rx="2.5" /><path d="M11 18.5h2" /><path d="M12 7v6M9.5 10.5 12 13l2.5-2.5" /></>}
    </svg>
  );
}

export default function Landing({ lang, hasProfile, Theme }: { lang: UiLang; hasProfile: boolean; Theme: ComponentType<{ label: string }> }) {
  const t = useMemo(() => makeT(lang), [lang]);
  const dows = t.dows("short");
  useEffect(() => {
    document.documentElement.lang = lang;
    if (!hasProfile) document.title = t.t("seo.title");
  }, [lang, hasProfile, t]);
  const cta = hasProfile
    ? <a className="ln-cta" href="#today" data-testid="landing-open">{t.t("ln.open")}<Arrow /></a>
    : <a className="ln-cta" href="#start" data-testid="landing-cta" onClick={() => saveLang(lang)}>{t.t("ln.cta")}<Arrow /></a>;

  return (
    <div className="landing" data-testid="landing" lang={lang}>
      <header className="ln-top">
        <Logo href={hasProfile ? "#today" : langHref(lang)} />
        {!hasProfile && <LangLinks lang={lang} t={t} />}
        <Theme label={t.t("theme")} />
        {!hasProfile && SYNC_ENABLED && <a className="ln-login" href="#account" data-testid="landing-login" onClick={() => saveLang(lang)}>{t.t("acc.have2")}</a>}
      </header>

      <main>
        <section className="ln-hero">
          <div className="ln-hero-text">
            <p className="ln-kicker">{t.t("ln.kicker")}</p>
            <h1 className="ln-title">
              <span>{t.t("ln.title1")}</span> <span className="ln-accent">{t.t("ln.title2")}</span> <span>{t.t("ln.title3")}</span>
            </h1>
            <p className="ln-lead">{t.t("ln.lead")}</p>
            <div className="ln-cta-row">
              {cta}
              {!hasProfile && <span className="ln-note">{t.t("ln.ctaNote")}</span>}
              {!hasProfile && SYNC_ENABLED && <a className="ln-signin" href="#account" data-testid="landing-signin" onClick={() => saveLang(lang)}>{t.t("acc.have1")} <b>{t.t("acc.have2")}</b></a>}
            </div>
          </div>
          <div className="ln-hero-art">
            <HeroRoute t={t} />
            <DayDots />
          </div>
        </section>

        <section className="ln-how" aria-labelledby="ln-how">
          <h2 id="ln-how" className="ln-h2 ln-reveal">{t.t("ln.how")}</h2>
          <ol className="ln-steps">
            <span className="ln-rail" aria-hidden="true"><span /></span>
            <Step n={1} title={t.t("ln.s1")} text={t.t("ln.s1p")}>
              <span className="ln-q">I <u>&nbsp;?&nbsp;</u> to the cinema yesterday.</span>
              <span className="ln-chips"><span>go</span><span className="on">went</span><span>gone</span></span>
            </Step>
            <Step n={2} title={t.t("ln.s2")} text={t.t("ln.s2p")}>
              <span className="ln-chips">{[15, 30, 45, 60, 90].map((m) => <span key={m} className={m === 30 ? "on" : ""}>{m}</span>)}</span>
              <span className="ln-week">{dows.map((d, i) => <span key={d} className={i < 5 ? "on" : i === 5 ? "light" : ""}>{d}</span>)}</span>
            </Step>
            <Step n={3} title={t.t("ln.s3")} text={t.t("ln.s3p")}>
              <span className="ln-cal">{dows.map((d, i) => <span key={d} className={i < 3 ? "f" : i === 3 ? "p" : i === 4 ? "n" : ""} style={v({ "--i": i })}>{12 + i}</span>)}</span>
            </Step>
            <Step n={4} title={t.t("ln.s4")} text={t.t("ln.s4p")}>
              <span className="ln-card"><b>I'm looking forward to it</b><small>3 · 7 · 16 · 35</small></span>
            </Step>
          </ol>
        </section>

        <section className="ln-try" aria-labelledby="ln-try">
          <div className="ln-try-text ln-reveal">
            <h2 id="ln-try" className="ln-h2">{t.t("ln.demo")}</h2>
            <p className="ln-lead">{t.t("ln.demoHint")}</p>
          </div>
          <div className="ln-reveal"><Demo t={t} /></div>
        </section>

        <section className="ln-honest" aria-labelledby="ln-honest">
          <h2 id="ln-honest" className="ln-h2 ln-reveal">{t.t("ln.honest")}</h2>
          <ul>
            {(["key", "home", "cloud", "phone"] as const).map((icon, i) => (
              <li key={icon} className="ln-reveal" style={v({ "--i": i })}>
                <Icon4 name={icon} />
                <h3>{t.t(`ln.h${i + 1}` as "ln.h1")}</h3>
                <p>{t.t(`ln.h${i + 1}p` as "ln.h1p")}</p>
              </li>
            ))}
          </ul>
          <a className="ln-more" href="#privacy" data-testid="privacy-link">{t.t("ln.privacyMore")}<Arrow /></a>
        </section>

        <section className="ln-final ln-reveal">
          <span className="ln-final-line" aria-hidden="true"><span /></span>
          <h2 className="ln-h2">{t.t("ln.final")}</h2>
          <p className="ln-lead">{t.t("ln.finalSub")}</p>
          {cta}
        </section>
      </main>

      <footer className="ln-foot">
        <a href="#privacy">{t.t("ln.privacy")}</a>
        <a href={REPO} rel="noopener">{t.t("ln.source")}</a>
        {!hasProfile && <LangLinks lang={lang} t={t} />}
        {!hasProfile && SYNC_ENABLED && <span className="ln-foot-theme"><Theme label={t.t("theme")} /></span>}
      </footer>
    </div>
  );
}

function Arrow() {
  return <svg className="ln-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
