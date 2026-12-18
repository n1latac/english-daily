// View helpers for the Phrases screen (P2-3).
import type { DateKey } from "../types";
import { daysBetween } from "../engine";
import { nextInterval, SRS_ACTIVITIES, type Card, type Grade } from "../srs";
import type { T } from "../i18n";
import type { AppState } from "./context";

/** «now», «3 д», «2 мес», «1 г». */
export function ivlLabel(t: T, days: number): string {
  if (days <= 0) return t.t("ph.now");
  if (days < 30) return t.t("ph.ivlD", { n: days });
  if (days < 365) return t.t("ph.ivlM", { n: Math.round(days / 30) });
  return t.t("ph.ivlY", { n: Math.round((days / 365) * 10) / 10 });
}

/** «сейчас», «завтра», «через 2 дня», «через 3 месяца»: the whole phrase, with the plural of the interface language. */
export function ivlFull(t: T, days: number): string {
  if (days <= 0) return t.t("ph.ivlNow");
  if (days === 1) return t.t("ph.ivlTomorrow");
  if (days < 30) return t.t("ph.ivlIn", { n: days, unit: t.days(days) });
  if (days < 365) { const n = Math.round(days / 30); return t.t("ph.ivlIn", { n, unit: t.months(n) }); }
  const n = Math.max(1, Math.round(days / 365));
  return t.t("ph.ivlIn", { n, unit: t.years(n) });
}

/** The same in few letters for a narrow phone: «сейчас», «завтра», «2 д». */
export function ivlCompact(t: T, days: number): string {
  if (days <= 0) return t.t("ph.ivlNow");
  if (days === 1) return t.t("ph.ivlTomorrow");
  return ivlLabel(t, days);
}

export function gradeLabels(t: T, card: Card): { grade: Grade; label: string; ivl: string; short: string; aria: string }[] {
  return ([1, 2, 3, 4] as Grade[]).map((g) => {
    const days = nextInterval(card, g);
    const label = t.any(`ph.g${g}`);
    const ivl = ivlFull(t, days);
    return { grade: g, label, ivl, short: ivlCompact(t, days), aria: t.t("ph.gradeAria", { g: label, when: ivl }) };
  });
}

/** When a card is due, for the list. */
export function dueLabel(t: T, card: Card, today: DateKey): string {
  if (card.state === "new") return t.t("ph.new");
  const n = daysBetween(today, card.due);
  return n <= 0 ? t.t("ph.dueToday") : t.t("ph.dueIn", { n: ivlLabel(t, n) });
}

/** «I'm running late» → «I'm r… l…»: a hint for the say-aloud mode when a card has no translation. */
export function firstLetters(s: string): string {
  return s.split(/\s+/).map((w, i) => (i === 0 || w.length < 3 ? w : `${w[0]}…`)).join(" ");
}

/** Ticks today's «review your phrases» task, if the plan has one. Returns true when it marked something. */
export function markReviewDone(app: Pick<AppState, "plan" | "history" | "todayKey" | "toggle">): boolean {
  const items = app.plan(app.todayKey).items.filter((i) => SRS_ACTIVITIES.includes(i.activityId));
  const open = items.filter((i) => !app.history[app.todayKey]?.done[i.activityId]);
  for (const i of open) app.toggle(app.todayKey, i.activityId, true);
  return open.length > 0;
}
