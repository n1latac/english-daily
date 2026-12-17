// «Why this plan» (P3-2): in plain words, what the plan has been adjusted for.
import type { CSSProperties } from "react";
import { useApp } from "../state/context";
import { useAdaptation } from "./useAdaptation";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export default function WhyPlan({ style }: { style?: CSSProperties }) {
  const { t, profile, todayKey } = useApp();
  const ad = useAdaptation(todayKey);
  const off = profile.adapt === false;
  const lines = ad.reasons.map((r, i) => {
    const text =
      r.type === "weak" ? t.t("ad.why.weak", { x: cap(t.any(`skill.${r.skill}`)) })
      : r.type === "skipped" ? t.t("ad.why.skipped", { x: t.any(`ak.${r.kind}`) })
      : r.type === "short" ? t.t("ad.why.short", { n: Math.round(r.ratio * 100) })
      : r.type === "writing" ? t.t("ad.why.writing")
      : t.t("ad.why.backlog");
    return <li key={`${r.type}${i}`} style={{ "--i": i } as CSSProperties}>{text}</li>;
  });
  return (
    <section className="card why-plan" style={style} data-testid="why-plan">
      <h2>{t.t("ad.why")}</h2>
      <p className="note">{t.t("ad.why.lead")}</p>
      {off ? <p>{t.t("ad.why.off")}</p> : lines.length ? <ul className="ad-why">{lines}</ul> : <p>{t.t("ad.why.none")}</p>}
      <a className="pill" href="#settings">{t.t("openSettings")}</a>
    </section>
  );
}
