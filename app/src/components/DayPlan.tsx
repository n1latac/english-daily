import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import type { Activity } from "../types";
import type { DateKey } from "../types";
import { useApp } from "../state/context";
import { useDayView, type DayTask } from "../state/views";
import Icon from "./Icon";
import { talkOffered } from "../talk/access";
import { EASE, play, vibrate } from "./motion";
import { announce } from "./announce";

function Task({ it, k, editable, canTime, onToggle, onExpand, edit, picking, onPick, onRemove, children, index }: {
  it: DayTask; k: DateKey; editable: boolean; canTime: boolean;
  onToggle(on: boolean): void; onExpand(li: HTMLLIElement): void;
  edit: boolean; picking: boolean; onPick(): void; onRemove(): void; children?: ReactNode; index: number;
}) {
  const { t } = useApp();
  const [open, setOpen] = useState(false);
  const [live, setLive] = useState(0);
  const [left, setLeft] = useState(it.minutes * 60);
  const [running, setRunning] = useState(false);
  const li = useRef<HTMLLIElement>(null);
  const id = `t-${k}-${it.activityId}`;

  useEffect(() => {
    if (!running) return;
    const h = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(h);
  }, [running]);
  useEffect(() => {
    if (running && left === 0) { setRunning(false); setLeft(it.minutes * 60); if (!it.done) { onToggle(true); setLive(1); announce(t.t("sr.marked", { x: it.title })); } }
  }, [left, running, it.done, it.minutes, it.title, onToggle, t]);

  const toggleOpen = () => { if (li.current) onExpand(li.current); setOpen((o) => !o); };
  const extra = it.note || it.resources.length > 0 || canTime;

  return (
    <li ref={li} className={`task${it.done ? " on" : ""}${edit ? " is-edit" : ""}`} style={{ "--i": index } as CSSProperties} data-testid="task" data-id={it.activityId} data-minutes={it.minutes}>
      <label className={`chk${live ? " is-live" : ""}`} onAnimationEnd={() => setLive(0)}>
        <input type="checkbox" id={id} checked={it.done} disabled={!editable} aria-label={t.t("mark", { x: it.title })}
          onChange={(e) => {
            onToggle(e.target.checked);
            announce(t.t(e.target.checked ? "sr.marked" : "sr.unmarked", { x: it.title }));
            if (e.target.checked) { setLive(1); if (e.nativeEvent.isTrusted) vibrate(); }
          }} />
        <span className="dot" />
      </label>
      {edit ? (
        <div className="task-body is-edit">
          <span className="nm">{it.title}<small>{it.custom ? t.t("de.addOwn") : it.activity ? t.any(`ak.${it.activity.kind}`) : ""}</small></span>
          <span className="mins">{t.t("min", { n: it.minutes })}</span>
          <span className="task-tools">
            {!it.custom && <button type="button" className="icon-btn sm" data-testid="task-replace" aria-pressed={picking} aria-label={t.t("de.replace", { x: it.title })} onClick={onPick}><Icon name="swap" /></button>}
            <button type="button" className="icon-btn sm" aria-label={t.t("de.remove", { x: it.title })} onClick={onRemove}><Icon name="close" /></button>
          </span>
        </div>
      ) : (
        <button type="button" className="task-body" aria-expanded={open} onClick={toggleOpen}>
          <span className="nm">{it.title}{it.desc && <small>{it.desc}</small>}{it.adapt && <small className="ad-tag" data-testid="ad-tag">{it.adapt.why === "weak" ? t.any(`ad.weak.${it.adapt.skill}`) : it.adapt.why === "writing" ? t.t("ad.writing") : t.t("ad.backlog")}</small>}</span>
          <span className="mins">{t.t("min", { n: it.minutes })}</span>
          {extra ? <Icon name="down" className="chev" /> : <span />}
        </button>
      )}
      {it.inApp && !edit && (
        <a className={`srs-link st-link${it.done ? "" : " has-due"}`} href="#starter" data-testid="starter-open">
          <Icon name="phrases" />{t.t("st.start")}{!it.done && <Icon name="right" className="go" />}
        </a>
      )}
      {canTime && !edit && it.activity?.kind === "speak" && talkOffered() && (
        <a className={`srs-link${it.done ? "" : " has-due"}`} href={`#talk/${it.activityId}`} data-testid="talk-open">
          <Icon name="talk" />{t.t("talk.open")}{!it.done && <Icon name="right" className="go" />}
        </a>
      )}
      {it.srs && !edit && (
        <a className={`srs-link${it.srs.waiting ? " has-due" : ""}`} href="#phrases">
          <Icon name="phrases" />{it.srs.label}{it.srs.waiting > 0 && <Icon name="right" className="go" />}
        </a>
      )}
      {edit && children}
      {open && !edit && (
        <div className="task-more">
          {it.note && <p style={{ "--k": 0 } as CSSProperties}>{it.note}</p>}
          {(it.resources.length > 0 || canTime) && (
            <div className="acts" style={{ "--k": 1 } as CSSProperties}>
              {it.resources.map((r) => <a key={r.url} className="pill" href={r.url} target="_blank" rel="noreferrer">{r.title}<Icon name="out" /></a>)}
              {canTime && (
                <button type="button" className={`pill${running ? " is-running" : ""}`} onClick={() => setRunning((r) => !r)}>
                  <Icon name={running ? "pause" : "play"} />{t.t("timer")} <span className="tm">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/** Library list for replacing or adding: same kind first, then the rest on demand. */
function Picker({ items, kind, title, onPick }: { items: Activity[]; kind?: string; title: string; onPick(id: string): void }) {
  const { t } = useApp();
  const [all, setAll] = useState(false);
  const sorted = kind ? [...items.filter((a) => a.kind === kind), ...items.filter((a) => a.kind !== kind)] : items;
  const shown = all ? sorted : sorted.slice(0, 5);
  return (
    <div className="picker" role="group" aria-label={title}>
      <span className="card-label">{title}</span>
      <ul>
        {shown.map((a, i) => (
          <li key={a.id} style={{ "--k": i } as CSSProperties}>
            <button type="button" data-testid="picker-item" data-id={a.id} onClick={() => onPick(a.id)}>
              <span><b>{t.l(a.title)}</b><small>{t.any(`ak.${a.kind}`)}</small></span>
              <span className="mins">{t.t("min", { n: a.minutes.default })}</span>
            </button>
          </li>
        ))}
      </ul>
      {!all && sorted.length > shown.length && <button type="button" className="link" onClick={() => setAll(true)}>{t.t("de.showAll", { n: sorted.length })}</button>}
    </div>
  );
}

function OwnTask({ onAdd }: { onAdd(title: string, minutes: number, url?: string): void }) {
  const { t } = useApp();
  const [title, setTitle] = useState("");
  const [min, setMin] = useState("15");
  const [url, setUrl] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const m = Number(min);
    if (!title.trim() || !(m > 0)) return;
    onAdd(title, m, url);
    setTitle(""); setUrl("");
  };
  return (
    <form className="own-form" onSubmit={submit}>
      <label className="inp wide"><span>{t.t("de.ownTitle")}</span><input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={120} placeholder="Podcast: 6 Minute English" /></label>
      <label className="inp"><span>{t.t("de.ownMin")}</span><input type="number" inputMode="numeric" min={1} max={240} value={min} onChange={(e) => setMin(e.target.value)} required /></label>
      <label className="inp wide"><span>{t.t("de.ownUrl")}</span><input type="text" inputMode="url" autoComplete="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" pattern="(https?://)?[^\s]+\.[^\s]+" /></label>
      <button type="submit" className="pill is-primary">{t.t("de.add")}</button>
    </form>
  );
}

/** The plan of one day: minutes bar, tasks (any order), phrases and note. Used on Today and in the day sheet. */
export default function DayPlan({ k, heading = true }: { k: DateKey; heading?: boolean }) {
  const { t, stats } = useApp();
  const d = useDayView(k);
  const list = useRef<HTMLOListElement>(null);
  const flip = useRef<{ el: HTMLElement; top: number }[] | null>(null);

  // FLIP: tasks below the one that opens slide down on transform instead of jumping
  const onExpand = (li: HTMLLIElement) => {
    if (!list.current) return;
    const below = [...list.current.children].filter((x) => li.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING) as HTMLElement[];
    flip.current = below.map((el) => ({ el, top: el.getBoundingClientRect().top }));
  };
  useLayoutEffect(() => {
    if (!flip.current) return;
    for (const { el, top } of flip.current) {
      const dy = top - el.getBoundingClientRect().top;
      if (dy) play(el, [{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 320, easing: EASE.out });
    }
    flip.current = null;
  });

  // "day complete" is spoken when it happens, not when a finished day is opened
  const was = useRef({ k, full: d.status === "full" });
  useEffect(() => {
    const full = d.status === "full";
    if (full && was.current.k === k && !was.current.full && d.isToday && d.tasks.length > 0) announce(t.t("dayDone", { n: stats.streak, days: t.days(stats.streak) }));
    was.current = { k, full };
  }, [k, d.isToday, d.status, d.tasks.length, stats.streak, t]);

  const [edit, setEdit] = useState(false);
  const [picking, setPicking] = useState<string | null>(null);
  const [adding, setAdding] = useState<"lib" | "own" | null>(null);
  useEffect(() => { setEdit(false); setPicking(null); setAdding(null); }, [k]);

  const future = !d.editable;
  const editBtn = d.canEdit && (
    <button type="button" className={`pill sm${edit ? " is-primary" : ""}`} data-testid="day-edit" aria-pressed={edit}
      onClick={() => { setEdit((e) => !e); setPicking(null); setAdding(null); }}>
      <Icon name={edit ? "check" : "edit"} />{t.t(edit ? "de.done" : "de.edit")}
    </button>
  );
  return (
    <div className="plan" data-testid="day-plan" data-date={k} data-status={d.status}>
      {heading ? (
        <div className="plan-h">
          <h2>{t.t("planDay")}{d.edited && !d.excused && <em className="tag">{t.t("de.edited")}</em>}</h2>
          {d.totalMinutes > 0 && <span><b>{future ? d.totalMinutes : d.doneMinutes}</b> {future ? t.t("min", { n: "" }).trim() : t.t("minOf", { n: d.totalMinutes })}</span>}
          {editBtn}
        </div>
      ) : d.canEdit && <div className="plan-h end">{d.edited && !d.excused && <em className="tag">{t.t("de.edited")}</em>}{editBtn}</div>}
      {d.tasks.length > 0 && (
        <div className="plan-bar" aria-hidden="true">
          {d.tasks.map((it) => <span key={it.activityId} className={it.done ? "on" : ""} style={{ flexGrow: it.minutes } as CSSProperties} />)}
        </div>
      )}
      {d.excused ? (
        <div className="empty-state off" data-testid="day-excused" data-reason={d.excused}>
          <p>{t.any(`de.${d.excused}Text`)}</p>
          <button type="button" className="pill" onClick={() => d.excuse(null)}>{t.t("de.bringBack")}</button>
        </div>
      ) : d.tasks.length === 0 && <p className="empty-state">{t.t("restText")}</p>}
      {future && d.tasks.length > 0 && <p className="sub">{t.t("futureDay")}</p>}
      {d.isToday && !edit && d.status === "none" && stats.activeDays === 0 && d.tasks.length > 0 && <p className="sub first-hint" data-testid="first-hint">{t.t("firstHint")}</p>}
      {d.tasks.length > 0 && (
        <ol className="tasks" ref={list}>
          {d.tasks.map((it, i) => (
            <Task key={it.activityId} it={it} k={k} editable={d.editable} canTime={d.isToday} index={i}
              onToggle={(on) => d.toggle(it.activityId, on)} onExpand={onExpand}
              edit={edit} picking={picking === it.activityId}
              onPick={() => { setAdding(null); setPicking((p) => (p === it.activityId ? null : it.activityId)); }}
              onRemove={() => { setPicking(null); d.remove(it.activityId); }}>
              {picking === it.activityId && (
                <Picker items={d.library} kind={it.activity?.kind} title={t.t("de.pick")}
                  onPick={(id) => { d.replace(it.activityId, id); setPicking(null); }} />
              )}
            </Task>
          ))}
        </ol>
      )}
      {edit && (
        <div className="edit-bar">
          <div className="row">
            <button type="button" className="pill" aria-pressed={adding === "lib"} onClick={() => { setPicking(null); setAdding((a) => (a === "lib" ? null : "lib")); }}><Icon name="plus" />{t.t("de.addLib")}</button>
            <button type="button" className="pill" aria-pressed={adding === "own"} onClick={() => { setPicking(null); setAdding((a) => (a === "own" ? null : "own")); }}><Icon name="plus" />{t.t("de.addOwn")}</button>
          </div>
          {adding === "lib" && <Picker items={d.library} title={t.t("de.pickAdd")} onPick={(id) => { d.add(id); setAdding(null); }} />}
          {adding === "own" && <OwnTask onAdd={(a, b, c) => { d.addCustom(a, b, c); setAdding(null); }} />}
          {!d.excused && d.kind !== "rest" && d.status !== "full" && d.status !== "part" && (
            <div className="off-row">
              <span>{t.t("de.offHint")}</span>
              <div className="row">
                <button type="button" className="pill" data-testid="day-sick" onClick={() => { d.excuse("sick"); setEdit(false); }}>{t.t("de.sick")}</button>
                <button type="button" className="pill" onClick={() => { d.excuse("vacation"); setEdit(false); }}>{t.t("de.vacation")}</button>
              </div>
            </div>
          )}
          {d.edited && !d.excused && <button type="button" className="link" onClick={() => { d.resetEdits(); setEdit(false); }}>{t.t("de.resetDay")}</button>}
        </div>
      )}
      {d.isToday && d.status === "full" && d.tasks.length > 0 && (
        <p className="done-note" data-testid="day-done">{t.t("dayDone", { n: stats.streak, days: t.days(stats.streak) })}</p>
      )}
      {d.isToday && !edit && d.status === "part" && <p className="done-note is-part" data-testid="day-started">{t.t("dayStarted")}</p>}
      {d.editable && (
        <div className="fields">
          {d.isToday && <a className="pill wr-open" href="#write" data-testid="write-link">{t.t("wr.open")}</a>}
          <div className="field">
            <label htmlFor={`ph-${k}`}>{t.t("phrasesLabel")}</label>
            <textarea id={`ph-${k}`} data-testid="day-phrases" placeholder={"I'm running late\nto get the hang of something"} value={d.phrasesText} onChange={(e) => d.setPhrases(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor={`nt-${k}`}>{t.t("noteLabel")}</label>
            <textarea id={`nt-${k}`} className="short" value={d.note} onChange={(e) => d.setNote(e.target.value)} />
          </div>
        </div>
      )}
    </div>
  );
}
