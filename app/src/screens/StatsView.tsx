import type { CSSProperties } from "react";
import { useApp } from "../state/context";
import { useStatsView } from "../state/views";
import Bar from "../components/Bar";
import ShareButton from "../share/ShareButton";
import Awards from "../motivation/Awards";
import PlanSwitch from "./PlanSwitch";

export default function StatsView() {
  const { t } = useApp();
  const { stats, weeks, kinds, hours } = useStatsView();
  const tiles: [string | number, string][] = [
    [stats.streak, t.t("st.streak")], [stats.bestStreak, t.t("st.best")], [stats.activeDays, t.t("st.days")],
    [stats.fullDays, t.t("st.full")], [hours, t.t("st.hours")], [stats.phrases, t.t("st.phrases")],
  ];
  return (
    <>
      <div className="screen-head"><h1 className="h1">{t.t("tab.stats")}</h1><PlanSwitch at={1} /><ShareButton /></div>
      <div className="tiles">
        {tiles.map(([v, l], i) => <div className="card stat" key={l} style={{ "--i": i } as CSSProperties}><b>{v}</b><span>{l}</span></div>)}
      </div>
      <div className="stats-grid" style={{ marginTop: 16 }}>
        <section className="card">
          <h2>{t.t("byWeek")}</h2>
          {weeks.length === 0 ? <p className="sub">{t.t("nothingYet")}</p> : (
            <div className="meters">
              {weeks.map((w, i) => (
                <div className="meter" key={w.weekStart} style={{ "--i": i } as CSSProperties}>
                  <span>{w.label}</span>
                  <Bar value={w.completion} label={w.label} />
                  <span className="num">{w.minutesLabel}</span>
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="card">
          <h2>{t.t("byKind")}</h2>
          {kinds.length === 0 ? <p className="sub">{t.t("nothingYet")}</p> : (
            <div className="meters">
              {kinds.map((k, i) => (
                <div className="meter" key={k.kind} style={{ "--i": i } as CSSProperties}>
                  <span>{k.title}</span>
                  <Bar value={k.share} label={k.title} />
                  <span className="num">{k.label}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
      <Awards />
    </>
  );
}
