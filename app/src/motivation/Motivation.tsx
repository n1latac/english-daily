// App-level motivation layer (P2-5): the weekly report on the first open of a week and the
// «station lights up» celebration for new achievements. At most one of them per open of the app
// (state/sheets.ts has the queue and its priority); an award that has to wait is announced by a
// quiet toast and celebrated on a later open.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { addDays } from "../engine";
import type { AchievementId } from "../engine";
import { useApp } from "../state/context";
import { useAwards, useFreshAwards, useWeekReport } from "../state/motivation";
import Sheet from "../components/Sheet";
import { announce } from "../components/announce";
import { EASE, play, sparks, vibrate } from "../components/motion";
import Station from "./Station";
import { nextSheet, sheetOpen, type AutoSheet } from "../state/sheets";

/** Ask the layer to open a week's report (the «Last week» button on Today). */
export const REPORT_EVENT = "english-daily:report";
export function openReport(weekStart: string) {
  dispatchEvent(new CustomEvent(REPORT_EVENT, { detail: weekStart }));
}

export default function Motivation() {
  const { todayKey, profile, status, notify, t } = useApp();
  const { list } = useAwards();
  const { fresh, added, clear } = useFreshAwards(list, todayKey, profile.placedAt);
  const rep = useWeekReport();
  // the level-test station is earned in the onboarding: it waits for the first tick of the day, so the
  // first plan is not covered by a sheet, and then lights up together with «First step»
  const hold = fresh.length > 0 && fresh.every((id) => id === "placement") && status(todayKey) === "none";
  const [sheet, setSheet] = useState<AutoSheet | null>(sheetOpen.get);

  useEffect(() => {
    const on = (e: Event) => rep.open((e as CustomEvent<string>).detail);
    addEventListener(REPORT_EVENT, on);
    return () => removeEventListener(REPORT_EVENT, on);
  }, [rep]);

  // the queue: one auto sheet per open, by priority
  const due: AutoSheet[] = [...(rep.due ? ["report" as const] : []), ...(fresh.length && !hold ? ["award" as const] : [])];
  const pick = nextSheet(due, sheetOpen.get() !== null);
  useEffect(() => {
    if (!pick) return;
    sheetOpen.take(pick);
    setSheet(pick);
    if (pick === "report" && rep.due) rep.open(rep.due);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pick]);

  // an award earned after this open's sheet: a quiet toast now, the celebration next time
  useEffect(() => {
    if (!added.length || hold || pick === "award" || sheet === "award" || sheetOpen.get() === null) return;
    notify(t.t("mo.announce", { x: added.map((id) => t.any(`aw.${id}`)).join(", ") }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [added]);

  return <>
    <ReportSheet rep={rep} />
    <AwardSheet ids={sheet === "award" ? fresh : []} onClose={() => { clear(); setSheet(null); }} />
  </>;
}

function ReportSheet({ rep }: { rep: ReturnType<typeof useWeekReport> }) {
  const { t, content } = useApp();
  const r = rep.report;
  const last = useRef(r);
  if (r) last.current = r;
  const x = r ?? last.current; // keep the content while the sheet slides away
  const days = rep.days;
  const max = Math.max(1, ...days);
  const diff = x ? x.minutes - x.prevMinutes : 0;
  const vs = !x ? "" : !x.prevMinutes && !x.minutes ? "" : !x.prevMinutes ? t.t("mo.vsFirst")
    : Math.abs(diff) < 5 ? t.t("mo.vsSame") : diff > 0 ? t.t("mo.vsMore", { n: diff }) : t.t("mo.vsLess", { n: -diff });
  const topic = x?.topicId ? content.topics.find((tp) => tp.id === x.topicId) : undefined;
  const kind = x?.bestKind ? (x.bestKind === "custom" ? t.t("de.custom") : t.any(`ak.${x.bestKind}`)) : "";
  const dows = t.dows();
  return (
    <Sheet open={!!r} onClose={rep.close} closeLabel={t.t("mo.close")} title={t.t("mo.week")}
      sub={x ? t.t("mo.weekSub", { from: t.short(x.weekStart), to: t.short(addDays(x.weekStart, 6)) }) : undefined}>
      {x && <div className="report">
        <div className="rep-nums">
          <div style={{ "--i": 0 } as CSSProperties}><b>{x.minutes}</b><span>{t.t("mo.minutes")}</span></div>
          <div style={{ "--i": 1 } as CSSProperties}><b>{x.activeDays}<small>/{x.plannedDays}</small></b><span>{t.t("mo.days")}</span></div>
          <div style={{ "--i": 2 } as CSSProperties}><b>{x.phrases}</b><span>{t.t("mo.phrases")}</span></div>
        </div>
        <div className="rep-days" aria-hidden="true">
          {days.map((m, i) => (
            <div key={i} style={{ "--i": i } as CSSProperties} title={t.t("mo.dayMin", { d: dows[i], n: m })}>
              <span className={m ? "on" : ""} style={{ "--h": m ? Math.max(.08, m / max) : 0 } as CSSProperties} />
              <small>{dows[i]}</small>
            </div>
          ))}
        </div>
        <ul className="rep-lines">
          {vs && <li style={{ "--i": 0 } as CSSProperties}>{vs}</li>}
          {x.minutes >= x.goal && <li style={{ "--i": 1 } as CSSProperties} className="hit">{t.t("mo.goalHit")}</li>}
          {kind && <li style={{ "--i": 2 } as CSSProperties}>{t.t("mo.best", { x: kind.toLowerCase() })}</li>}
          {topic && <li style={{ "--i": 3 } as CSSProperties}>{t.t("mo.topic", { x: t.l(topic.title) })}</li>}
        </ul>
        <div className="rep-tip">
          <span className="card-label">{t.t("mo.tipLabel")}</span>
          <p>{t.any(`mo.tip.${x.tip}`)}</p>
        </div>
        <button type="button" className="pill is-primary rep-go" onClick={rep.close}>{t.t("mo.thanks")}</button>
      </div>}
    </Sheet>
  );
}

function AwardSheet({ ids, onClose }: { ids: AchievementId[]; onClose(): void }) {
  const { t } = useApp();
  const last = useRef(ids);
  if (ids.length) last.current = ids;
  const shown = ids.length ? ids : last.current;
  const hero = useRef<HTMLDivElement>(null), layer = useRef<HTMLDivElement>(null);
  const open = ids.length > 0;

  useEffect(() => {
    if (!open) return;
    announce(t.t("mo.announce", { x: ids.map((id) => t.any(`aw.${id}`)).join(", ") }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useLayoutEffect(() => {
    if (!open) return;
    // the sheet slides up (440ms), then the station lights: sparks fly from it once
    const h = setTimeout(() => {
      const st = hero.current?.querySelector(".station");
      sparks(layer.current, st);
      play(st, [{ transform: "scale(1)" }, { transform: "scale(1.12)", offset: .4 }, { transform: "scale(1)" }], { duration: 480, delay: 380, easing: EASE.pop });
      vibrate(12);
    }, 420);
    return () => clearTimeout(h);
  }, [open]);

  const [first, ...others] = shown;
  const rest = others.slice(0, 3), hidden = others.length - rest.length;
  return (
    <Sheet open={open} onClose={onClose} closeLabel={t.t("mo.close")}
      title={shown.length > 1 ? t.t("mo.newAwards", { n: shown.length }) : t.t("mo.newAward")} sub={shown.length > 1 ? t.t("mo.newAwardsSub") : t.t("mo.newAwardSub")}>
      {first && <div className="award-new">
        <div className="award-hero" ref={hero}>
          <span className="route l" /><span className="route r" />
          <Station on lit size="lg" />
          <div className="sparks" ref={layer} aria-hidden="true" />
        </div>
        <h4>{t.any(`aw.${first}`)}</h4>
        <p>{t.any(`aw.${first}.d`)}</p>
        {rest.length > 0 && <ul className="award-more">
          {rest.map((id, i) => (
            <li key={id} style={{ "--i": i } as CSSProperties}><Station on lit /><span><b>{t.any(`aw.${id}`)}</b><small>{t.any(`aw.${id}.d`)}</small></span></li>
          ))}
        </ul>}
        {hidden > 0 && <a className="link-btn award-all" href="#stats" onClick={onClose}>{t.t("mo.moreAwards", { n: hidden })}</a>}
        <button type="button" className="pill is-primary" data-testid="award-ok" onClick={onClose}>{t.t("mo.nice")}</button>
      </div>}
    </Sheet>
  );
}
