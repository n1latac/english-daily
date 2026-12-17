import type { CSSProperties } from "react";
import { useApp } from "../state/context";
import { usePlanView } from "../state/views";
import Bar from "../components/Bar";
import PlanSwitch from "./PlanSwitch";
import WhyPlan from "../adapt/WhyPlan";

export default function PlanView() {
  const { t } = useApp();
  const v = usePlanView();
  const nowIdx = v.stages.findIndex((s) => s.now);
  return (
    <>
      <div className="screen-head"><h1 className="h1">{t.t("tab.plan")}</h1><PlanSwitch at={0} /></div>
      <div className="plan-screen">
        <section className="card wide">
          <h2>{v.title}</h2>
          {v.progressLabel && <p className="progress-label">{v.progressLabel}</p>}
          <Bar value={v.progress} label={v.progressLabel || v.title} />
          {v.stages.length === 0 ? <p className="sub">{t.t("targetReached")}</p> : (
            <ol className="stages">
              {v.stages.map((s, i) => (
                <li key={s.key} className={`stage${s.now ? " now" : nowIdx >= 0 && i < nowIdx ? " done" : ""}`} style={{ "--i": i } as CSSProperties}>
                  <i aria-hidden="true" />
                  <div>
                    <div className="range">{s.range}</div>
                    <h3>{s.title}</h3>
                    <div className="dates">{s.dates}</div>
                    <ul>{s.skills.map((x) => <li key={x}>{x}</li>)}</ul>
                    <div className="goal">{s.milestone}</div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="card">
          <h2>{t.t("typicalWeek")}</h2>
          <ul className="rows">
            {v.week.map((d, i) => <li key={d.k} className={d.isToday ? "now" : ""} style={{ "--i": i } as CSSProperties}><b>{d.head}</b>{d.body}</li>)}
          </ul>
        </section>

        <WhyPlan />

        <section className="card">
          <h2>{t.t("upcomingTopics")}</h2>
          <ul className="rows">
            {v.topics.map((x) => <li key={x.w} className={x.now ? "now" : ""}><b>{x.title}</b>{x.head}</li>)}
          </ul>
        </section>

        <section className="card">
          <h2>{t.t("profile")}</h2>
          <dl className="kv">{v.profileRows.map(([k, val]) => [<dt key={`k${k}`}>{k}</dt>, <dd key={`v${k}`}>{val}</dd>])}</dl>
          <p className="note">{t.t("profileNote")}</p>
          <a className="pill" href="#settings">{t.t("openSettings")}</a>
        </section>

      </div>
    </>
  );
}
