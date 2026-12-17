import { planMinutes } from "../engine";
import type { DayPlan } from "../types";
import { useApp } from "../state/context";

/** Warm note over a soft-return day (P2-5): no reproach, just a shorter way back in. */
export default function SoftReturn({ plan }: { plan: DayPlan }) {
  const { t } = useApp();
  if (!plan.soft) return null;
  return (
    <div className="soft-note" role="note">
      <span className="soft-mark" aria-hidden="true"><i /><i /><i /></span>
      <div>
        <b>{t.t("mo.softTitle")}</b>
        <p>{t.t("mo.softText", { min: t.t("min", { n: planMinutes(plan) }) })}</p>
      </div>
    </div>
  );
}
