// Writing check (P3-3): the text of the day, checked by LanguageTool or Claude (writing/).
// Mistakes are marked in the text; a tap shows the explanation and a one-tap fix. The draft is kept in the day's record.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { WritingRecord } from "../types";
import { useApp } from "../state/context";
import { announce } from "../components/announce";
import { norm } from "../srs";
import {
  applyFix, CheckError, diffWords, loadApiKey, loadPrefs, providerFor, savePrefs, WORD_GOALS, wordCount,
  type CheckResult, type Issue, type CheckErrorCode, type ProviderId, type ProxyQuota, availableProviders, proxyQuota, proxyReady,
} from "../writing";
import { resetText, serverText, type ServerKey } from "../writing/serverStrings";

interface Trouble { code: CheckErrorCode | "offline"; resetAt?: string }
const trouble = (e: unknown): Trouble => (e instanceof CheckError ? { code: e.code, resetAt: e.resetAt } : { code: "http" });
/** Our server has nothing to give now: a card with other ways to check, not a line of red text. */
const isWall = (e: Trouble | null) => !!e && (e.code === "signin" || e.code === "daily" || e.code === "full" || e.code === "setup" || e.code === "refused");

export default function WriteView() {
  const { t, profile, todayKey, history, plan, content, setWriting, cards, deck, notify } = useApp();
  const saved = history[todayKey]?.writing;
  const [text, setText] = useState(saved?.text ?? "");
  const [prefs, setPrefs] = useState(loadPrefs);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Trouble | null>(null);
  const [asking, setAsking] = useState(false);
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [left, setLeft] = useState<ProxyQuota | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const result = saved?.result && saved.checkedText === text ? saved.result : null;
  const stale = !!saved?.result && saved.checkedText !== text;
  const [lo, hi] = WORD_GOALS[profile.level];
  const words = wordCount(text);
  const topic = plan(todayKey).topicId ? content.topics.find((x) => x.id === plan(todayKey).topicId) : undefined;
  const x = (k: ServerKey, v?: Record<string, string | number>) => serverText(profile.uiLang, k, v);
  const free = prefs.provider === "proxy";
  const signed = proxyReady();
  // how many free checks are left; a used-up day is said at once, not after one more press
  useEffect(() => {
    if (!free || !signed || navigator.onLine === false) return;
    const ctl = new AbortController();
    proxyQuota({ signal: ctl.signal }).then(
      setLeft,
      (e) => { const f = trouble(e); if (!ctl.signal.aborted && isWall(f)) setError(f); },
    );
    return () => ctl.abort();
  }, [free, signed]);
  const wall = free ? (signed ? (isWall(error) ? error : left && left.left <= 0 && !busy ? { code: left.full ? "full" as const : "daily" as const, resetAt: left.resetAt } : null) : { code: "signin" as const }) : null;
  const hasKey = prefs.provider !== "claude" || !!loadApiKey();
  const providers = availableProviders();

  const edit = (v: string) => { setText(v); if (!wall || wall.code === "refused") setError(null); setOpen(null); setWriting(todayKey, { ...saved, text: v } as WritingRecord); };

  async function run(consented = prefs.ltConsent) {
    if (!text.trim()) { setError(null); announce(t.t("wr.empty")); return; }
    if (prefs.provider === "languagetool" && !consented) { setAsking(true); return; }
    if (typeof navigator !== "undefined" && navigator.onLine === false) { setError({ code: "offline" }); return; }
    const provider = providerFor(prefs, { onQuota: setLeft });
    if (!provider) return;
    abort.current?.abort();
    const ctl = (abort.current = new AbortController());
    setBusy(true); setError(null); setOpen(null);
    const checked = text;
    try {
      const r = await provider.check(checked, { level: profile.level, lang: profile.uiLang, signal: ctl.signal });
      setWriting(todayKey, { text: checked, checkedText: checked, result: r, provider: provider.id, checkedAt: new Date().toISOString() });
      setEditing(false);
      announce(t.t("wr.sr.done", { x: r.issues.length ? t.t("wr.found", { n: r.issues.length }) : t.t("wr.clean") }));
    } catch (e) {
      // by the signal, not by the name: old Safari calls a timeout an AbortError too
      if (!ctl.signal.aborted) setError(trouble(e));
    } finally {
      if (abort.current === ctl) setBusy(false);
    }
  }

  const fix = (i: number, replacement: string) => {
    if (!saved?.result) return;
    const { text: next, issues } = applyFix(text, saved.result.issues, i, replacement);
    setText(next);
    setWriting(todayKey, { ...saved, text: next, checkedText: next, result: { ...saved.result, issues } });
    setOpen(null);
    notify(t.t("wr.applied"));
  };

  const pick = (p: ProviderId) => { setPrefs(savePrefs({ provider: p })); setError(null); };
  const pLabel = (p: ProviderId) => (providers.includes("proxy") && p !== "languagetool" ? x(`p.${p}`) : t.t(`wr.p.${p as "claude"}`));
  const addPhrases = (r: CheckResult) => {
    const have = new Set(deck.cards.map((c) => norm(c.front)));
    const fresh = (r.phrases ?? []).filter((p) => !have.has(norm(p)));
    if (!fresh.length) { notify(t.t("wr.phrasesHave")); return; }
    cards.addMany(fresh.map((front) => ({ front, back: "", tags: ["writing"] })));
    notify(t.t("wr.phrasesAdded", { n: fresh.length }));
  };

  const showMarked = !!result && !editing;
  const pct = Math.min(1, words / hi);
  const sec = (i: number) => ({ "--i": i }) as CSSProperties;
  return (
    <>
      <div className="screen-head">
        <div>
          <h1 className="h1">{t.t("wr.title")}</h1>
          <p className="sub">{topic ? t.t("wr.topic", { x: t.l(topic.title) }) : t.t("wr.noTopic")}</p>
        </div>
        <a className="link" href="#today">{t.t("pv.back")}</a>
      </div>
      <div className="write">
        <section className="card wr-body" style={sec(0)}>
          {showMarked ? (
            <>
              <div className="wr-text" data-testid="wr-marked" aria-label={t.t("wr.label")}>
                <Marked text={text} issues={result.issues} open={open} onOpen={setOpen} label={(m) => t.t("wr.mark", { x: m })} />
              </div>
              {open !== null && result.issues[open] && (
                <IssueCard key={`${open}-${result.issues[open].offset}`} issue={result.issues[open]} text={text} t={t}
                  onApply={(r) => fix(open, r)} onClose={() => setOpen(null)} />
              )}
              <div className="row"><button type="button" className="pill sm" data-testid="wr-edit" onClick={() => setEditing(true)}>{t.t("wr.edit")}</button></div>
            </>
          ) : (
            <div className="field">
              <label htmlFor="wr-text">{t.t("wr.label")}</label>
              <textarea id="wr-text" data-testid="wr-text" className="wr-area" lang="en" spellCheck={false} placeholder={t.t("wr.placeholder")} value={text} onChange={(e) => edit(e.target.value)} />
            </div>
          )}
          <div className="wr-count" data-testid="wr-count" data-words={words}>
            <span>{t.t("wr.words", { n: words })} · {t.t("wr.goal", { a: lo, b: hi })}</span>
            <i className={words >= lo ? "is-ok" : ""} style={{ "--p": pct } as CSSProperties} aria-hidden="true" />
          </div>

          {asking && (
            <div className="wr-consent" role="alertdialog" aria-labelledby="wr-consent-t" data-testid="wr-consent">
              <p id="wr-consent-t">{t.t("wr.consent")}</p>
              <div className="row">
                <button type="button" className="pill is-primary" data-testid="wr-consent-yes" onClick={() => { setPrefs(savePrefs({ ltConsent: true })); setAsking(false); void run(true); }}>{t.t("wr.consent.yes")}</button>
                <button type="button" className="pill ghost" onClick={() => setAsking(false)}>{t.t("wr.consent.no")}</button>
              </div>
            </div>
          )}
          {wall && (
            <div className="wr-wall" role={wall.code === "signin" ? undefined : "alert"} data-testid="wr-wall" data-code={wall.code}>
              <p>{x(wall.code as ServerKey, { when: resetText(profile.uiLang, wall.resetAt) })}</p>
              <div className="row">
                {wall.code === "signin" && <a className="pill is-primary" href="#account" data-testid="wr-signin">{x("goSignin")}</a>}
                <button type="button" className={`pill${wall.code === "signin" ? "" : " is-primary"}`} data-testid="wr-to-lt" onClick={() => pick("languagetool")}>{x("goLt")}</button>
                {loadApiKey() ? <button type="button" className="pill" data-testid="wr-to-key" onClick={() => pick("claude")}>{x("goKey")}</button>
                  : <a className="link" href="#settings">{x("addKey")}</a>}
              </div>
            </div>
          )}
          {error && !isWall(error) && <p className="wr-error" role="alert" data-testid="wr-error">{t.t(`wr.err.${error.code as "http"}`)}</p>}
          {stale && !error && !wall && <p className="note">{t.t("wr.stale")}</p>}
          {!hasKey && <p className="note wr-warn">{t.t("wr.needKey")} <a className="link" href="#settings">{t.t("wr.toSettings")}</a></p>}
          <div className="row">
            <button type="button" className="pill is-primary" data-testid="wr-check" disabled={busy || !!wall || !hasKey || !text.trim()} aria-busy={busy} onClick={() => void run()}>
              {busy ? t.t("wr.checking") : t.t("wr.check")}
            </button>
            {free && !wall && left && <span className="note" data-testid="wr-left">{x("left", { n: left.left, of: left.limit })}</span>}
          </div>
        </section>

        {result && <Summary key={saved?.checkedAt} r={result} text={text} t={t} style={sec(1)}
          onUse={(c) => { setText(c); setWriting(todayKey, { text: c }); setEditing(true); }} onPhrases={() => addPhrases(result)} />}

        <section className="card wr-prov" style={sec(2)}>
          <span className="card-label" id="wr-prov-l">{t.t("wr.provider")}</span>
          <div className="seg-ctl fit" role="group" aria-labelledby="wr-prov-l" style={{ "--at": Math.max(0, providers.indexOf(prefs.provider)), "--n": providers.length } as CSSProperties}>
            {providers.map((p) => <button key={p} type="button" aria-pressed={prefs.provider === p} data-testid={`wr-prov-${p}`} onClick={() => pick(p)}>{pLabel(p)}</button>)}
          </div>
          <p className="note">{free ? x("hint") : t.t(prefs.provider === "claude" ? "wr.hint.claude" : "wr.hint.languagetool")}</p>
        </section>
      </div>
    </>
  );
}

type TT = ReturnType<typeof useApp>["t"];

function Marked({ text, issues, open, onOpen, label }: { text: string; issues: Issue[]; open: number | null; onOpen: (i: number) => void; label: (m: string) => string }) {
  const parts: React.ReactNode[] = [];
  let at = 0;
  issues.forEach((it, i) => {
    if (it.offset < at) return;
    if (it.offset > at) parts.push(text.slice(at, it.offset));
    const frag = text.slice(it.offset, it.offset + it.length);
    parts.push(
      <button key={i} type="button" className="wr-mark" data-cat={it.category} data-testid="wr-issue" aria-expanded={open === i} aria-label={label(frag)} onClick={() => onOpen(i)}>{frag}</button>,
    );
    at = it.offset + it.length;
  });
  parts.push(text.slice(at));
  return <>{parts}</>;
}

function IssueCard({ issue, text, t, onApply, onClose }: { issue: Issue; text: string; t: TT; onApply: (r: string) => void; onClose: () => void }) {
  const frag = text.slice(issue.offset, issue.offset + issue.length);
  return (
    <div className="wr-issue" data-cat={issue.category} data-testid="wr-issue-card">
      <div className="wr-issue-top"><span className="wr-cat">{t.t(`wr.cat.${issue.category}`)}</span><button type="button" className="link" onClick={onClose}>{t.t("wr.close")}</button></div>
      <p><del>{frag}</del></p>
      {issue.message && <p>{issue.message}</p>}
      <div className="row">
        {issue.replacements.length
          ? issue.replacements.slice(0, 3).map((r) => <button key={r} type="button" className="pill is-primary sm" data-testid="wr-apply" onClick={() => onApply(r)}>{r ? t.t("wr.apply", { x: r }) : t.t("wr.applyDelete")}</button>)
          : <span className="note">{t.t("wr.noFix")}</span>}
      </div>
    </div>
  );
}

function Summary({ r, text, t, style, onUse, onPhrases }: { r: CheckResult; text: string; t: TT; style: CSSProperties; onUse: (c: string) => void; onPhrases: () => void }) {
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const i of r.issues) c[i.category] = (c[i.category] ?? 0) + 1;
    return Object.entries(c);
  }, [r.issues]);
  const diff = useMemo(() => (r.corrected && r.corrected !== text ? diffWords(text, r.corrected) : null), [r.corrected, text]);
  return (
    <section className="card wr-sum" style={style} data-testid="wr-summary">
      <h2>{r.issues.length ? t.t("wr.found", { n: r.issues.length }) : t.t("wr.clean")}</h2>
      {counts.length > 0 && <div className="row">{counts.map(([c, n]) => <span key={c} className="wr-chip" data-cat={c}>{t.t(`wr.cat.${c as Issue["category"]}`)} · {n}</span>)}</div>}
      {r.levelEstimate && <p className="wr-level" data-testid="wr-level">{t.t("wr.level")}: <b>{r.levelEstimate}</b></p>}
      {r.explanation && <><h3>{t.t("wr.explain")}</h3><p>{r.explanation}</p></>}
      {diff && (
        <>
          <h3>{t.t("wr.corrected")}</h3>
          <p className="wr-diff" data-testid="wr-diff">
            {diff.map((d, i) => d.type === "same" ? <span key={i}>{d.text}</span>
              : d.type === "del" ? <del key={i} aria-label={t.t("wr.del")}>{d.text}</del> : <ins key={i} aria-label={t.t("wr.add")}>{d.text}</ins>)}
          </p>
          <div className="row"><button type="button" className="pill sm" data-testid="wr-use" onClick={() => onUse(r.corrected!)}>{t.t("wr.useCorrected")}</button></div>
        </>
      )}
      {r.phrases && r.phrases.length > 0 && (
        <>
          <h3>{t.t("wr.phrases")}</h3>
          <ul className="wr-phrases">{r.phrases.map((p) => <li key={p} lang="en">{p}</li>)}</ul>
          <div className="row"><button type="button" className="pill" data-testid="wr-add-phrases" onClick={onPhrases}>{t.t("wr.addPhrases")}</button></div>
        </>
      )}
    </section>
  );
}
