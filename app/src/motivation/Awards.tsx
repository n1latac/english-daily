import type { CSSProperties } from "react";
import { useApp } from "../state/context";
import { useAwards } from "../state/motivation";
import Station from "./Station";

/** Achievements as stations of a route (P2-5): reached ones are lit, the rest show how close they are. */
export default function Awards() {
  const { t } = useApp();
  const { rows, earned, total } = useAwards();
  return (
    <section className="card awards">
      <div className="plan-h"><h2>{t.t("mo.awards")}</h2><span>{t.t("mo.awardsSub", { n: earned, total })}</span></div>
      <ol className="aw-list">
        {rows.map((r, i) => (
          <li key={r.id} className={r.earned ? "on" : ""} style={{ "--i": i, "--p": r.progress[0] / r.progress[1] } as CSSProperties}>
            <Station on={r.earned} />
            <span className="aw-txt">
              <b>{r.title}</b>
              <small>{r.desc}</small>
              {r.earned ? <em>{r.dateLabel}</em> : r.progressLabel && <span className="aw-prog"><span className="bar"><span /></span><em>{r.progressLabel}</em></span>}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
