// Monthly level re-check (P3-2) at #recheck: a short test around the current level (10–12 questions,
// the same engine as the placement test). The result refreshes the skills the plan leans on.
// The level never moves by itself: a step up is a small celebration (a new station of the route),
// a step down is told plainly and calmly; either way the learner chooses.
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { LEVELS, type Level } from "../types";
import { RECHECK_QUESTIONS, addDays, lastChecked, proposed, skillsFrom, SNOOZE_DAYS, verdict, type Verdict } from "../engine";
import type { PlacementResult } from "../placement";
import { PlacementRun } from "../setup/Placement";
import { nextLevel } from "../options";
import { useApp } from "../state/context";
import Station from "../motivation/Station";
import { announce } from "../components/announce";
import { EASE, play, sparks, vibrate } from "../components/motion";

/** Question ids remembered between re-checks: more than the bank, so the oldest are forgotten and come back. */
const SEEN_KEEP = 140;

type Stage = "intro" | "run" | "result";

export default function Recheck() {
  const { t, profile, todayKey, updateProfile, notify } = useApp();
  const [stage, setStage] = useState<Stage>("intro");
  const [res, setRes] = useState<PlacementResult | null>(null);
  const options = useMemo(() => ({ ...RECHECK_QUESTIONS, startLevel: profile.level, seen: profile.recheck?.seen }), [profile.level, profile.recheck?.seen]);
  const home = () => { location.hash = "#today"; };

  const onDone = useCallback((r: PlacementResult, ids: string[]) => {
    setRes(r);
    setStage("result");
    // skills are saved at once; the level waits for the learner's choice
    updateProfile({ skills: skillsFrom(r, todayKey, profile.skills), recheck: { ...profile.recheck, last: todayKey, seen: [...(profile.recheck?.seen ?? []).filter((x) => !ids.includes(x)), ...ids].slice(-SEEN_KEEP) } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayKey]);

  if (stage === "run") {
    return (
      <div className="settings is-test">
        <PlacementRun t={t} lang={profile.uiLang} seed={`${profile.id}:${todayKey}:recheck`} options={options} onDone={onDone} onQuit={() => setStage("intro")} />
      </div>
    );
  }
  if (stage === "result" && res) return <Result res={res} onClose={home} />;

  const later = () => {
    updateProfile({ recheck: { ...(profile.recheck ?? {}), last: lastChecked(profile), snooze: addDays(todayKey, SNOOZE_DAYS) } });
    notify(t.t("rc.later.toast"));
    home();
  };
  return (
    <div className="recheck" data-testid="recheck">
      <div className="screen-head"><h1 className="h1">{t.t("rc.title")}</h1></div>
      <section className="card rc-intro">
        <span className="ad-dots" aria-hidden="true"><i /><i /><i /></span>
        <p>{t.t("rc.intro", { level: profile.level })}</p>
        <div className="row">
          <button type="button" className="pill is-primary" data-testid="recheck-go" onClick={() => setStage("run")}>{t.t("rc.go")}</button>
          <button type="button" className="pill ghost" onClick={later}>{t.t("rc.notNow")}</button>
        </div>
      </section>
    </div>
  );
}

function Result({ res, onClose }: { res: PlacementResult; onClose(): void }) {
  const { t, profile, todayKey, updateProfile, notify } = useApp();
  // the verdict is about the level held when the test began
  const start = useRef<Level>(profile.level).current;
  const v: Verdict = verdict(start, res);
  const to = proposed(start, res);
  const hero = useRef<HTMLDivElement>(null), layer = useRef<HTMLDivElement>(null);
  const skill = (s: string) => t.any(`skill.${s}`);

  useLayoutEffect(() => {
    if (v !== "up") return;
    announce(t.t("rc.announce", { level: to }));
    // the route draws, the station lights (~420ms), sparks fly from it once
    const h = setTimeout(() => {
      const st = hero.current?.querySelector(".station");
      sparks(layer.current, st);
      play(st, [{ transform: "scale(1)" }, { transform: "scale(1.12)", offset: .4 }, { transform: "scale(1)" }], { duration: 480, delay: 380, easing: EASE.pop });
      vibrate(12);
    }, 420);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const move = (level: Level) => {
    const up = LEVELS.indexOf(level) > LEVELS.indexOf(start);
    updateProfile({
      level, placedAt: todayKey,
      ...(LEVELS.indexOf(profile.targetLevel) <= LEVELS.indexOf(level) ? { targetLevel: nextLevel(level) } : {}),
      recheck: { ...profile.recheck, last: todayKey, ...(up ? { ups: (profile.recheck?.ups ?? 0) + 1 } : {}) },
    });
    notify(t.t("set.levelSaved", { level }));
    onClose();
  };
  const finish = () => { notify(t.t("rc.saved")); onClose(); };
  const shown = v === "same" ? start : to;

  return (
    <div className={`recheck rc-res is-${v}`} data-testid="recheck-result" data-verdict={v}>
      <section className="card">
        {v === "up" ? (
          <div className="award-hero" ref={hero}>
            <span className="route l" /><span className="route r" />
            <Station on lit size="lg" />
            <div className="sparks" ref={layer} aria-hidden="true" />
          </div>
        ) : v === "same"
          ? <div className="rc-mark"><Station on size="lg" /></div>
          : <div className="rc-mark"><span className="soft-mark" aria-hidden="true"><i /><i /><i /></span></div>}
        <h1 className="h1" style={{ "--i": 0 } as CSSProperties}>{t.t(`rc.${v}.h`, { level: shown })}</h1>
        <p className="rc-p" style={{ "--i": 1 } as CSSProperties}>{t.t(`rc.${v}.p`)}</p>
        {(res.weakSpots.length > 0 || res.strongSpots.length > 0) && (
          <ul className="rc-skills" style={{ "--i": 2 } as CSSProperties}>
            {res.weakSpots.length > 0 && <li>{t.t("rc.weak", { x: res.weakSpots.map(skill).join(", ") })}</li>}
            {res.strongSpots.length > 0 && <li>{t.t("rc.strong", { x: res.strongSpots.map(skill).join(", ") })}</li>}
          </ul>
        )}
        <div className="row" style={{ "--i": 3 } as CSSProperties}>
          {v === "same" && <button type="button" className="pill is-primary" data-testid="recheck-ok" onClick={finish}>{t.t("mo.nice")}</button>}
          {v === "up" && <>
            <button type="button" className="pill is-primary" data-testid="recheck-move" onClick={() => move(to)}>{t.t("rc.up.go", { level: to })}</button>
            <button type="button" className="pill ghost" onClick={finish}>{t.t("rc.keep", { level: start })}</button>
          </>}
          {v === "down" && <>
            <button type="button" className="pill is-primary" data-testid="recheck-keep" onClick={finish}>{t.t("rc.keep", { level: start })}</button>
            <button type="button" className="pill ghost" onClick={() => move(to)}>{t.t("rc.down.go", { level: to })}</button>
          </>}
        </div>
      </section>
    </div>
  );
}
