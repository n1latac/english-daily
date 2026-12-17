import { useCallback, useState, type CSSProperties } from "react";
import type { DateKey } from "../types";
import { useApp } from "../state/context";
import { useDayView, useMonth, useYear } from "../state/views";
import { MonthGrid, YearGrid } from "../components/Calendar";
import DayPlan from "../components/DayPlan";
import Sheet from "../components/Sheet";

function DaySheet({ k, onClose }: { k: DateKey | null; onClose(): void }) {
  const { t, todayKey } = useApp();
  const d = useDayView(k ?? todayKey);
  const st = d.status === "full" ? t.t("lg.full") : d.status === "part" ? t.t("lg.part") : d.status === "rest" ? t.t("lg.rest") : k === todayKey ? t.t("pill.none") : t.t("lg.miss");
  return (
    <Sheet open={k !== null} onClose={onClose} closeLabel={t.t("close")}
      title={t.dayMonth(d.k)} sub={`${t.weekdayLong(d.k)}${d.dayIndex > 0 ? ` · ${t.t("dayN", { n: d.dayIndex })}` : ""} · ${st}`}>
      <DayPlan k={d.k} heading={false} />
    </Sheet>
  );
}

export default function CalendarView() {
  const { todayKey, t, stats, profile } = useApp();
  const m = useMonth(todayKey);
  const y = useYear();
  const [mode, setMode] = useState<"month" | "year">("month");
  const [open, setOpen] = useState<DateKey | null>(null);
  const close = useCallback(() => setOpen(null), []);

  return (
    <>
      <div className="screen-head">
        <h1 className="h1">{t.t("calendar")}</h1>
        <div className="stats-row">
          <div className="stat"><b>{stats.activeDays}</b><span>{t.t("st.days")}</span></div>
          <div className="stat"><b>{stats.streak}</b><span>{t.t("st.streak")}</span></div>
          <div className="stat"><b>{t.hours(stats.totalMinutes)}</b><span>{t.t("st.hours")}</span></div>
        </div>
      </div>
      <div className="cal-wrap">
        <div className="cal-main">
          <div className="seg-ctl" role="group" aria-label={t.t("view")} style={{ "--at": mode === "year" ? 1 : 0 } as CSSProperties}>
            <button type="button" aria-pressed={mode === "month"} onClick={() => setMode("month")}>{t.t("month")}</button>
            <button type="button" aria-pressed={mode === "year"} onClick={() => setMode("year")}>{t.t("year")}</button>
          </div>
          {mode === "month"
            ? <MonthGrid m={m} onPick={setOpen} prevLabel={t.t("prevMonth")} nextLabel={t.t("nextMonth")} />
            : <YearGrid months={y.months} onPick={(yy, mm) => { m.goTo(yy, mm); setMode("month"); }}
                daysWord={(n) => t.days(n)} />}
        </div>
        <div className="side">
          <div className="card legend">
            <div><svg viewBox="0 0 44 16" aria-hidden="true"><rect x="2" y="1" width="40" height="14" rx="7" fill="var(--c-accent)" opacity=".2" /><circle cx="9" cy="8" r="7" fill="var(--c-accent)" /><circle cx="35" cy="8" r="7" fill="var(--c-accent)" /></svg>{t.t("lg.fullRun")}</div>
            <div><svg viewBox="0 0 44 16" aria-hidden="true"><circle cx="22" cy="8" r="6" fill="var(--c-surface)" stroke="var(--c-accent)" strokeWidth="2.5" /></svg>{t.t("lg.part")}</div>
            <div><svg viewBox="0 0 44 16" aria-hidden="true"><circle cx="22" cy="8" r="5" fill="var(--c-track)" /></svg>{t.t("lg.miss")}</div>
            <div><svg viewBox="0 0 44 16" aria-hidden="true"><circle cx="22" cy="8" r="6.5" fill="none" stroke="var(--c-line)" strokeWidth="2" strokeDasharray="3 2.4" /></svg>{t.t("lg.off")}</div>
            <div><svg viewBox="0 0 44 16" aria-hidden="true"><circle cx="22" cy="8" r="6.5" fill="none" stroke="var(--c-accent)" strokeWidth="2" strokeDasharray="3 2.4" /><circle cx="22" cy="8" r="2" fill="var(--c-accent)" /></svg>{t.t("lg.frozen")}</div>
          </div>
          <div className="card months">
            {[...y.months].reverse().map((mm) => (
              <button key={mm.key} type="button" className={`mc${mm.m + 1}`} onClick={() => { m.goTo(mm.y, mm.m); setMode("month"); }}>
                <i /><b>{mm.title}</b><span>{mm.active} {t.days(mm.active)}</span>
              </button>
            ))}
          </div>
          <div className="card level">
            <h2>{t.t("levelTitle", { level: profile.level, target: profile.targetLevel })}</h2>
            <p>{t.t("levelNote")}</p>
            <a className="pill" href="#plan">{t.t("openPlan")}</a>
          </div>
        </div>
      </div>
      <DaySheet k={open} onClose={close} />
    </>
  );
}
