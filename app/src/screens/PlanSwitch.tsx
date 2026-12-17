import type { CSSProperties } from "react";
import { useApp } from "../state/context";

/**
 * «Маршрут | Статистика» at the top of the Plan and Stats screens: Stats lives inside the «План» tab,
 * so the bottom bar keeps four tabs with «Фразы» added. The thumb slides in from the other side.
 */
export default function PlanSwitch({ at }: { at: 0 | 1 }) {
  const { t } = useApp();
  return (
    <nav className="seg-ctl plan-switch is-moved" aria-label={t.t("tab.plan")} style={{ "--at": at, "--from": 1 - at, "--n": 2 } as CSSProperties}>
      <a href="#plan" aria-current={at === 0 ? "page" : undefined}>{t.t("ph.route")}</a>
      <a href="#stats" aria-current={at === 1 ? "page" : undefined}>{t.t("tab.stats")}</a>
    </nav>
  );
}
