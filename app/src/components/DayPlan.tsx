import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { DateKey } from "../types";
import { useApp } from "../state/context";
import { useDayView, type DayTask } from "../state/views";
import Icon from "./Icon";
import { EASE, play, vibrate } from "./motion";

function Task({ it, k, editable, canTime, onToggle, onExpand }: {
  it: DayTask; k: DateKey; editable: boolean; canTime: boolean;
  onToggle(on: boolean): void; onExpand(li: HTMLLIElement): void;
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
    if (running && left === 0) { setRunning(false); setLeft(it.minutes * 60); if (!it.done) { onToggle(true); setLive(1); } }
  }, [left, running, it.done, it.minutes, onToggle]);

  const toggleOpen = () => { if (li.current) onExpand(li.current); setOpen((o) => !o); };
  const extra = it.note || it.resources.length > 0 || canTime;

  return (
    <li ref={li} className={`task${it.done ? " on" : ""}`}>
      <label className={`chk${live ? " is-live" : ""}`} onAnimationEnd={() => setLive(0)}>
        <input type="checkbox" id={id} checked={it.done} disabled={!editable} aria-label={t.t("mark", { x: it.title })}
          onChange={(e) => { onToggle(e.target.checked); if (e.target.checked) { setLive(1); if (e.nativeEvent.isTrusted) vibrate(); } }} />
        <span className="dot" />
      </label>
      <button type="button" className="task-body" aria-expanded={open} onClick={toggleOpen}>
        <span className="nm">{it.title}{it.desc && <small>{it.desc}</small>}</span>
        <span className="mins">{t.t("min", { n: it.minutes })}</span>
        {extra ? <Icon name="down" className="chev" /> : <span />}
      </button>
      {open && (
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

  const future = !d.editable;
  return (
    <div className="plan">
      {heading && (
        <div className="plan-h">
          <h2>{t.t("planDay")}</h2>
          {d.totalMinutes > 0 && <span><b>{future ? d.totalMinutes : d.doneMinutes}</b> {future ? t.t("min", { n: "" }).trim() : t.t("minOf", { n: d.totalMinutes })}</span>}
        </div>
      )}
      {d.tasks.length > 0 && (
        <div className="plan-bar" aria-hidden="true">
          {d.tasks.map((it) => <span key={it.activityId} className={it.done ? "on" : ""} style={{ flexGrow: it.minutes } as CSSProperties} />)}
        </div>
      )}
      {d.tasks.length === 0 && <p className="empty-state">{t.t("restText")}</p>}
      {future && d.tasks.length > 0 && <p className="sub">{t.t("futureDay")}</p>}
      {d.tasks.length > 0 && (
        <ol className="tasks" ref={list}>
          {d.tasks.map((it) => (
            <Task key={it.activityId} it={it} k={k} editable={d.editable} canTime={d.isToday}
              onToggle={(on) => d.toggle(it.activityId, on)} onExpand={onExpand} />
          ))}
        </ol>
      )}
      {d.isToday && d.status === "full" && d.tasks.length > 0 && (
        <p className="done-note" role="status">{t.t("dayDone", { n: stats.streak, days: t.days(stats.streak) })}</p>
      )}
      {d.editable && (
        <div className="fields">
          <div className="field">
            <label htmlFor={`ph-${k}`}>{t.t("phrasesLabel")}</label>
            <textarea id={`ph-${k}`} placeholder={"I'm running late\nto get the hang of something"} value={d.phrasesText} onChange={(e) => d.setPhrases(e.target.value)} />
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
