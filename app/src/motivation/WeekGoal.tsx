// Week goal on Today (P2-5): a route line that fills toward the goal station, freezes and last week's report.
import { useState, type CSSProperties } from "react";
import { addDays, MAX_FREEZES, mondayOf } from "../engine";
import { useApp } from "../state/context";
import { useWeekGoal } from "../state/motivation";
import Sheet from "../components/Sheet";
import Icon from "../components/Icon";
import Station from "./Station";
import { openReport } from "./Motivation";

const STEP = 15;

export default function WeekGoal() {
  const { t, stats, profile, todayKey, updateProfile, notify } = useApp();
  const g = useWeekGoal();
  const [hint, setHint] = useState(false);
  const [edit, setEdit] = useState<number | null>(null);
  const pr = new Intl.PluralRules(t.locale).select(stats.freezes);
  const freezeLabel = stats.freezes ? t.any(`mo.freeze.${pr}`, { n: stats.freezes }) : t.t("mo.freeze.zero");
  const note = g.reached ? t.t("mo.goalDone") : g.minutes ? t.t("mo.goalLeft", { n: g.goal - g.minutes }) : t.t("mo.goalStart");
  const lastWeek = addDays(mondayOf(todayKey), -7);
  const hasLast = profile.startDate <= addDays(lastWeek, 6);
  const save = (n: number) => {
    const v = n === g.planGoal ? undefined : n;
    updateProfile({ weeklyGoal: v });
    notify(t.t("mo.goalSaved", { n }));
    setEdit(null);
  };

  return (
    <section className={`card goal${g.reached ? " is-reached" : ""}`} aria-label={t.t("mo.goal")}>
      <div className="goal-h">
        <span className="card-label">{t.t("mo.goal")}</span>
        <button type="button" className="goal-num" aria-label={`${t.t("mo.goalOf", { n: g.minutes, goal: g.goal })}. ${t.t("mo.goalEdit")}`} onClick={() => setEdit(g.goal)}>
          <b>{g.minutes}</b> / {t.t("min", { n: g.goal })}<Icon name="edit" />
        </button>
      </div>
      <div className="goal-line" role="progressbar" aria-label={t.t("mo.goal")} aria-valuenow={g.minutes} aria-valuemin={0} aria-valuemax={g.goal}
        style={{ "--p": g.share } as CSSProperties}>
        <span className="track" />
        <span className="fill" />
        <span className="here"><i /></span>
        <Station on={g.reached} lit={g.reached} />
      </div>
      <p className="goal-note">{note}</p>
      <div className="goal-foot">
        <button type="button" className="freeze" aria-expanded={hint} onClick={() => setHint((h) => !h)}>
          <span className="flakes" aria-hidden="true">
            {Array.from({ length: MAX_FREEZES }, (_, i) => <Icon key={i} name="freeze" className={i < stats.freezes ? "on" : ""} />)}
          </span>
          {freezeLabel}
        </button>
        {hasLast && <button type="button" className="link-btn" onClick={() => openReport(lastWeek)}>{t.t("mo.lastWeek")}</button>}
      </div>
      {hint && <p className="goal-hint">{t.t("mo.freezeHint")}</p>}
      <Sheet open={edit !== null} onClose={() => setEdit(null)} closeLabel={t.t("mo.close")} title={t.t("mo.goalSheet")} sub={t.t("mo.goalSheetSub", { n: g.planGoal })}>
        <div className="goal-edit">
          <div className="stepper">
            <button type="button" className="icon-btn" aria-label={t.t("mo.less")} disabled={(edit ?? 0) <= STEP} onClick={() => setEdit((v) => Math.max(STEP, (v ?? g.goal) - STEP))}><span aria-hidden="true">−</span></button>
            <output aria-live="polite"><b key={edit}>{edit ?? g.goal}</b><small>{t.t("min", { n: "" }).trim()}</small></output>
            <button type="button" className="icon-btn" aria-label={t.t("mo.more")} disabled={(edit ?? 0) >= 2100} onClick={() => setEdit((v) => Math.min(2100, (v ?? g.goal) + STEP))}><Icon name="plus" /></button>
          </div>
          <div className="acts">
            <button type="button" className="pill" onClick={() => setEdit(g.planGoal)}>{t.t("mo.byPlan")} · {t.t("min", { n: g.planGoal })}</button>
            <button type="button" className="pill is-primary" onClick={() => save(edit ?? g.goal)}>{t.t("mo.save")}</button>
          </div>
        </div>
      </Sheet>
    </section>
  );
}
