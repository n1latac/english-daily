// Quiet notes on Today (P3-2): "you do less than planned" and the monthly level check offer.
import { useRef, useState } from "react";
import { addDays } from "../engine";
import { RECHECK_QUESTIONS, SNOOZE_DAYS, lastChecked, recheckDue } from "../engine";
import { KEYS, readKey, writeKey } from "../storage";
import { useApp } from "../state/context";
import { useAdaptation } from "./useAdaptation";
import { EASE, play } from "../components/motion";

const HINT_DAYS = 14;

/** A card that fades and folds up (180ms) before it is taken away. */
function useLeave() {
  const el = useRef<HTMLDivElement>(null);
  const leave = (done: () => void) => {
    const a = play(el.current, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-6px) scale(.98)" }], { duration: 180, easing: EASE.in, fill: "forwards" });
    if (a) a.onfinish = done; else done();
  };
  return { el, leave };
}

/** Real minutes stay under the plan for weeks: the days got shorter; offer to change the time. */
export function ShortHint() {
  const { t, todayKey } = useApp();
  const ad = useAdaptation(todayKey);
  const [snoozed, setSnoozed] = useState(() => {
    const s = readKey<string>(KEYS.adaptHint);
    return !!s && todayKey < addDays(s, HINT_DAYS);
  });
  const { el, leave } = useLeave();
  if (snoozed || !ad.reasons.some((r) => r.type === "short")) return null;
  return (
    <div className="ad-hint card" role="note" data-testid="ad-short" ref={el}>
      <b>{t.t("ad.short.h")}</b>
      <p>{t.t("ad.short.p")}</p>
      <div className="row">
        <a className="pill is-primary" href="#settings">{t.t("ad.short.go")}</a>
        <button type="button" className="pill ghost" onClick={() => leave(() => { writeKey(KEYS.adaptHint, todayKey); setSnoozed(true); })}>{t.t("ad.short.no")}</button>
      </div>
    </div>
  );
}

/** About a month after the last level check: a card, not a popup; "Later" asks again in a week. */
export function RecheckOffer() {
  const { t, profile, todayKey, updateProfile, notify } = useApp();
  const [gone, setGone] = useState(false);
  const { el, leave } = useLeave();
  if (gone || !recheckDue(profile, todayKey)) return null;
  const later = () => leave(() => {
    setGone(true);
    updateProfile({ recheck: { ...(profile.recheck ?? {}), last: lastChecked(profile), snooze: addDays(todayKey, SNOOZE_DAYS) } });
    notify(t.t("rc.later.toast"));
  });
  return (
    <div className="ad-hint ad-recheck card" role="note" data-testid="recheck-offer" ref={el}>
      <span className="ad-dots" aria-hidden="true"><i /><i /><i /></span>
      <div>
        <b>{t.t("rc.offer.h")}</b>
        <p>{t.t("rc.offer.p", { n: RECHECK_QUESTIONS.maxQuestions, level: profile.level })}</p>
        <div className="row">
          <a className="pill is-primary" href="#recheck" data-testid="recheck-start">{t.t("rc.start")}</a>
          <button type="button" className="pill ghost" data-testid="recheck-later" onClick={later}>{t.t("rc.later")}</button>
        </div>
      </div>
    </div>
  );
}
