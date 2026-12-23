// #talk: a conversation in English with an AI partner (P3-1), a lazy chunk with its own texts and styles.
// The route line carries the conversation: the partner speaks on the left track, the learner on the right
// one, and the line crosses over with every turn. While the partner thinks, the line itself waves.
// #talk/<activity id> opens it from a task of the day, which is marked when the conversation is reviewed.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { useApp } from "../state/context";
import { useRawHash } from "../state/useHashView";
import { useSyncStatus } from "../sync/status";
import { saveApiKey } from "../writing/config";
import { canSpeak, unlockSpeech, useSpeaker } from "../components/speech";
import { announce } from "../components/announce";
import { reducedMotion, vibrate } from "../components/motion";
import Icon from "../components/Icon";
import { norm } from "../srs";
import { hasOwnKey, hasSession, serverOn } from "./access";
import { partner, quota, TalkError, type Quota, type TalkErrorCode } from "./api";
import {
  answers, ENOUGH, finish, hear, loadTalk, loadTalkPrefs, MAX_ANSWER, MAX_TURNS, newTalk, phase, say, saveTalk, saveTalkPrefs, SCENES,
  statsOf, unsay, type Scene, type Setup, type Talk, type Via,
} from "./session";
import { talkT, whenText, type TalkKey, type TalkT } from "./strings";
import { canListen, listen } from "./voice";
import "./talk.css";

/** Which scene a task of the day starts with; the learner can still pick another. */
const TASK_SCENE: Record<string, Scene> = { "speak-roleplay": "cafe", "speak-interview": "interview", "speak-travel-situations": "hotel" };
const at = (i: number) => ({ "--i": i }) as CSSProperties;
interface Trouble { code: TalkErrorCode; resetAt?: string }
const trouble = (e: unknown): Trouble => (e instanceof TalkError ? { code: e.code, resetAt: e.resetAt } : { code: "busy" });

export default function TalkView() {
  const app = useApp();
  const { profile, content, todayKey, plan, history } = app;
  const t = useMemo(() => talkT(profile.uiLang), [profile.uiLang]);
  const sync = useSyncStatus().state;
  const task = /^[\w-]{1,80}$/.exec(useRawHash().split("/")[1] ?? "")?.[0];

  const [talk, setTalk] = useState<Talk | null>(loadTalk);
  // a finished conversation is kept to be read again, but the screen opens at the start
  const [open, setOpen] = useState(() => !!talk && phase(talk) !== "done");
  const [err, setErr] = useState<Trouble | null>(null);
  const [busy, setBusy] = useState(false);
  const [back, setBack] = useState("");
  const [keyed, setKeyed] = useState(hasOwnKey);
  const signed = sync !== "off" || hasSession();
  const free = serverOn();
  const [via, setVia] = useState<Via>(() => (free && (hasSession() || !hasOwnKey()) ? "server" : "key"));
  const [left, setLeft] = useState<Quota | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => { if (!open || !talk?.lines.length) scrollTo({ top: 0 }); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const keep = useCallback((x: Talk | null) => { setTalk(x); saveTalk(x); }, []);
  const speaker = useSpeaker(app.deck.prefs.voice, app.deck.prefs.slow);

  const canServer = free && signed;
  useEffect(() => {
    if (open || via !== "server" || !canServer) return;
    const c = new AbortController();
    quota({ signal: c.signal }).then(
      (q) => { setLeft(q); setErr(q.left > 0 ? null : { code: q.full ? "full" : "daily", resetAt: q.resetAt }); },
      (e) => { if (!c.signal.aborted) setErr(trouble(e)); },
    );
    return () => c.abort();
  }, [open, via, canServer]);

  /** Asks for whatever the conversation is waiting for: the next line or the review. */
  const go = useCallback(async (x: Talk) => {
    const p = phase(x);
    if (p === "answer" || p === "done") return;
    abort.current?.abort();
    const c = (abort.current = new AbortController());
    setBusy(true); setErr(null);
    try {
      const who = partner(x.via, c.signal);
      if (p === "review") {
        const review = await who.review(x);
        if (c.signal.aborted) return;
        let next: Talk = { ...x, review };
        const s = statsOf(next);
        if (s) app.addTalk(todayKey, s);
        next = mark(next);
        keep(next);
        vibrate(12);
        announce(t("r.title"));
      } else {
        const next = hear(x, await who.reply(x));
        if (c.signal.aborted) return;
        keep(next);
        if (loadTalkPrefs().aloud && canSpeak()) speaker.say(next.lines.at(-1)!.text);
      }
    } catch (e) {
      if (c.signal.aborted) return;
      const f = trouble(e);
      if (f.code === "over") keep(finish(x));
      // the conversation could not even begin: the start screen says why and what to do
      if (p === "opening" && !["offline", "network", "busy", "refused"].includes(f.code)) { keep(null); setOpen(false); }
      setErr(f);
    } finally {
      if (abort.current === c) setBusy(false);
    }
  }, [app, keep, speaker, t, todayKey]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Marks the speaking task this conversation stands for: the one it was opened from, else the first open one of today. */
  function mark(x: Talk): Talk {
    if (x.marked || answers(x) < ENOUGH) return x;
    const items = plan(todayKey).items.map((i) => content.activities.find((a) => a.id === i.activityId)).filter((a) => a?.kind === "speak");
    const a = items.find((i) => i!.id === x.task) ?? (x.task ? undefined : items.find((i) => !history[todayKey]?.done[i!.id]));
    if (!a || history[todayKey]?.done[a.id]) return x;
    app.toggle(todayKey, a.id, true);
    return { ...x, marked: app.t.l(a.title) };
  }

  const topic = content.topics.find((x) => x.id === plan(todayKey).topicId);
  const begin = (scene: Scene) => {
    if (loadTalkPrefs().aloud) unlockSpeech();
    const setup: Setup = { level: profile.level, lang: profile.uiLang, scene, ...(scene === "topic" && topic ? { topic: topic.id, topicTitle: topic.title.en } : {}) };
    const x = newTalk(setup, via, todayKey, task);
    keep(x); setOpen(true); setBack("");
    void go(x);
  };
  const answer = (text: string) => {
    if (!talk) return;
    const x = say(talk, text);
    if (x === talk) return;
    if (loadTalkPrefs().aloud) unlockSpeech();
    vibrate(); setBack(""); keep(x);
    void go(x);
  };
  const leave = () => { abort.current?.abort(); setBusy(false); keep(null); setOpen(false); setErr(null); };
  const end = () => { if (!talk) return; const x = finish(talk); keep(x); void go(x); };
  const plain = () => { if (!talk) return; const x = mark(talk); if (x.marked) app.notify(t("r.marked", { x: x.marked })); leave(); };
  const withKey = () => {
    setKeyed(true); setVia("key"); setErr(null);
    // a conversation that got stuck on the server goes on with the learner's key
    if (open && talk && phase(talk) !== "done") { const x: Talk = { ...talk, via: "key" }; keep(x); void go(x); }
  };

  const name = (x: Talk) => (x.scene === "topic" && x.topic ? app.t.l(content.topics.find((c) => c.id === x.topic)?.title ?? { ru: "", uk: "", en: x.topicTitle ?? "" }) : t(`s.${x.scene}`));
  const fix = err && <Fix t={t} lang={profile.uiLang} err={err} keyed={keyed} via={open && talk ? talk.via : via} onKey={withKey}
    onRetry={open && talk ? () => void go(talk) : undefined}
    onRewrite={open && talk && phase(talk) === "reply" ? () => { const [x, s] = unsay(talk); keep(x); setBack(s); setErr(null); } : undefined}
    onNew={open ? leave : undefined}
    onSkip={open && talk && phase(talk) === "review" ? plain : undefined} />;

  if (open && talk?.review) return <ReviewScreen t={t} talk={talk} name={name(talk)} onNew={() => setOpen(false)} onDelete={() => { leave(); app.notify(t("r.deleted")); }} />;
  if (open && talk) {
    return (
      <Stage key={talk.day + talk.scene} t={t} talk={talk} name={name(talk)} busy={busy} draft={back} speaker={speaker} trouble={fix}
        onSay={answer} onEnd={end} onLeave={leave} onReview={() => void go(talk)} />
    );
  }

  const ready = via === "key" ? keyed : canServer;
  const blocked = !ready || (!!err && err.code !== "network" && err.code !== "busy" && err.code !== "offline");
  const first = task ? TASK_SCENE[task] ?? "topic" : "topic";
  const scenes = [first, ...SCENES.filter((s) => s !== first)];
  return (
    <div className="tk" data-testid="talk-start">
      <Head t={t} title={t("title")} sub={t("lead", { level: profile.level, n: MAX_TURNS })} />
      {!ready && <Gate t={t} free={free} onKey={withKey} />}
      {ready && fix}
      <section className="tk-pick" aria-labelledby="tk-pick-h">
        <h2 id="tk-pick-h" className="card-label">{t("pick")}</h2>
        <ol className="tk-stops">
          {scenes.map((s, i) => (
            <li key={s} style={at(i)}>
              <button type="button" className={i ? "" : "is-first-stop"} disabled={blocked} data-testid={`talk-scene-${s}`} onClick={() => begin(s)}>
                <i aria-hidden="true" />
                <span><b>{s === "topic" && topic ? app.t.l(topic.title) : t(`s.${s}`)}</b><small>{s === "topic" && topic ? `${t("s.topic")}. ${t("d.topic")}` : t(`d.${s}`)}</small></span>
                <Icon name="right" />
              </button>
            </li>
          ))}
        </ol>
      </section>
      <div className="tk-foot">
        {ready && via === "server" && left && left.left > 0 && <p className="tk-left" data-testid="talk-left"><Dots n={left.left} of={left.limit} />{t("left", { n: left.left, of: left.limit })}</p>}
        {ready && via === "key" && (
          <p className="tk-left" data-testid="talk-own">{t("ownKey")}{canServer && <button type="button" className="link" onClick={() => { setVia("server"); setErr(null); }}>{t("useServer")}</button>}</p>
        )}
        {canSpeak() && <Aloud t={t} />}
        {talk?.review && <button type="button" className="pill" data-testid="talk-last" onClick={() => setOpen(true)}>{t("lastReview")}<Icon name="right" /></button>}
        <p className="tk-about">{t("about")} <a href="#privacy">{t("more")}</a></p>
      </div>
    </div>
  );
}

function Head({ t, title, sub, children, onBack }: { t: TalkT; title: string; sub?: string; children?: ReactNode; onBack?: () => void }) {
  return (
    <div className="screen-head tk-head">
      <div>
        {onBack ? <button type="button" className="link st-back" onClick={onBack}><Icon name="left" />{t("back")}</button> : <a className="link st-back" href="#today"><Icon name="left" />{t("back")}</a>}
        <h1 className="h1">{title}</h1>
        {sub && <p className="sub">{sub}</p>}
      </div>
      {children}
    </div>
  );
}

const Dots = ({ n, of }: { n: number; of: number }) => (of <= 6 ? <span className="tk-dots" aria-hidden="true">{Array.from({ length: of }, (_, i) => <i key={i} className={i < n ? "on" : ""} />)}</span> : null);

function Aloud({ t }: { t: TalkT }) {
  const [on, setOn] = useState(() => loadTalkPrefs().aloud);
  return (
    <button type="button" role="switch" aria-checked={on} className="switch" data-testid="talk-aloud" onClick={() => setOn(saveTalkPrefs({ aloud: !on }).aloud)}>
      <span>{t("aloud")}<small className="switch-hint">{t(on ? "aloudOnHint" : "aloudHint")}</small></span><i aria-hidden="true" />
    </button>
  );
}

// ---------- no way to talk yet, and what went wrong ----------

function KeyForm({ t, onKey }: { t: TalkT; onKey(): void }) {
  const [draft, setDraft] = useState("");
  const submit = (e: FormEvent) => { e.preventDefault(); if (!draft.trim()) return; saveApiKey(draft); setDraft(""); onKey(); };
  return (
    <form className="tk-key" onSubmit={submit} data-testid="talk-key-form">
      <h3>{t("k.title")}</h3>
      <p>{t("k.text")}</p>
      <label htmlFor="tk-key">{t("k.label")}</label>
      <div className="tk-key-row">
        <input id="tk-key" data-testid="talk-key" type="password" autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder="sk-ant-…" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <button type="submit" className="pill" data-testid="talk-key-save" disabled={!draft.trim()}>{t("k.save")}</button>
      </div>
      <a className="tk-out" href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">{t("k.get")}<Icon name="out" /></a>
    </form>
  );
}

function Gate({ t, free, onKey }: { t: TalkT; free: boolean; onKey(): void }) {
  return (
    <section className="card tk-gate" data-testid="talk-gate" data-free={free}>
      <h2>{t(free ? "g.signTitle" : "g.keyTitle")}</h2>
      <p>{t(free ? "g.sign" : "g.key")}</p>
      {free && <a className="pill is-primary" href="#account" data-testid="talk-signin">{t("signIn")}</a>}
      <KeyForm t={t} onKey={onKey} />
    </section>
  );
}

function Fix({ t, lang, err, keyed, via, onKey, onRetry, onRewrite, onNew, onSkip }: {
  t: TalkT; lang: "ru" | "uk" | "en"; err: Trouble; keyed: boolean; via: Via;
  onKey(): void; onRetry?: () => void; onRewrite?: () => void; onNew?: () => void; onSkip?: () => void;
}) {
  const c = err.code;
  // back online: the learner need not press anything
  // (one lasting listener: a re-render during the event itself would drop a listener that changes every time)
  const retry = useRef(onRetry);
  useEffect(() => { retry.current = onRetry; });
  useEffect(() => {
    if (c !== "offline") return;
    const on = () => retry.current?.();
    addEventListener("online", on);
    return () => removeEventListener("online", on);
  }, [c]);
  const again = (c === "refused" && !onRewrite) || c === "offline" || c === "network" || c === "busy" || c === "over" || c === "credit";
  const byKey = via === "server" ? c === "daily" || c === "full" || c === "setup" || c === "gone" || c === "auth" : c === "key";
  return (
    <div className="tk-fix" role="alert" data-testid="talk-error" data-code={c}>
      <p>{t(`e.${c}` as TalkKey, { when: whenText(t, lang, err.resetAt) })}</p>
      <div className="row">
        {again && onRetry && <button type="button" className="pill is-primary" data-testid="talk-retry" onClick={onRetry}>{t(c === "over" ? "toReview" : "retry")}</button>}
        {c === "auth" && <a className="pill is-primary" href="#account">{t("signIn")}</a>}
        {(c === "refused" || c === "tooLong" || c === "network" || c === "busy") && onRewrite && <button type="button" className={`pill${c === "refused" || c === "tooLong" ? " is-primary" : ""}`} data-testid="talk-rewrite" onClick={onRewrite}>{t("rewrite")}</button>}
        {byKey && via === "server" && keyed && <button type="button" className="pill is-primary" data-testid="talk-use-key" onClick={onKey}>{t("useKey")}</button>}
        {onSkip && <button type="button" className="pill" data-testid="talk-skip" onClick={onSkip}>{t("noReview")}</button>}
        {!onSkip && onNew && !["offline", "network", "busy"].includes(c) && c !== "refused" && <button type="button" className="pill" onClick={onNew}>{t("again")}</button>}
      </div>
      {byKey && (via === "key" || !keyed) && <KeyForm t={t} onKey={onKey} />}
    </div>
  );
}

// ---------- the conversation ----------

/** Where the line crosses from one track to the other. Stretched to the width of the column. */
function Cross({ to }: { to: "ai" | "me" }) {
  return (
    <span className="tk-cross" aria-hidden="true">
      <svg viewBox="0 0 100 40" preserveAspectRatio="none"><path d={to === "me" ? "M0 0C0 26 100 14 100 40" : "M100 0C100 26 0 14 0 40"} vectorEffect="non-scaling-stroke" /></svg>
    </span>
  );
}
/** The line waves while the partner thinks: two periods of a sine, moved by one. */
const Wave = () => (
  <span className="tk-wave" aria-hidden="true"><svg viewBox="0 0 160 24"><path d="M0 12q10-16 20 0t20 0 20 0 20 0 20 0 20 0 20 0 20 0" /></svg></span>
);

/** A new line of the partner comes in word by word; the whole of it within 700 ms. */
function Words({ text }: { text: string }) {
  const words = text.split(" ");
  const step = Math.min(45, 700 / words.length);
  return <>{words.map((w, i) => <span key={i} style={{ "--d": `${Math.round(i * step)}ms` } as CSSProperties}>{w}{i < words.length - 1 ? " " : ""}</span>)}</>;
}

function Lines({ t, talk, speaker, live }: { t: TalkT; talk: Talk; speaker?: ReturnType<typeof useSpeaker>; live: boolean }) {
  // lines that were already here when the screen opened don't come in again
  const [had] = useState(talk.lines.length);
  const lastAi = talk.lines.length - (talk.lines.at(-1)?.who === "ai" ? 1 : 2);
  return (
    <>
      {talk.lines.map((l, i) => (
        <li key={i} className={`tk-line is-${l.who}${live && i === lastAi ? " is-now" : ""}${i >= had ? " is-new" : ""}`} data-testid={`talk-${l.who}`}>
          {i > 0 && <Cross to={l.who} />}
          <div className="tk-say">
            <span className="sr">{t(l.who === "ai" ? "partner" : "you")}: </span>
            <p lang="en">{l.who === "ai" && i >= had ? <Words text={l.text} /> : l.text}</p>
            {speaker && l.who === "ai" && canSpeak() && (
              <button type="button" className={`icon-btn sm tk-sound${speaker.speaking === l.text ? " is-on" : ""}`} aria-pressed={speaker.speaking === l.text} aria-label={t("listen", { x: l.text })} onClick={() => speaker.say(l.text)}><Icon name="sound" /></button>
            )}
          </div>
        </li>
      ))}
    </>
  );
}

/** To the end of the page; a card taller than the screen (the own-key form on a small phone) is shown from its beginning. */
function toEnd(root: HTMLElement | null, now = false) {
  const foot = root?.querySelector<HTMLElement>(".tk-foot-stage");
  if (!root || !foot) return;
  const bar = root.querySelector<HTMLElement>(".tk-bar")?.offsetHeight ?? 0;
  const tall = foot.offsetHeight > innerHeight - bar - 76; // 76: the tabs
  foot.classList.toggle("is-tall", tall);
  const top = tall ? scrollY + foot.getBoundingClientRect().top - bar : document.documentElement.scrollHeight;
  scrollTo({ top, behavior: now || reducedMotion() ? "auto" : "smooth" });
}

function Stage({ t, talk, name, busy, draft, speaker, trouble: fix, onSay, onEnd, onLeave, onReview }: {
  t: TalkT; talk: Talk; name: string; busy: boolean; draft: string; speaker: ReturnType<typeof useSpeaker>; trouble: ReactNode;
  onSay(text: string): void; onEnd(): void; onLeave(): void; onReview(): void;
}) {
  const p = phase(talk);
  const n = answers(talk);
  const root = useRef<HTMLDivElement>(null);
  // iPhone: the keyboard lies over the page and does not make it shorter (interactive-widget is not supported),
  // so the input is lifted above it by hand. Where the page itself shrinks (Android), the lift is 0.
  useEffect(() => {
    const vv = globalThis.visualViewport;
    if (!vv) return;
    let open = false;
    const on = () => {
      const covered = innerHeight - vv.height - vv.offsetTop;
      const kb = vv.scale < 1.05 && innerHeight - vv.height > 120; // not a pinch, not the address bar
      const lift = kb ? Math.max(0, Math.round(covered)) : 0;
      root.current?.style.setProperty("--kb", `${lift}px`);
      if (lift && !open) toEnd(root.current, true);
      open = !!lift;
      root.current?.style.setProperty("--vt", `${kb ? Math.max(0, Math.round(vv.offsetTop)) : 0}px`);
    };
    on();
    vv.addEventListener("resize", on);
    vv.addEventListener("scroll", on);
    return () => { vv.removeEventListener("resize", on); vv.removeEventListener("scroll", on); };
  }, []);
  // the newest line stays in view: whatever makes the page taller (a line, the hints, an error) scrolls it to its end
  useEffect(() => {
    if (!root.current || typeof ResizeObserver === "undefined") return;
    let was = root.current.offsetHeight;
    const o = new ResizeObserver(() => {
      const h = root.current?.offsetHeight ?? 0;
      if (h > was) toEnd(root.current);
      was = h;
    });
    o.observe(root.current);
    return () => o.disconnect();
  }, []);
  // reopened: straight to the last line
  useEffect(() => { if (talk.lines.length > 1) scrollTo({ top: document.documentElement.scrollHeight }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // reloaded in the middle of a turn: the question is still open, ask again
  useEffect(() => { if (!busy && !fix && (p === "opening" || p === "reply")) onReview(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="tk is-stage" ref={root} data-testid="talk-stage" data-phase={p} data-answers={n}>
      <div className="tk-bar">
        <div className="tk-bar-top">
          <h1>{name}</h1>
          <button type="button" className="pill sm" data-testid="talk-finish" disabled={(busy && n > 0) || p === "review"} onClick={n ? onEnd : onLeave}>{t(n ? "finish" : "leave")}</button>
        </div>
        <div className="tk-prog" role="progressbar" aria-valuemin={0} aria-valuemax={MAX_TURNS} aria-valuenow={n} aria-label={t("progress", { n, of: MAX_TURNS })} style={{ "--p": n / MAX_TURNS } as CSSProperties}>
          {Array.from({ length: MAX_TURNS }, (_, i) => <i key={i} className={i < n ? "on" : i === n ? "at" : ""} />)}
        </div>
      </div>
      <ol className="tk-lines" role="log" aria-label={t("log")} aria-live="polite">
        <Lines t={t} talk={talk} speaker={speaker} live />
        {busy && p !== "review" && (
          <li className="tk-line is-ai is-wait" data-testid="talk-wait">
            {talk.lines.length > 0 && <Cross to="ai" />}
            <div className="tk-say"><Wave /><span className="sr">{t(p === "opening" ? "opening" : "thinking")}</span></div>
          </li>
        )}
      </ol>
      <div className="tk-foot-stage">
        {fix}
        {!fix && p === "answer" && <Composer key={draft} t={t} hints={talk.hints} draft={draft} onSay={onSay} />}
        {!fix && p === "review" && (
          <div className="tk-end" data-testid="talk-ended">
            {busy ? <><Wave /><p>{t("reviewing")}</p></> : <><p>{t("ended")}</p><button type="button" className="pill is-primary big" data-testid="talk-review" onClick={onReview}>{t("toReview")}<Icon name="right" /></button></>}
          </div>
        )}
      </div>
    </div>
  );
}

function Composer({ t, hints, draft, onSay }: { t: TalkT; hints: string[]; draft: string; onSay(text: string): void }) {
  const [text, setText] = useState(draft);
  const [help, setHelp] = useState(false);
  const [ask, setAsk] = useState(false);
  const [on, setOn] = useState(false);
  const [micErr, setMicErr] = useState<TalkKey | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const rec = useRef<ReturnType<typeof listen> | null>(null);
  useEffect(() => () => rec.current?.abort(), []);
  // a mouse is there: so is a keyboard, start typing at once. On a phone the keyboard would cover the question
  useEffect(() => { if (draft || matchMedia?.("(hover: hover) and (pointer: fine)").matches) box.current?.focus({ preventScroll: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (e?: FormEvent) => { e?.preventDefault(); if (!text.trim()) return; rec.current?.abort(); onSay(text); };
  const key = (e: KeyboardEvent) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e); };
  const start = () => {
    setAsk(false); setMicErr(null); setOn(true);
    // the partner must not be heard as the learner
    if (canSpeak()) speechSynthesis.cancel();
    const before = text.trim();
    rec.current = listen("en-US", {
      text: (x) => setText(`${before ? `${before} ` : ""}${x}`.slice(0, MAX_ANSWER)),
      end: (e) => { setOn(false); rec.current = null; if (e) setMicErr(`mic.${e}`); else box.current?.focus({ preventScroll: true }); },
    });
  };
  const mic = () => { if (on) rec.current?.stop(); else if (loadTalkPrefs().mic) start(); else setAsk(true); };
  const near = text.length > MAX_ANSWER - 100;
  return (
    <form className="tk-form" onSubmit={submit}>
      {hints.length > 0 && !text && (help
        ? <div className="tk-hints" data-testid="talk-hints">{hints.map((h, i) => (
          <button key={h} type="button" className="pill sm" lang="en" style={at(i)} aria-label={t("hintUse", { x: h })}
            onClick={() => { setText(h.replace(/\s*(\.{2,}|…)\s*$/, " ")); box.current?.focus(); }}>{h}</button>))}</div>
        : <button type="button" className="link tk-help" data-testid="talk-help" onClick={() => setHelp(true)}>{t("hint")}</button>)}
      {ask && (
        <div className="tk-ask" role="alertdialog" aria-labelledby="tk-ask-t" data-testid="talk-mic-ask">
          <p id="tk-ask-t">{t("micAsk")}</p>
          <div className="row">
            <button type="button" className="pill is-primary" data-testid="talk-mic-yes" onClick={() => { saveTalkPrefs({ mic: true }); start(); }}>{t("micYes")}</button>
            <button type="button" className="pill ghost" onClick={() => setAsk(false)}>{t("micNo")}</button>
          </div>
        </div>
      )}
      {micErr && <p className="tk-mic-err" role="alert">{t(micErr)}</p>}
      <div className={`tk-input${on ? " is-on" : ""}`}>
        <label className="sr" htmlFor="tk-text">{t("input")}</label>
        <div className="tk-grow" data-text={`${text} `}>
          <textarea id="tk-text" ref={box} data-testid="talk-input" lang="en" rows={1} maxLength={MAX_ANSWER} enterKeyHint="send" placeholder={on ? t("micOn") : t("placeholder")} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={key} />
        </div>
        {canListen() && (
          <button type="button" className="tk-btn tk-mic" data-testid="talk-mic" aria-pressed={on} aria-label={t(on ? "micStop" : "mic")} onClick={mic}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="3.5" width="6" height="11" rx="3" fill={on ? "currentColor" : "none"} /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" /></g></svg>
          </button>
        )}
        <button type="submit" className="tk-btn tk-send" data-testid="talk-send" disabled={!text.trim()} aria-label={t("send")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5.5M6 11l6-6 6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </div>
      {near && <span className="tk-count" aria-hidden="true">{MAX_ANSWER - text.length}</span>}
    </form>
  );
}

// ---------- the review ----------

function ReviewScreen({ t, talk, name, onNew, onDelete }: { t: TalkT; talk: Talk; name: string; onNew(): void; onDelete(): void }) {
  const { cards, deck } = useApp();
  const r = talk.review!;
  const have = useMemo(() => new Set(deck.cards.map((c) => norm(c.front))), [deck.cards]);
  const add = (ps: typeof r.phrases) => { vibrate(); cards.addMany(ps.map((p) => ({ front: p.en, back: p.tr, tags: ["talk"] }))); };
  const fresh = r.phrases.filter((p) => !have.has(norm(p.en)));
  useEffect(() => { scrollTo({ top: 0 }); }, []);
  return (
    <div className="tk is-review" data-testid="talk-done">
      <Head t={t} title={t("r.title")} sub={t("r.sub", { x: name, n: answers(talk) })} onBack={onNew} />
      {talk.marked && <p className="tk-marked" data-testid="talk-marked" style={at(0)}><i aria-hidden="true"><Icon name="check" /></i>{t("r.marked", { x: talk.marked })}</p>}
      <div className="tk-cols">
        <div className="tk-col">
          {r.good && <section className="tk-good" style={at(1)} data-testid="talk-good"><h2>{t("r.good")}</h2><p>{r.good}</p></section>}
          <section className="tk-fixes" aria-labelledby="tk-fixes-h">
            <h2 id="tk-fixes-h">{t(r.fixes.length ? "r.fixes" : "r.clean")}</h2>
            {r.fixes.length > 0 && (
              <ol>
                {r.fixes.map((f, i) => (
                  <li key={i} style={at(i + 2)} data-testid="talk-fix">
                    <span className="tk-cat">{t(`c.${f.category}`)}</span>
                    <p className="tk-said" lang="en"><span className="sr">{t("r.said")}: </span><del>{f.said}</del></p>
                    <p className="tk-better" lang="en"><span className="sr">{t("r.better")}: </span>{f.better}</p>
                    {f.why && <p className="tk-why">{f.why}</p>}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
        <div className="tk-col">
          {r.phrases.length > 0 && (
            <section className="card tk-phrases" style={at(4)}>
              <h2>{t("r.phrases")}</h2>
              <p className="note">{t("r.phrasesHint")}</p>
              <ul>
                {r.phrases.map((p) => {
                  const on = have.has(norm(p.en));
                  return (
                    <li key={p.en}>
                      <button type="button" className={on ? "is-in" : ""} data-testid="talk-phrase" aria-pressed={on} aria-label={t(on ? "r.added" : "r.add", { x: p.en })} disabled={on} onClick={() => add([p])}>
                        <i aria-hidden="true"><Icon name={on ? "check" : "plus"} /></i><span><b lang="en">{p.en}</b><small>{p.tr}</small></span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {fresh.length > 1 && <button type="button" className="pill" data-testid="talk-add-all" onClick={() => add(fresh)}><Icon name="plus" />{t("r.addAll")}</button>}
            </section>
          )}
          <p className="tk-about">{t("r.stats")}</p>
        </div>
      </div>
      <div className="row tk-next">
        <a className="pill is-primary" href="#today" data-testid="talk-today">{t("r.today")}</a>
        <button type="button" className="pill" data-testid="talk-new" onClick={onNew}>{t("r.new")}</button>
      </div>
      <details className="tk-all"><summary>{t("r.text")}</summary>
        <ol className="tk-lines is-old"><Lines t={t} talk={talk} live={false} /></ol>
        <button type="button" className="link" data-testid="talk-delete" onClick={onDelete}>{t("r.delete")}</button>
      </details>
    </div>
  );
}
