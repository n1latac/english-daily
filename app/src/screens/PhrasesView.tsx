// «Фразы» (P2-3): today's cards with a flip and swipes, the list of all phrases, Anki export.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { useApp } from "../state/context";
import { dueLabel, firstLetters, gradeLabels, markReviewDone } from "../state/phrases";
import { buildQueue, csvFileName, nextDue, norm, queueInfo, splitStarter, starterEntries, toAnkiCsv, type Card, type Grade, type StarterSets } from "../srs";
import { loadPhrases } from "../content";
import { addDays } from "../engine";
import Icon from "../components/Icon";
import Bar from "../components/Bar";
import { canSpeak, useSpeaker } from "../components/speech";
import { EASE, play, reducedMotion, vibrate } from "../components/motion";
import "../styles/phrases.css";

type Tab = "review" | "all";

/** A mouse and a keyboard (hover + fine pointer): the hints speak of keys, not swipes. */
function useKeyboardDevice(): boolean {
  const q = "(hover: hover) and (pointer: fine)";
  const [on, setOn] = useState(() => typeof matchMedia === "function" && matchMedia(q).matches);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const m = matchMedia(q);
    const h = () => setOn(m.matches);
    h();
    m.addEventListener("change", h);
    return () => m.removeEventListener("change", h);
  }, []);
  return on;
}

export default function PhrasesView() {
  const { t, deck, todayKey } = useApp();
  const [tab, setTab] = useState<Tab>("review");
  const info = queueInfo(deck, todayKey);
  return (
    <div className="phrases">
      <div className="screen-head">
        <div>
          <h1 className="h1">{t.t("tab.phrases")}</h1>
          {deck.cards.length > 0 && <p className="sub">{t.t("ph.sub", { n: info.total, total: deck.cards.length })}</p>}
        </div>
        <div className="seg-ctl" style={{ "--at": tab === "review" ? 0 : 1, "--n": 2 } as CSSProperties}>
          <button type="button" aria-pressed={tab === "review"} onClick={() => setTab("review")}>{t.t("ph.review")}</button>
          <button type="button" aria-pressed={tab === "all"} onClick={() => setTab("all")}>{t.t("ph.all")}</button>
        </div>
      </div>
      {tab === "review" ? <Review /> : <PhraseList />}
    </div>
  );
}

// ---------- review session ----------

function Review() {
  const app = useApp();
  const { t, deck, todayKey, cards } = app;
  // the session is a snapshot of today's queue; "again" puts a card back three places later
  const [queue, setQueue] = useState<string[]>(() => buildQueue(deck, todayKey).map((c) => c.id));
  const [done, setDone] = useState(0);
  const [turn, setTurn] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => { setQueue(buildQueue(deck, todayKey).map((c) => c.id)); setDone(0); }, [todayKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const byId = useMemo(() => new Map(deck.cards.map((c) => [c.id, c])), [deck.cards]);
  const live = queue.filter((id) => byId.has(id));
  const card = live.length ? byId.get(live[0])! : null;
  const { prefs } = deck;
  const say = prefs.mode === "say";
  const speaker = useSpeaker(prefs.voice, prefs.slow);
  const keys = useKeyboardDevice();

  // another mode shows another front: the card goes back to its front side, nothing is answered
  const modeRef = useRef(prefs.mode);
  useEffect(() => {
    if (modeRef.current === prefs.mode) return;
    modeRef.current = prefs.mode;
    if (canSpeak()) speechSynthesis.cancel();
    setFlipped(false);
    setLeaving(false);
  }, [prefs.mode]);

  const grade = (g: Grade) => {
    if (!card) return;
    cards.answer(card.id, g);
    const rest = live.slice(1);
    const next = g === 1 ? [...rest.slice(0, 3), card.id, ...rest.slice(3)] : rest;
    setQueue(next);
    if (g > 1) setDone((n) => n + 1);
    setFlipped(false);
    setLeaving(false);
    setTurn((n) => n + 1);
    if (!next.length && markReviewDone(app)) app.notify(t.t("ph.marked"));
  };

  const flip = () => {
    if (!card || flipped) return;
    setFlipped(true);
    // say-aloud: if the learner asked for it, the right phrase sounds by itself to compare
    if (say && prefs.autoSpeak && canSpeak()) speaker.say(card.front);
  };

  // keyboard: space flips, 1–4 or ← → answer
  const keyRef = useRef({ flip, grade, flipped, leaving });
  keyRef.current = { flip, grade, flipped, leaving };
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const el = e.target as Element;
      if (el.closest?.("input,textarea,select,[contenteditable]") || e.metaKey || e.ctrlKey || e.altKey) return;
      // space/enter on a focused button or link press it, as usual
      if ((e.key === " " || e.key === "Enter") && el.closest?.("button,a,summary")) return;
      const k = keyRef.current;
      if (k.leaving) return;
      if (!k.flipped && (e.key === " " || e.key === "Enter")) { e.preventDefault(); k.flip(); return; }
      if (!k.flipped) return;
      const g = ({ "1": 1, "2": 2, "3": 3, "4": 4, ArrowLeft: 1, ArrowRight: 3 } as Record<string, Grade>)[e.key];
      if (g) { e.preventDefault(); k.grade(g); }
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, []);

  if (!deck.cards.length) return <EmptyDeck />;
  if (!card) return <AllDone reviewed={done} onMore={() => { setQueue(buildQueue(deck, todayKey).map((c) => c.id)); setTurn((n) => n + 1); }} />;

  const total = done + live.length;
  const labels = gradeLabels(t, card);
  const frontText = say ? card.back || firstLetters(card.front) : card.front;
  return (
    <div className="review">
      <div className="review-progress">
        <Bar value={total ? done / total : 0} label={t.t("ph.progress", { n: done, total })} />
        <span aria-hidden="true">{t.t("ph.progress", { n: done, total })}</span>
      </div>
      <FlipCard key={`${card.id}-${turn}`} card={card} flipped={flipped} say={say} frontText={frontText} depth={Math.min(2, live.length - 1)}
        onFlip={flip} onSwipe={(g) => grade(g)} onLeave={setLeaving} speaker={speaker} />
      <div className="review-actions">
        {!flipped ? (
          <button type="button" className="pill is-primary big" data-testid="card-show" onClick={flip}>{t.t(say ? "ph.said" : "ph.show")}</button>
        ) : (
          <>
            <p className="ask" id="ph-ask">{t.t("ph.howEasy")}</p>
            <div className="grades" role="group" aria-labelledby="ph-ask">
              {labels.map((l) => (
                <button key={l.grade} type="button" className={`grade g${l.grade}`} data-testid={`grade-${l.grade}`} aria-label={l.aria}
                  onClick={() => { vibrate(); grade(l.grade); }} disabled={leaving}>
                  {keys && <kbd aria-hidden="true">{l.grade}</kbd>}
                  <b>{l.label}</b><small aria-hidden="true"><span className="f">{l.ivl}</span><span className="s">{l.short}</span></small>
                </button>
              ))}
            </div>
          </>
        )}
        <p className="hint" data-testid="review-hint">{t.t(keys ? (flipped ? "ph.keyGrade" : "ph.keyFlip") : flipped ? "ph.swipeHint" : "ph.tapFlip")}</p>
      </div>
      <ReviewSettings />
    </div>
  );
}

type Speaker = ReturnType<typeof useSpeaker>;

function SpeakBtn({ text, speaker, label }: { text: string; speaker: Speaker; label: string }) {
  if (!canSpeak()) return null;
  const on = speaker.speaking === text;
  return (
    <button type="button" className={`speak${on ? " is-on" : ""}`} aria-label={label} aria-pressed={on}
      onClick={(e) => { e.stopPropagation(); speaker.say(text); }} onPointerDown={(e) => e.stopPropagation()}>
      <Icon name="sound" />
    </button>
  );
}

/** The card: flips on Y (3D), follows the finger once flipped; past 90px it flies off and answers. */
function FlipCard({ card, flipped, say, frontText, depth, onFlip, onSwipe, onLeave, speaker }: {
  card: Card; flipped: boolean; say: boolean; frontText: string; depth: number;
  onFlip(): void; onSwipe(g: Grade): void; onLeave(on: boolean): void; speaker: Speaker;
}) {
  const { t } = useApp();
  const el = useRef<HTMLDivElement>(null);
  const tint = useRef<{ l: HTMLElement | null; r: HTMLElement | null }>({ l: null, r: null });
  const g = useRef<{ x: number; y: number; id: number; axis: "x" | "y" | null; dx: number } | null>(null);

  const setTint = (dx: number) => {
    const { l, r } = tint.current;
    if (l) l.style.opacity = String(Math.min(1, Math.max(0, -dx / 90)));
    if (r) r.style.opacity = String(Math.min(1, Math.max(0, dx / 90)));
  };
  const fly = (dir: -1 | 1) => {
    onLeave(true);
    vibrate();
    const from = el.current?.style.transform || "none";
    const an = play(el.current, [{ transform: from }, { transform: `translateX(${dir * 130}%) rotate(${dir * 16}deg)`, opacity: 0 }],
      { duration: 220, easing: EASE.in, fill: "forwards" });
    if (an) an.onfinish = () => onSwipe(dir < 0 ? 1 : 3);
    else onSwipe(dir < 0 ? 1 : 3);
  };
  const down = (e: React.PointerEvent) => {
    if (!flipped || e.button) return;
    g.current = { x: e.clientX, y: e.clientY, id: e.pointerId, axis: null, dx: 0 };
  };
  const move = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId || !el.current) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (!s.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      s.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (s.axis === "x") (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    }
    if (s.axis !== "x") return;
    s.dx = dx;
    el.current.style.transform = `translateX(${dx}px) rotate(${dx / 22}deg)`;
    setTint(dx);
  };
  const up = () => {
    const s = g.current;
    g.current = null;
    if (!s || s.axis !== "x" || !el.current) return;
    if (Math.abs(s.dx) > 90 && !reducedMotion()) { fly(s.dx < 0 ? -1 : 1); return; }
    if (Math.abs(s.dx) > 90) { onSwipe(s.dx < 0 ? 1 : 3); return; }
    const from = el.current.style.transform;
    el.current.style.transform = "";
    setTint(0);
    play(el.current, [{ transform: from }, { transform: "none" }], { duration: 320, easing: EASE.snap });
  };

  return (
    <div className="fc-wrap" style={{ "--depth": depth } as CSSProperties}>
      {depth > 1 && <i className="fc-under u2" aria-hidden="true" />}
      {depth > 0 && <i className="fc-under u1" aria-hidden="true" />}
      <div ref={el} className={`fc${flipped ? " is-flipped" : ""}`} data-testid="phrase-card" data-id={card.id} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <div className="fc-in" role="button" tabIndex={-1} aria-label={flipped ? undefined : t.t("ph.tapFlip")} onClick={() => { if (!flipped) onFlip(); }}>
          <div className="fc-face front" aria-hidden={flipped}>
            <span className="fc-tag">{say ? t.t("ph.sayHint") : card.state === "new" ? t.t("ph.new") : t.t("ph.review")}</span>
            <p className={`fc-text${say ? " is-hint" : ""}`}>{frontText}</p>
            {say && !card.back && <small className="fc-note">{t.t("ph.noBack")}</small>}
            {!say && <SpeakBtn text={card.front} speaker={speaker} label={t.t("ph.listen", { x: card.front })} />}
          </div>
          <div className="fc-face back" aria-hidden={!flipped} aria-live="polite">
            {flipped && <>
              <p className="fc-text">{say ? card.front : card.back || card.front}</p>
              {say ? card.back && <small className="fc-note">{card.back}</small>
                : card.back ? <small className="fc-note en">{card.front}</small> : <small className="fc-note">{t.t("ph.noBackRead")}</small>}
              <SpeakBtn text={card.front} speaker={speaker} label={t.t("ph.listen", { x: card.front })} />
            </>}
          </div>
        </div>
        <span className="fc-tint l" ref={(x) => { tint.current.l = x; }} aria-hidden="true">{t.t("ph.g1")}</span>
        <span className="fc-tint r" ref={(x) => { tint.current.r = x; }} aria-hidden="true">{t.t("ph.g3")}</span>
      </div>
    </div>
  );
}

function AllDone({ reviewed, onMore }: { reviewed: number; onMore(): void }) {
  const { t, deck, todayKey } = useApp();
  const next = nextDue(deck, todayKey);
  const more = buildQueue(deck, todayKey).length;
  const total = reviewed || (deck.log[todayKey]?.reviews ?? 0);
  const d = next ? (next.day === addDays(todayKey, 1) ? t.t("ph.tomorrow") : t.short(next.day)) : "";
  return (
    <div className="review">
      <div className="all-done" role="status" data-testid="phrases-done">
        <svg viewBox="0 0 64 64" aria-hidden="true"><circle className="ring" cx="32" cy="32" r="26" /><path className="tick" d="m21 33 8 8 15-17" /></svg>
        <h2>{t.t("ph.doneTitle")}</h2>
        <p className="sub">{next ? t.t("ph.doneText", { n: total, count: next.count, d }) : t.t("ph.doneNone", { n: total })}</p>
        {more > 0 && <button type="button" className="pill is-primary" onClick={onMore}>{t.t("ph.more", { n: more })}</button>}
      </div>
      <AddForm />
      <ReviewSettings />
    </div>
  );
}

function EmptyDeck() {
  const { t } = useApp();
  return (
    <div className="review">
      {/* the starter set is one tap to the first cards: it goes first, the how-to after it */}
      <StarterPack />
      <div className="card ph-empty">
        <h2>{t.t("ph.emptyTitle")}</h2>
        <p className="sub">{t.t("ph.emptyText")}</p>
        <a className="pill" href="#today">{t.t("tab.today")}</a>
      </div>
      <AddForm />
    </div>
  );
}

function ReviewSettings() {
  const { t, deck, cards } = useApp();
  const p = deck.prefs;
  return (
    <details className="card ph-settings">
      <summary>{t.t("ph.settings")}<Icon name="down" className="chev" /></summary>
      <div className="ph-settings-body">
        <div className="seg-ctl fit" role="group" aria-label={t.t("ph.settings")} style={{ "--at": p.mode === "read" ? 0 : 1, "--n": 2 } as CSSProperties}>
          <button type="button" aria-pressed={p.mode === "read"} aria-label={t.t("ph.modeRead")} onClick={() => cards.prefs({ mode: "read" })}>
            <span className="f">{t.t("ph.modeRead")}</span><span className="s" aria-hidden="true">{t.t("ph.modeReadS")}</span>
          </button>
          <button type="button" aria-pressed={p.mode === "say"} aria-label={t.t("ph.modeSay")} onClick={() => cards.prefs({ mode: "say" })}>
            <span className="f">{t.t("ph.modeSay")}</span><span className="s" aria-hidden="true">{t.t("ph.modeSayS")}</span>
          </button>
        </div>
        <p className="ph-note" data-testid="mode-note">{t.t(p.mode === "say" ? "ph.modeSayNote" : "ph.modeReadNote")}</p>
        {canSpeak() && (
          <div className="row">
            <span className="lbl">{t.t("ph.voice")}</span>
            <div className="seg-ctl sm" style={{ "--at": p.voice === "en-US" ? 0 : 1, "--n": 2 } as CSSProperties}>
              <button type="button" aria-pressed={p.voice === "en-US"} onClick={() => cards.prefs({ voice: "en-US" })}>US</button>
              <button type="button" aria-pressed={p.voice === "en-GB"} onClick={() => cards.prefs({ voice: "en-GB" })}>UK</button>
            </div>
            <button type="button" className={`pill sm${p.slow ? " is-primary" : ""}`} aria-pressed={p.slow} onClick={() => cards.prefs({ slow: !p.slow })}>{t.t("ph.slow")}</button>
          </div>
        )}
        {canSpeak() && (
          <div className="row">
            <span className="lbl" id="ph-auto-l">{t.t("ph.autoSpeak")}</span>
            <button type="button" className={`pill sm${p.autoSpeak ? " is-primary" : ""}`} data-testid="auto-speak" aria-pressed={p.autoSpeak} aria-labelledby="ph-auto-l"
              onClick={() => cards.prefs({ autoSpeak: !p.autoSpeak })}>{t.t(p.autoSpeak ? "ph.on" : "ph.off")}</button>
            <p className="ph-note grow">{t.t("ph.autoSpeakNote")}</p>
          </div>
        )}
        <label className="row">
          <span className="lbl">{t.t("ph.newPerDay")}</span>
          <select value={p.newPerDay} onChange={(e) => cards.prefs({ newPerDay: Number(e.target.value) })}>
            {[0, 5, 10, 15, 20, 30, 50].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </div>
    </details>
  );
}

// ---------- list ----------

/** «Add the starter set for my level»: the phrases of content/phrases.json that are not in the deck yet. */
function StarterPack() {
  const { t, profile, deck, cards, notify } = useApp();
  const [sets, setSets] = useState<StarterSets | null>(null);
  useEffect(() => {
    let alive = true;
    loadPhrases().then((m) => { if (alive) setSets(m as unknown as StarterSets); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  if (!sets) return null;
  const entries = starterEntries(sets, profile.level, profile.uiLang);
  if (!entries.length) return null;
  const { fresh, have } = splitStarter(deck, entries);
  const add = () => {
    cards.addMany(fresh);
    notify(have ? t.t("ph.starterAddedSkip", { n: fresh.length, m: have }) : t.t("ph.starterAdded", { n: fresh.length }));
  };
  return (
    <section className="card ph-starter" data-testid="starter-pack" aria-labelledby="ph-starter-h">
      <h2 id="ph-starter-h">{t.t("ph.starterTitle", { level: profile.level })}</h2>
      <p className="sub">{fresh.length ? t.t("ph.starterText", { n: entries.length }) : t.t("ph.starterAll")}</p>
      {fresh.length > 0 && <button type="button" className="pill is-primary" data-testid="starter-add" onClick={add}><Icon name="plus" />{t.t("ph.starterAdd", { n: fresh.length })}</button>}
    </section>
  );
}

function AddForm() {
  const { t, cards, notify } = useApp();
  const [front, setFront] = useState("");
  const [back, setBack] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!norm(front)) return;
    cards.add(front, back);
    setFront(""); setBack("");
    notify(t.t("ph.added"));
  };
  return (
    <form className="card ph-add" onSubmit={submit}>
      <h2>{t.t("ph.addTitle")}</h2>
      <label className="inp"><span>{t.t("ph.front")}</span><input value={front} onChange={(e) => setFront(e.target.value)} required maxLength={200} lang="en" placeholder="to get the hang of it" /></label>
      <label className="inp"><span>{t.t("ph.back")}</span><input value={back} onChange={(e) => setBack(e.target.value)} maxLength={300} /></label>
      <button type="submit" className="pill is-primary"><Icon name="plus" />{t.t("ph.add")}</button>
    </form>
  );
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function PhraseList() {
  const { t, deck, todayKey, cards } = useApp();
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [gone, setGone] = useState<Card | null>(null);
  const speaker = useSpeaker(deck.prefs.voice, deck.prefs.slow);
  useEffect(() => {
    if (!gone) return;
    const h = setTimeout(() => setGone(null), 6000);
    return () => clearTimeout(h);
  }, [gone]);

  const needle = q.trim().toLowerCase();
  const list = [...deck.cards]
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
    .filter((c) => !needle || `${c.front}\n${c.back}\n${c.tags.join(" ")}`.toLowerCase().includes(needle));

  return (
    <div className="ph-list-wrap">
      <StarterPack />
      <label className="search">
        <Icon name="search" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.t("ph.search")} aria-label={t.t("ph.search")} />
      </label>
      <div className="ph-meta">
        <span className="sub">{needle ? t.t("ph.found", { n: list.length }) : t.t("ph.count", { n: deck.cards.length })}</span>
        <button type="button" className="pill sm" disabled={!deck.cards.length} onClick={() => download(csvFileName(), toAnkiCsv(deck.cards))} aria-describedby="ph-export-hint">
          <Icon name="download" />{t.t("ph.export")}
        </button>
      </div>
      {gone && (
        <div className="undo-bar" role="status">
          <span>{t.t("ph.deleted", { x: gone.front })}</span>
          <button type="button" className="link" onClick={() => { cards.restore(gone); setGone(null); }}>{t.t("ph.undo")}</button>
        </div>
      )}
      {needle && !list.length && <p className="empty-state">{t.t("ph.nothing")}</p>}
      <ul className="ph-list">
        {list.map((c, i) => editing === c.id ? (
          <li key={c.id} className="ph-item is-edit"><EditCard card={c} onDone={() => setEditing(null)}
            onDelete={() => { cards.remove(c.id); setGone(c); setEditing(null); }} /></li>
        ) : (
          <li key={c.id} className="ph-item" style={{ "--i": Math.min(i, 16) } as CSSProperties}>
            <button type="button" className="ph-main" onClick={() => setEditing(c.id)} aria-label={t.t("ph.edit", { x: c.front })}>
              <b lang="en">{c.front}</b>
              {c.back && <span>{c.back}</span>}
              <small>{dueLabel(t, c, todayKey)}{c.tags.length > 0 && ` · ${c.tags.map((x) => `#${x}`).join(" ")}`}</small>
            </button>
            <SpeakBtn text={c.front} speaker={speaker} label={t.t("ph.listen", { x: c.front })} />
          </li>
        ))}
      </ul>
      {deck.cards.length > 0 && <p className="sub ph-hint" id="ph-export-hint">{t.t("ph.exportHint")}</p>}
      <AddForm />
    </div>
  );
}

function EditCard({ card, onDone, onDelete }: { card: Card; onDone(): void; onDelete(): void }) {
  const { t, cards } = useApp();
  const [front, setFront] = useState(card.front);
  const [back, setBack] = useState(card.back);
  const [tags, setTags] = useState(card.tags.join(" "));
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); }, []);
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!norm(front)) return;
    cards.edit(card.id, { front, back, tags: tags.split(/[\s,]+/) });
    onDone();
  };
  return (
    <form className="ph-edit" onSubmit={save} onKeyDown={(e) => { if (e.key === "Escape") onDone(); }}>
      <label className="inp"><span>{t.t("ph.front")}</span><input ref={first} value={front} onChange={(e) => setFront(e.target.value)} required maxLength={200} lang="en" /></label>
      <label className="inp"><span>{t.t("ph.back")}</span><input value={back} onChange={(e) => setBack(e.target.value)} maxLength={300} /></label>
      <label className="inp"><span>{t.t("ph.tags")}</span><input value={tags} onChange={(e) => setTags(e.target.value)} maxLength={120} /></label>
      <div className="row">
        <button type="submit" className="pill is-primary"><Icon name="check" />{t.t("ph.save")}</button>
        <button type="button" className="pill" onClick={onDone}>{t.t("ph.cancel")}</button>
        <button type="button" className="pill danger" onClick={onDelete}><Icon name="trash" />{t.t("ph.delete")}</button>
      </div>
    </form>
  );
}
