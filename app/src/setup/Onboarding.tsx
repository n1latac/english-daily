// First-run wizard (P1-4). Each step is a stop on the learner's own line: the line fills
// toward the next stop as they go, and the last step shows the first week laid on it.
import { lazy, Suspense, useCallback, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Content, DateKey, GoalId, Level, Profile, SkillSnapshot, UiLang, WeekendStyle } from "../types";
import { addDays, buildDay, dowOf, planMinutes, skillsFrom, stageFor, topicFor, withStarter } from "../engine";
import { makeT, type T } from "../i18n";
import { defaultProfile, guessLang, langKnown, newId, PROFILE_VERSION } from "../profile";
import { GOAL_TAGS, nextLevel, RECOMMENDED, UI_LANGS } from "../options";
import type { PlacementResult } from "../placement";
import Icon from "../components/Icon";
import { reducedMotion, useFirstShow } from "../components/motion";
import { SYNC_ENABLED } from "../sync/config";
import {
  Chips, DaysPicker, GoalsPicker, LangPicker, LevelPicker, MinutesPicker, Options, TargetPicker,
  TOOLS, TOPIC_TAGS, tagName, toolName, WeekendPicker, weeklyHours,
} from "./fields";

const PlacementRun = lazy(() => import("./Placement").then((m) => ({ default: m.PlacementRun })));
const PlacementSummary = lazy(() => import("./Placement").then((m) => ({ default: m.PlacementSummary })));

/**
 * The steps (UX audit, proposal 1: 7 → 5). «Language» is only asked when the browser speaks none of
 * ours (the switch stays in the header), and the start date sits on the first-week step: today by
 * default, «another date» next to it. The list is fixed when the wizard opens, so switching the
 * language on the way never shifts the step the learner is on.
 */
export const ALL_STEPS = ["lang", "goals", "level", "time", "interests", "preview"] as const;
type Step = (typeof ALL_STEPS)[number];
export const stepsFor = (askLang: boolean): readonly Step[] => (askLang ? ALL_STEPS : ALL_STEPS.slice(1));

interface Draft {
  uiLang: UiLang;
  goals: GoalId[];
  levelMode: "test" | "self" | null;
  levelSet: boolean;
  level: Level;
  targetLevel: Level;
  minutesPerDay: number;
  schedule: number[];
  weekendStyle: WeekendStyle;
  interests: string[];
  interestsTouched: boolean;
  tools: string[];
  startDate: DateKey;
  /** Weak and strong skills from the level test: the plan leans on them (P3-2). */
  skills?: SkillSnapshot;
}

const v = (o: Record<string, string | number>) => o as CSSProperties;
const instant = () => reducedMotion() || typeof document.body.animate !== "function";

/** The progress line: stops for every step, the filled part grows to the current one. */
function Route({ t, at, steps }: { t: T; at: number; steps: readonly Step[] }) {
  return (
    <div className="route" role="progressbar" aria-label={t.t("ob.route")} aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={at + 1}
      aria-valuetext={`${t.t("ob.step", { n: at + 1, total: steps.length })} · ${t.any(`ob.s.${steps[at]}`)}`} style={v({ "--n": steps.length })}>
      <span className="route-track" aria-hidden="true"><span className="route-fill" style={v({ "--p": at / (steps.length - 1) })} /></span>
      <ol aria-hidden="true">
        {steps.map((s, i) => (
          <li key={s} className={i < at ? "done" : i === at ? "now" : ""}>
            <i key={i === at ? "now" : "x"} /><span>{t.any(`ob.s.${s}`)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The interface language, always at hand in the header: RU · UK · EN. */
function LangSwitch({ t, value, onChange }: { t: T; value: UiLang; onChange(l: UiLang): void }) {
  return (
    <div className="seg-ctl sm ob-lang" role="group" aria-label={t.t("set.lang")} style={v({ "--at": UI_LANGS.indexOf(value), "--n": UI_LANGS.length })}>
      {UI_LANGS.map((l) => (
        <button key={l} type="button" lang={l} aria-pressed={l === value} data-testid={`ob-lang-${l}`} onClick={() => onChange(l)}>{l.toUpperCase()}</button>
      ))}
    </div>
  );
}

function Head({ t, step, total, title, sub }: { t: T; step: number; total: number; title: string; sub?: string }) {
  return (
    <div className="ob-head">
      <span className="overline">{t.t("ob.step", { n: step + 1, total })}</span>
      <h1 className="h1">{title}</h1>
      {sub && <p className="sub">{sub}</p>}
    </div>
  );
}

/** The first week on a vertical line: each day a stop with its tasks. */
export function WeekPreview({ t, p, content }: { t: T; p: Profile; content: Content }) {
  const days = Array.from({ length: 7 }, (_, i) => buildDay(p, addDays(p.startDate, i), content));
  const title = (id: string) => { const a = content.activities.find((x) => x.id === id); return a ? t.l(a.title) : id; };
  const topic = topicFor(p, p.startDate, content);
  return (
    <>
      {topic && (
        <div className="card topic">
          <span className="card-label">{t.t("topicWeek")}</span>
          <span className="quote">{t.l(topic.title)}</span>
          <p className="sub">{t.l(topic.hint)}</p>
        </div>
      )}
      <ol className="pv">
        {days.map((d, i) => (
          <li key={d.date} className={`pv-day ${d.kind}`} data-testid="preview-day" data-date={d.date} data-minutes={planMinutes(d)} style={v({ "--i": i })}>
            <i aria-hidden="true" />
            <div>
              <b>{t.weekdayLong(d.date)}, {t.dayMonth(d.date)}</b>
              <span className="pv-meta">{t.kind(d.kind)}{d.items.length ? ` · ${t.t("min", { n: planMinutes(d) })}` : ""}</span>
              {d.items.length > 0 && <span className="pv-items">{d.items.map((x) => title(x.activityId)).join(" · ")}</span>}
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}

/**
 * When the plan starts, on the first-week step: «today» unless changed. «Another date» opens the
 * quick choices (tomorrow, Monday) and a date field.
 */
function StartWhen({ t, todayKey, value, open, onOpen, onChange }: {
  t: T; todayKey: DateKey; value: DateKey; open: boolean; onOpen(): void; onChange(k: DateKey): void;
}) {
  const toMon = (8 - dowOf(todayKey)) % 7 || 7;
  const opts: [string, DateKey][] = [["today", todayKey], ["tomorrow", addDays(todayKey, 1)], ["monday", addDays(todayKey, toMon)]];
  const named = opts.find(([, k]) => k === value)?.[0];
  if (!open) {
    return (
      <p className="ob-when" data-testid="start-when" data-date={value}>
        <span>{t.t("ob.start.at")} <b>{named ? t.any(`ob.start.${named}`).toLowerCase() : t.dayTitle(value)}</b></span>
        <button type="button" className="link" data-testid="start-other" onClick={onOpen}>{t.t("ob.start.other").toLowerCase()}</button>
      </p>
    );
  }
  return (
    <div className="ob-more ob-when-pick">
      <h2>{t.t("ob.start.h")}</h2>
      <Options items={opts.map(([n]) => n)} value={named ?? null} label={t.t("set.start")} testid="start"
        onChange={(n) => onChange(opts.find(([x]) => x === n)![1])}
        title={(n) => t.any(`ob.start.${n}`)} hint={(n) => t.dayTitle(opts.find(([x]) => x === n)![1])} />
      <label className={`date-field${named ? "" : " is-on"}`}>
        <span>{t.t("ob.start.other")}</span>
        <input type="date" value={value} min={todayKey} onChange={(e) => e.target.value && onChange(e.target.value)} />
      </label>
    </div>
  );
}

export default function Onboarding({ content, todayKey, onFinish, first = false }: { content: Content | null; todayKey: DateKey; onFinish(p: Profile): void; first?: boolean }) {
  const id = useMemo(newId, []);
  const [d, setD] = useState<Draft>(() => ({
    uiLang: guessLang(), goals: [], levelMode: null, levelSet: false, level: "A2", targetLevel: "B1",
    minutesPerDay: RECOMMENDED.minutesPerDay, schedule: [...RECOMMENDED.schedule], weekendStyle: RECOMMENDED.weekendStyle,
    interests: [], interestsTouched: false, tools: [], startDate: todayKey,
  }));
  const STEPS = useMemo(() => stepsFor(!langKnown()), []);
  const [step, setStep] = useState(0);
  const [otherDate, setOtherDate] = useState(false);
  const [dir, setDir] = useState(1);
  const [leaving, setLeaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [res, setRes] = useState<PlacementResult | null>(null);
  const [retake, setRetake] = useState(0);
  const pane = useRef<HTMLElement>(null);
  const firstStep = useFirstShow(step) && first;
  const t = useMemo(() => makeT(d.uiLang), [d.uiLang]);
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));

  // leave 180ms toward the past, then the next step comes in from the side of travel (MOTION.md rule 3)
  const go = (to: number) => {
    if (to < 0 || to >= STEPS.length || leaving) return;
    const s = STEPS[to];
    if (s === "interests" && !d.interestsTouched) set({ interests: [...new Set(d.goals.flatMap((g) => GOAL_TAGS[g]))] });
    setDir(to > step ? 1 : -1);
    if (instant()) { setStep(to); return; }
    setLeaving(true);
    setTimeout(() => { setLeaving(false); setStep(to); scrollTo({ top: 0 }); }, 180);
  };

  const profile = (): Profile => ({
    version: PROFILE_VERSION, id, uiLang: d.uiLang, level: d.level, targetLevel: d.targetLevel,
    goals: d.goals, interests: d.interests, minutesPerDay: d.minutesPerDay, schedule: d.schedule,
    weekendStyle: d.weekendStyle, startDate: d.startDate, tools: d.tools,
    adaptSince: todayKey,
    ...(d.levelMode === "test" && d.levelSet ? { placedAt: todayKey, ...(d.skills ? { skills: d.skills } : {}) } : {}),
  });
  const skip = () => onFinish({ ...defaultProfile(todayKey, d.uiLang), id });
  const finish = () => { location.hash = "#today"; onFinish(profile()); };

  const onResult = useCallback((r: PlacementResult) => setRes(r), []);
  const cur: Step = STEPS[step];
  const canNext = cur === "goals" ? d.goals.length > 0 : cur === "level" ? d.levelSet && !testing : cur === "preview" ? !!content : true;

  let body: ReactNode;
  switch (cur) {
    case "lang":
      body = <>
        <Head t={t} step={step} total={STEPS.length} title={t.t("ob.lang.h")} sub={t.t("ob.lang.sub")} />
        <LangPicker value={d.uiLang} onChange={(l) => set({ uiLang: l })} label={t.t("set.lang")} />
      </>;
      break;
    case "goals":
      body = <>
        <Head t={t} step={step} total={STEPS.length} title={t.t("ob.goals.h")} sub={t.t("ob.goals.sub")} />
        <GoalsPicker t={t} value={d.goals} onChange={(g) => set({ goals: g })} />
      </>;
      break;
    case "level":
      if (testing && !res) {
        body = <PlacementRun key={retake} t={t} lang={d.uiLang} seed={`${id}:${retake}`} onDone={onResult} onQuit={() => setTesting(false)} />;
      } else if (testing && res) {
        body = <PlacementSummary t={t} r={res}
          onAccept={(level, target) => { set({ level, targetLevel: target, levelSet: true, skills: skillsFrom(res, todayKey) }); setTesting(false); }}
          onRetake={() => { setRes(null); setRetake((n) => n + 1); }} />;
      } else {
        body = <>
          <Head t={t} step={step} total={STEPS.length} title={t.t("ob.level.h")} sub={t.t("ob.level.sub")} />
          <Options items={["test", "self"] as const} value={d.levelMode} label={t.t("p.level")} testid="level-mode"
            onChange={(m) => { set({ levelMode: m }); if (m === "test") { setRes(null); setTesting(true); } }}
            title={(m) => t.any(`ob.level.${m}`)} hint={(m) => t.any(`ob.level.${m}Hint`)}
            extra={(m) => m === "test" && d.levelMode === "test" && d.levelSet ? <span className="opt-tag">{d.level}</span> : null} />
          {d.levelMode === "self" && (
            <div className="ob-more">
              <h2>{t.t("ob.level.now")}</h2>
              <LevelPicker t={t} value={d.levelSet ? d.level : null} label={t.t("ob.level.now")}
                onChange={(l) => set({ level: l, targetLevel: nextLevel(l), levelSet: true })} />
            </div>
          )}
          {d.levelSet && (
            <div className="ob-more">
              <h2>{t.t("ob.target")}</h2>
              <p className="hint">{t.t("ob.targetHint")}</p>
              <TargetPicker t={t} level={d.level} value={d.targetLevel} onChange={(l) => set({ targetLevel: l })} />
            </div>
          )}
        </>;
      }
      break;
    case "time":
      body = <>
        <Head t={t} step={step} total={STEPS.length} title={t.t("ob.time.h")} sub={t.t("ob.time.sub")} />
        <MinutesPicker t={t} value={d.minutesPerDay} onChange={(m) => set({ minutesPerDay: m })} />
        <div className="ob-more">
          <h2>{t.t("ob.days")}</h2>
          <DaysPicker t={t} value={d.schedule} onChange={(s) => set({ schedule: s })} />
        </div>
        {(d.schedule.includes(0) || d.schedule.includes(6)) && (
          <div className="ob-more">
            <h2>{t.t("ob.weekend")}</h2>
            <WeekendPicker t={t} value={d.weekendStyle} onChange={(w) => set({ weekendStyle: w })} />
          </div>
        )}
        <p className="ob-total">{weeklyHours(t, d.minutesPerDay, d.schedule, d.weekendStyle)}</p>
      </>;
      break;
    case "interests":
      body = <>
        <Head t={t} step={step} total={STEPS.length} title={t.t("ob.interests.h")} sub={t.t("ob.interests.sub")} />
        <Chips items={TOPIC_TAGS} value={d.interests} onChange={(x) => set({ interests: x, interestsTouched: true })} label={t.t("set.interests")} name={tagName(t)} testid="interest" />
        <div className="ob-more">
          <h2>{t.t("ob.tools")}</h2>
          <p className="hint">{t.t("ob.toolsHint")}</p>
          <Chips items={TOOLS} value={d.tools} onChange={(x) => set({ tools: x })} label={t.t("set.tools")} name={toolName(t)} testid="tool" />
        </div>
      </>;
      break;
    case "preview": {
      // a new learner's deck is empty: the week shows the in-app starter phrases it will open with
      const p = withStarter(profile(), 0);
      const st = content ? stageFor(p, p.startDate, content) : null;
      body = <>
        <Head t={t} step={step} total={STEPS.length} title={t.t("ob.preview.h")}
          sub={st?.etaDate ? t.t("ob.preview.eta", { level: p.level, target: p.targetLevel, eta: t.dayMonth(st.etaDate) }) : undefined} />
        <StartWhen t={t} todayKey={todayKey} value={d.startDate} open={otherDate} onOpen={() => setOtherDate(true)} onChange={(k) => set({ startDate: k })} />
        {content ? <WeekPreview t={t} p={p} content={content} /> : <div className="loading" aria-busy="true"><i /><span className="sr">{t.t("ob.preview.wait")}</span></div>}
      </>;
      break;
    }
  }

  const testView = cur === "level" && testing;
  return (
    <div className="ob" lang={d.uiLang} data-testid="onboarding" data-step={cur}>
      {/* the step line sits in the header landmark too, so all content is inside landmarks */}
      <header>
        <div className="ob-top">
          <span className="logo">
            <svg viewBox="0 0 34 18" aria-hidden="true"><path d="M2 9h30" stroke="var(--c-accent)" strokeWidth="5" strokeLinecap="round" /><circle cx="17" cy="9" r="6" fill="var(--c-surface)" stroke="var(--c-ink)" strokeWidth="3" /></svg>
            English Daily
          </span>
          <span className="ob-top-end">
            <LangSwitch t={t} value={d.uiLang} onChange={(l) => set({ uiLang: l })} />
            {cur !== "preview" && <button type="button" className="link" data-testid="ob-skip" onClick={skip}>{t.t("ob.skip")}</button>}
          </span>
        </div>
        <Route t={t} at={step} steps={STEPS} />
      </header>
      <main ref={pane} key={step} className={`ob-step${firstStep ? " is-first" : ""}${leaving ? " is-leaving" : ""}${testView ? " is-test" : ""}`} style={v({ "--dir": dir })}>
        <Suspense fallback={<div className="loading" aria-busy="true"><i /></div>}>{body}</Suspense>
      </main>
      {!testView && (
        <footer className="ob-foot">
          {step > 0 ? <button type="button" className="icon-btn back" onClick={() => go(step - 1)} aria-label={t.t("ob.back")}><Icon name="left" /></button>
            : SYNC_ENABLED ? <a className="ob-signin" href="#account" data-testid="ob-signin" aria-label={t.t("acc.have")}><small>{t.t("acc.have1")}</small><b>{t.t("acc.have2")}</b></a> : <span />}
          {cur === "preview"
            ? <button type="button" className="pill is-primary go" disabled={!canNext} data-testid="ob-finish" onClick={finish}>{t.t("ob.go")}<Icon name="right" /></button>
            : <button type="button" className="pill is-primary go" disabled={!canNext} data-testid="ob-next" onClick={() => go(step + 1)}>{t.t("ob.next")}<Icon name="right" /></button>}
        </footer>
      )}
    </div>
  );
}
