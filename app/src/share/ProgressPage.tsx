// Public page of a progress snapshot: `#/p/<payload>`. Works without a profile and never shows the
// onboarding on top. Usually the first thing a friend sees after a tap on the link, so every
// entrance here settles on `transform` only and the content is visible from the first frame
// (design/MOTION.md, rule 6).
import { useEffect, useMemo, useState, type ComponentType, type CSSProperties, type MouseEvent } from "react";
import { LEVELS, type DateKey, type UiLang } from "../types";
import { addDays, dowOf, parseKey } from "../engine/date";
import { makeT, type T } from "../i18n";
import Streak from "../components/Streak";
import Icon from "../components/Icon";
import { reducedMotion } from "../components/motion";
import { decodeSnapshot, mapActive, type Snapshot } from "./snapshot";
import "../styles/share.css";

const v = (o: Record<string, string | number>) => o as CSSProperties;
const LANGS: UiLang[] = ["ru", "uk", "en"];

function browserLang(): UiLang | null {
  for (const l of typeof navigator !== "undefined" ? navigator.languages ?? [navigator.language] : []) {
    const x = l.slice(0, 2).toLowerCase() as UiLang;
    if (LANGS.includes(x)) return x;
  }
  return null;
}

// ---------- year map: one small month per card, days on lines ----------

interface MonthBlock { key: string; m: number; y: number; rows: number; cells: { day: number; r: number; c: number; ch: string; k: DateKey }[]; active: number }

function monthBlocks(map: NonNullable<Snapshot["map"]>): MonthBlock[] {
  const out: MonthBlock[] = [];
  for (let i = 0; i < map.s.length; i++) {
    const k = addDays(map.f, i), d = parseKey(k);
    let b = out[out.length - 1];
    if (!b || b.m !== d.getMonth() || b.y !== d.getFullYear()) out.push((b = { key: k.slice(0, 7), m: d.getMonth(), y: d.getFullYear(), rows: 0, cells: [], active: 0 }));
    const lead = (dowOf(`${k.slice(0, 8)}01`) + 6) % 7;
    const r = Math.floor((lead + d.getDate() - 1) / 7), c = (dowOf(k) + 6) % 7;
    b.cells.push({ day: d.getDate(), r, c, ch: map.s[i], k });
    b.rows = Math.max(b.rows, r + 1);
    if (map.s[i] === "f" || map.s[i] === "p") b.active++;
  }
  return out;
}

const C = 14;
function MonthLines({ b, idx, t }: { b: MonthBlock; idx: number; t: T }) {
  const act = (ch: string) => ch === "f" || ch === "p";
  const runs: { r: number; c: number; n: number }[] = [];
  b.cells.forEach((x, i) => {
    if (!act(x.ch) || (i > 0 && act(b.cells[i - 1].ch) && b.cells[i - 1].r === x.r)) return;
    let n = 1;
    while (i + n < b.cells.length && b.cells[i + n].r === x.r && act(b.cells[i + n].ch)) n++;
    if (n > 1) runs.push({ r: x.r, c: x.c, n });
  });
  return (
    <figure className={`pp-mm mc${b.m + 1}`} style={v({ "--i": idx })}>
      <figcaption><b>{t.monthLong(b.m)}</b><small>{b.active}</small></figcaption>
      <svg viewBox={`0 0 ${C * 7} ${C * b.rows}`} role="img" aria-label={`${t.monthLong(b.m)} ${b.y}: ${b.active} ${t.days(b.active)}`}>
        {runs.map((r) => <rect key={`${r.r}-${r.c}`} className="run" x={r.c * C + 2} y={r.r * C + 2} width={r.n * C - 4} height={C - 4} rx={(C - 4) / 2} style={v({ "--d": `${idx * 35 + 120}ms` })} />)}
        {b.cells.map((x) => {
          const cx = x.c * C + C / 2, cy = x.r * C + C / 2;
          const d = { "--d": `${idx * 35 + x.day * 6}ms` };
          if (x.ch === "f") return <circle key={x.k} className="dot full" cx={cx} cy={cy} r={4.6} style={v(d)} />;
          if (x.ch === "p") return <circle key={x.k} className="dot part" cx={cx} cy={cy} r={3.8} style={v(d)} />;
          if (x.ch === "n") return <circle key={x.k} className="dot now" cx={cx} cy={cy} r={3.8} />;
          if (x.ch === "m") return <circle key={x.k} className="dot miss" cx={cx} cy={cy} r={2.2} />;
          if (x.ch === "r") return <circle key={x.k} className="dot rest" cx={cx} cy={cy} r={1.6} />;
          return null;
        })}
      </svg>
    </figure>
  );
}

// ---------- level route ----------

function Route({ lv, t }: { lv: NonNullable<Snapshot["lv"]>; t: T }) {
  const a = LEVELS.indexOf(lv.a), b = LEVELS.indexOf(lv.b), n = LEVELS.length - 1;
  return (
    <div className="pp-route" style={v({ "--a": a / n, "--b": b / n })}>
      <div className="pp-track" aria-hidden="true"><i className="done" /><i className="way" /></div>
      <ol>
        {LEVELS.map((l, i) => (
          <li key={l} className={i < a ? "past" : i === a ? "now" : i === b ? "goal" : ""} style={v({ "--i": i })}>
            <i aria-hidden="true" /><b>{l}</b>
            {i === a && <small>{t.t("pp.now")}</small>}
            {i === b && i !== a && <small>{t.t("pp.goal")}</small>}
          </li>
        ))}
      </ol>
      <p>{t.t("pp.routeText", { a: lv.a, b: lv.b, date: t.dayMonth(lv.s) + (lv.s.slice(0, 4) !== new Date().getFullYear().toString() ? ` ${lv.s.slice(0, 4)}` : "") })}</p>
    </div>
  );
}

// ---------- phrases with speech ----------

function Phrases({ list, t }: { list: string[]; t: T }) {
  const [on, setOn] = useState<number | null>(null);
  const can = typeof speechSynthesis !== "undefined";
  useEffect(() => () => { if (can) speechSynthesis.cancel(); }, [can]);
  const say = (p: string, i: number) => {
    if (!can) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(p);
    u.lang = "en-GB"; u.rate = 0.92;
    const voice = speechSynthesis.getVoices().find((x) => /^en[-_](GB|US)/.test(x.lang));
    if (voice) u.voice = voice;
    u.onend = u.onerror = () => setOn((x) => (x === i ? null : x));
    setOn(i);
    speechSynthesis.speak(u);
  };
  return (
    <ul className="pp-phrases">
      {list.map((p, i) => (
        <li key={p} style={v({ "--i": i })}>
          {can && (
            <button type="button" className={`pp-say${on === i ? " is-speaking" : ""}`} aria-label={t.t("pp.say", { p })} onClick={() => say(p, i)}>
              <i><Icon name="play" /></i>
            </button>
          )}
          <span lang="en">{p}</span>
        </li>
      ))}
    </ul>
  );
}

// ---------- page ----------

function Hero({ s, t }: { s: Snapshot; t: T }) {
  // the streak flips from 0 to its value once, after the page has painted
  const [n, setN] = useState(() => (reducedMotion() ? s.s?.c ?? 0 : 0));
  useEffect(() => {
    if (!s.s) return;
    const h = setTimeout(() => setN(s.s!.c), 420);
    return () => clearTimeout(h);
  }, [s.s]);
  const tiles: [string, string][] = [];
  if (s.h) tiles.push([t.hours(s.h.m), t.t("st.hours")], [String(s.h.a), t.t("st.days")]);
  if (s.s && s.s.b > 0) tiles.push([String(s.s.b), t.t("st.best")]);
  if (!s.h && s.map) tiles.push([String(mapActive(s.map.s)), t.t("st.days")]);
  if (!s.s && !tiles.length) return null;
  return (
    <section className="pp-hero">
      {s.s && (
        <div className="pp-streak">
          <Streak n={n} caption={t.t("pp.inRow", { days: t.days(s.s.c) })} label={t.t("pp.streakAria", { n: s.s.c, days: t.days(s.s.c) })} />
        </div>
      )}
      {tiles.length > 0 && (
        <div className="pp-tiles">
          {tiles.map(([val, l], i) => <div key={l} className="card stat" style={v({ "--i": i })}><b>{val}</b><span>{l}</span></div>)}
        </div>
      )}
    </section>
  );
}

export default function ProgressPage({ payload, viewerLang, hasProfile, Theme }: {
  payload: string; viewerLang: UiLang | null; hasProfile: boolean; Theme: ComponentType<{ label: string }>;
}) {
  const [snap, setSnap] = useState<Snapshot | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    setSnap(undefined);
    void decodeSnapshot(payload).then((s) => { if (alive) setSnap(s); });
    return () => { alive = false; };
  }, [payload]);
  const lang = viewerLang ?? browserLang() ?? snap?.l ?? "en";
  const t = useMemo(() => makeT(lang), [lang]);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  useEffect(() => {
    if (!snap) return;
    const prev = document.title;
    document.title = `${snap.n ? t.t("pp.title", { name: snap.n }) : t.t("pp.titleAnon")} · English Daily`;
    return () => { document.title = prev; };
  }, [snap, t]);
  const blocks = useMemo(() => (snap?.map ? monthBlocks(snap.map) : []), [snap]);
  useEffect(() => { scrollTo(0, 0); }, [payload]);

  const leave = (e: MouseEvent) => {
    e.preventDefault();
    history.pushState(null, "", `${location.pathname}${location.search}${hasProfile ? "#today" : ""}`);
    dispatchEvent(new HashChangeEvent("hashchange"));
    scrollTo(0, 0);
  };

  return (
    <div className="app pp">
      <header className="top">
        <a className="logo" href="#" onClick={leave}>
          <svg viewBox="0 0 34 18" aria-hidden="true"><path d="M2 9h30" stroke="var(--c-accent)" strokeWidth="5" strokeLinecap="round" /><circle cx="17" cy="9" r="6" fill="var(--c-surface)" stroke="var(--c-ink)" strokeWidth="3" /></svg>
          English Daily
        </a>
        <span className="pp-gap" />
        <Theme label={t.t("theme")} />
      </header>
      <main className="screen is-first pp-main" tabIndex={-1} data-testid="progress-page">
        {snap === undefined ? <div className="loading" aria-busy="true"><i /></div>
          : snap === null ? (
            <section className="pp-bad card">
              <h1 className="h1">{t.t("pp.bad")}</h1>
              <p className="sub">{t.t("pp.badText")}</p>
              <a className="pill is-primary" href="#" onClick={leave}>{hasProfile ? t.t("pp.mine") : t.t("pp.start")}</a>
            </section>
          ) : (
            <>
              <div className="screen-head pp-head">
                <div>
                  <p className="pp-over">{t.t("pp.asOf", { date: t.dayMonth(snap.d) })}</p>
                  <h1 className="h1">{snap.n ? t.t("pp.title", { name: snap.n }) : t.t("pp.titleAnon")}</h1>
                </div>
              </div>
              <Hero s={snap} t={t} />
              {snap.map && (
                <section className="card pp-sec pp-map" style={v({ "--i": 1 })}>
                  <div className="pp-sec-h">
                    <h2>{t.t("pp.map")}</h2>
                    <small>{t.t("yearCaption", { n: mapActive(snap.map.s), days: t.days(mapActive(snap.map.s)) })} · {t.short(snap.map.f)} — {t.short(snap.d)}</small>
                  </div>
                  <div className="pp-year">{blocks.map((b, i) => <MonthLines key={b.key} b={b} idx={i} t={t} />)}</div>
                  <div className="pp-legend" aria-hidden="true">
                    <span><i className="full" />{t.t("lg.full")}</span><span><i className="part" />{t.t("lg.part")}</span>
                    <span><i className="miss" />{t.t("lg.miss")}</span><span><i className="run" />{t.t("st.streak")}</span>
                  </div>
                </section>
              )}
              <div className="pp-pair">
                {snap.lv && (
                  <section className="card pp-sec" style={v({ "--i": 2 })}>
                    <h2>{t.t("pp.route")}</h2>
                    <Route lv={snap.lv} t={t} />
                  </section>
                )}
                {snap.ph && (
                  <section className="card pp-sec" style={v({ "--i": 3 })}>
                    <h2>{t.t("pp.phrases")}</h2>
                    <Phrases list={snap.ph} t={t} />
                  </section>
                )}
              </div>
              <section className="pp-cta" style={v({ "--i": 4 })}>
                <svg className="pp-cta-line" viewBox="0 0 120 20" aria-hidden="true"><path d="M4 10h112" /><circle cx="10" cy="10" r="6" /><circle cx="110" cy="10" r="6" /></svg>
                <h2>{t.t("pp.cta")}</h2>
                <p>{t.t("pp.ctaText")}</p>
                <a className="pill is-primary" href="#" onClick={leave}>{hasProfile ? t.t("pp.mine") : t.t("pp.start")}</a>
              </section>
              <p className="pp-foot">{t.t("pp.foot")}</p>
            </>
          )}
      </main>
    </div>
  );
}
