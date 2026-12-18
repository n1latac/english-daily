import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { DateKey } from "../types";
import { addDays, daysBetween } from "../engine";
import { useApp } from "../state/context";
import { useDayView, useWeekStrip } from "../state/views";
import Streak from "../components/Streak";
import WeekStrip from "../components/WeekStrip";
import DayPlan from "../components/DayPlan";
import { EASE, play } from "../components/motion";
import WeekGoal from "../motivation/WeekGoal";
import SoftReturn from "../motivation/SoftReturn";
import { RecheckOffer, ShortHint } from "../adapt/Hints";
import SyncNudge from "../sync/Nudge";

export default function Today() {
  const { todayKey, t, stats, profile, status, plan } = useApp();
  const [sel, setSel] = useState<DateKey>(todayKey);
  const [dir, setDir] = useState(0);
  const strip = useWeekStrip(sel);
  const d = useDayView(sel);

  // celebration: today's plan has just become complete (not on first render)
  const todayStatus = status(todayKey);
  const prevStatus = useRef(todayStatus);
  const [celebrate, setCelebrate] = useState(0);
  useEffect(() => {
    if (todayStatus === "full" && prevStatus.current !== "full") setCelebrate((n) => n + 1);
    prevStatus.current = todayStatus;
  }, [todayStatus]);
  useEffect(() => { setSel(todayKey); }, [todayKey]);

  const minKey = profile.startDate < todayKey ? profile.startDate : todayKey;
  // coming days can be opened to see and edit their plan (marking waits for the day)
  const maxKey = addDays(todayKey, 13);
  const pick = (k: DateKey) => {
    if (k === sel || k > maxKey || k < minKey) return false;
    setDir(k > sel ? 1 : -1);
    setSel(k);
    return true;
  };

  // swipe between days: the list follows the finger, > 70px changes the day, less snaps back
  const pane = useRef<HTMLDivElement>(null);
  const g = useRef<{ x: number; y: number; axis: "x" | "y" | null; id: number } | null>(null);
  const onDown = (e: React.PointerEvent) => {
    if (e.button || (e.target as Element).closest("a,textarea,input,.pill")) return;
    g.current = { x: e.clientX, y: e.clientY, axis: null, id: e.pointerId };
  };
  const onMove = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId || !pane.current) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (!s.axis) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      s.axis = Math.abs(dx) > Math.abs(dy) * 1.3 ? "x" : "y";
    }
    if (s.axis === "x") pane.current.style.transform = `translateX(${dx * .6}px)`;
  };
  const onUp = (e: React.PointerEvent) => {
    const s = g.current;
    g.current = null;
    if (!s || s.axis !== "x" || !pane.current) return;
    const dx = e.clientX - s.x, from = pane.current.style.transform;
    pane.current.style.transform = "";
    if (Math.abs(dx) > 70 && pick(addDays(sel, dx < 0 ? 1 : -1))) return;
    play(pane.current, [{ transform: from }, { transform: "none" }], { duration: 320, easing: EASE.snap });
  };

  const n = daysBetween(todayKey, sel);
  const title = n === 0 ? t.t("today") : n === -1 ? t.t("yesterday") : n === 1 ? t.t("tomorrow") : t.dayMonth(sel);
  const sub = `${t.weekdayLong(sel)}${Math.abs(n) <= 1 ? `, ${t.dayMonth(sel)}` : ""}${d.dayIndex > 0 ? ` · ${t.t("dayN", { n: d.dayIndex })}` : ""}`;

  return (
    <div className="today">
      <div className="col-a">
        <div className="head">
          <div>
            <h1 key={sel} className={`h1${dir ? " swap" : ""}`}>{title}</h1>
            <p className="sub">{sub}</p>
          </div>
          <Streak n={stats.streak} caption={t.t("streakShort", { days: t.days(stats.streak) })} label={t.t("streakAria", { n: stats.streak, days: t.days(stats.streak) })} />
        </div>
        <WeekStrip days={strip} sel={sel} onPick={pick} celebrate={celebrate} label={t.t("week")} />
        <WeekGoal />
        {/* a day back after a break starts with the plan, the level check can wait a day */}
        {!plan(todayKey).soft && <RecheckOffer />}
        <ShortHint />
        {d.topic && (
          <div className="card topic">
            <span className="card-label">{t.t("topicWeek")}</span>
            <span className="quote">{d.topicTitle}</span>
            {d.topicHint && <p className="sub">{d.topicHint}</p>}
            {d.topic.prompts.length > 0 && (
              <details className="prompts">
                <summary>{t.t("prompts")}</summary>
                <ul>{d.topic.prompts.map((q) => <li key={q}>{q}</li>)}</ul>
              </details>
            )}
          </div>
        )}
        <SyncNudge />
      </div>
      <div className="col-b" ref={pane} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <div key={sel} className={`daypane${dir ? " swap" : ""}`} style={{ "--dir": dir } as CSSProperties}>
          <SoftReturn plan={plan(sel)} />
          <DayPlan k={sel} />
        </div>
      </div>
    </div>
  );
}
