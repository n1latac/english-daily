// Settings (P1-5): every profile field. Each change goes through updateProfile, which
// rebuilds the plan from today and keeps past days (engine/settings.ts).
import { lazy, Suspense, useCallback, useEffect, useState, type CSSProperties } from "react";
import type { Profile } from "../types";
import { useApp } from "../state/context";
import type { PlacementResult } from "../placement";
import {
  Chips, DaysPicker, Field, GoalsPicker, LangPicker, LevelPicker, MinutesPicker, TargetPicker,
  TOOLS, TOPIC_TAGS, tagName, toolName, WeekendPicker, weeklyHours,
} from "../setup/fields";
import { PlacementRun, PlacementSummary } from "../setup/Placement";
import DataTransfer from "../components/DataTransfer";
import WritingSettings from "./WritingSettings";
import ShareButton from "../share/ShareButton";
import { InstallCard, ReminderCard } from "../pwa/PwaCards";
import { clearReminders } from "../pwa/reminders";
import { nextLevel } from "../options";
import { LEVELS } from "../types";
import { skillsFrom } from "../engine";
import { THEMES, setTheme, themePref, type ThemePref } from "../components/theme";
import { hasSession, SYNC_ENABLED } from "../sync/config";

const AccountPanel = lazy(() => import("../sync/AccountPanel"));

const JUMPS = [["set.j.account", "account"], ["set.j.level", "set-level"], ["set.j.time", "set-time"], ["set.j.topics", "set-topics"], ["set.j.look", "set-look"],
  ["set.j.writing", "wr-settings"], ["set.j.data", "set-data"]] as const;
function jump(id: string) {
  const el = document.getElementById(id) ?? document.querySelector(`[data-testid="${id}"]`);
  el?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
}

export default function Settings() {
  const { t, profile, updateProfile, notify, reset, todayKey } = useApp();
  const [testing, setTesting] = useState(0);
  const [res, setRes] = useState<PlacementResult | null>(null);
  const [sure, setSure] = useState(false);
  const onResult = useCallback((r: PlacementResult) => setRes(r), []);

  const [atAccount] = useState(() => location.hash === "#account");
  const save = (patch: Partial<Profile>, msg = t.t("set.saved")) => { updateProfile(patch); notify(msg); };
  // opened as #account (sign-in link, «save to the cloud» card): bring the account section into view
  useEffect(() => {
    if (location.hash !== "#account") return;
    const id = setTimeout(() => document.getElementById("account")?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }), 120);
    return () => clearTimeout(id);
  }, []);

  if (testing) {
    return (
      <div className="settings is-test">
        {res
          ? <PlacementSummary t={t} r={res}
              onAccept={(level, targetLevel) => { save({ level, targetLevel, placedAt: todayKey, skills: skillsFrom(res, todayKey, profile.skills), recheck: { ...profile.recheck, last: todayKey } }, t.t("set.levelSaved", { level })); setRes(null); setTesting(0); }}
              onRetake={() => { setRes(null); setTesting((n) => n + 1); }} />
          : <PlacementRun key={testing} t={t} lang={profile.uiLang} seed={`${profile.id}:${todayKey}:${testing}`} onDone={onResult} onQuit={() => setTesting(0)} />}
      </div>
    );
  }

  const sec = (i: number) => ({ "--i": i }) as CSSProperties;
  return (
    <>
      <div className="screen-head">
        <div>
          <h1 className="h1">{t.t("settings")}</h1>
          <p className="sub">{t.t("set.note")}</p>
        </div>
      </div>
      {/* a long page on the phone: jump straight to a group instead of scrolling six screens */}
      <nav className="set-jump" aria-label={t.t("set.jump")}>
        {JUMPS.filter(([, id]) => id !== "account" || SYNC_ENABLED).map(([key, id]) => (
          <button key={id} type="button" className="pill sm" onClick={() => jump(id)}>{t.t(key)}</button>
        ))}
      </nav>
      <div className="settings">
        {/* the account first (UX audit): sign in on a new device, or see that everything is saved */}
        {SYNC_ENABLED && (
          <div id="account" className="acc-slot" style={sec(0)}>
            <Suspense fallback={<section className="card acc" aria-busy="true" />}><AccountPanel lang={profile.uiLang} notify={notify} focus={atAccount} /></Suspense>
          </div>
        )}

        <section className="card" id="set-level" style={sec(0)}>
          <Field label={t.t("set.level")}>
            <LevelPicker compact t={t} value={profile.level} label={t.t("p.level")}
              onChange={(l) => save({ level: l, ...(LEVELS.indexOf(profile.targetLevel) <= LEVELS.indexOf(l) ? { targetLevel: nextLevel(l) } : {}) }, t.t("set.levelSaved", { level: l }))} />
          </Field>
          <Field label={t.t("ob.target")} hint={t.t("ob.targetHint")}>
            <TargetPicker t={t} level={profile.level} value={profile.targetLevel} onChange={(l) => save({ targetLevel: l })} />
          </Field>
          <button type="button" className="pill" onClick={() => { setRes(null); setTesting(1); }}>{t.t("set.retake")}</button>
        </section>

        <section className="card" id="set-time" style={sec(1)}>
          <Field label={t.t("set.time")}>
            <MinutesPicker t={t} value={profile.minutesPerDay} onChange={(m) => save({ minutesPerDay: m })} />
          </Field>
          <Field label={t.t("ob.days")}>
            <DaysPicker t={t} value={profile.schedule} onChange={(s) => save({ schedule: s })} />
          </Field>
          {(profile.schedule.includes(0) || profile.schedule.includes(6)) && (
            <Field label={t.t("ob.weekend")}>
              <WeekendPicker t={t} value={profile.weekendStyle} onChange={(w) => save({ weekendStyle: w })} />
            </Field>
          )}
          <p className="ob-total">{weeklyHours(t, profile.minutesPerDay, profile.schedule, profile.weekendStyle)}</p>
        </section>

        <section className="card" style={sec(2)}>
          <button type="button" role="switch" aria-checked={profile.adapt !== false} className="switch" data-testid="adapt-switch"
            onClick={() => save({ adapt: profile.adapt === false }, t.t(profile.adapt === false ? "ad.set.on" : "ad.set.off"))}>
            <span>{t.t("ad.set")}<small className="switch-hint">{t.t("ad.set.hint")}</small></span><i aria-hidden="true" />
          </button>
        </section>

        <ReminderCard style={sec(3)} />

        <section className="card" style={sec(4)}>
          <Field label={t.t("p.goals")}>
            <GoalsPicker t={t} value={profile.goals} onChange={(g) => save({ goals: g })} />
          </Field>
        </section>

        <section className="card" id="set-topics" style={sec(5)}>
          <Field label={t.t("set.interests")} hint={t.t("ob.interests.sub")}>
            <Chips items={TOPIC_TAGS} value={profile.interests} onChange={(x) => save({ interests: x })} label={t.t("set.interests")} name={tagName(t)} />
          </Field>
          <Field label={t.t("set.tools")} hint={t.t("ob.toolsHint")}>
            <Chips items={TOOLS} value={profile.tools} onChange={(x) => save({ tools: x })} label={t.t("set.tools")} name={toolName(t)} />
          </Field>
        </section>

        <section className="card" id="set-look" style={sec(6)}>
          <Field label={t.t("set.lang")}>
            <LangPicker value={profile.uiLang} onChange={(l) => updateProfile({ uiLang: l })} label={t.t("set.lang")} />
          </Field>
          <Field label={t.t("set.theme")}>
            <ThemePicker t={t} />
          </Field>
          <Field label={t.t("set.start")} hint={t.t("ob.start.sub")}>
            <label className="date-field is-on">
              <span>{t.dayTitle(profile.startDate)}</span>
              <input type="date" aria-label={t.t("set.start")} value={profile.startDate} onChange={(e) => e.target.value && save({ startDate: e.target.value })} />
            </label>
          </Field>
        </section>

        <WritingSettings style={sec(7)} />

        <InstallCard style={sec(7)} />

        <div id="set-data" className="set-slot"><DataTransfer style={sec(8)} /></div>

        <section className="card share-card" style={sec(9)}>
          <Field label={t.t("sh.button")} hint={t.t("sh.lead")}><ShareButton /></Field>
        </section>

        <section className="card danger" style={sec(10)}>
          <Field label={t.t("set.reset")} hint={t.t("set.resetNote")} />
          {sure ? (
            <div className="row confirm">
              <button type="button" className="pill is-danger" onClick={async () => {
                clearReminders();
                // signed in: sign out first (without sending), or the next sync would bring the data back
                if (hasSession()) await import("../sync/engine").then((m) => m.signOut(false)).catch(() => {});
                reset(); location.hash = "#start";
              }}>{t.t("set.resetSure")}</button>
              <button type="button" className="pill ghost" onClick={() => setSure(false)}>{t.t("set.cancel")}</button>
            </div>
          ) : <button type="button" className="pill" onClick={() => setSure(true)}>{t.t("set.reset")}</button>}
        </section>

        <nav className="set-links" style={sec(11)} aria-label={t.t("ln.about")}>
          <a href="#about" data-testid="about-link">{t.t("ln.about")}</a>
          <a href="#privacy" data-testid="privacy-link">{t.t("ln.privacy")}</a>
        </nav>
      </div>
    </>
  );
}

/** System / light / dark: a segmented switch; the header button only flips what is on screen. */
function ThemePicker({ t }: { t: ReturnType<typeof useApp>["t"] }) {
  const [pref, setPref] = useState<ThemePref>(themePref);
  useEffect(() => {
    const on = () => setPref(themePref());
    addEventListener("ed-theme", on);
    return () => removeEventListener("ed-theme", on);
  }, []);
  return (
    <div className="seg-ctl fit" role="group" aria-label={t.t("set.theme")} style={{ "--at": THEMES.indexOf(pref), "--n": THEMES.length } as CSSProperties}>
      {THEMES.map((x) => (
        <button key={x} type="button" aria-pressed={pref === x} data-testid={`theme-${x}`} onClick={() => { setTheme(x); setPref(x); }}>{t.t(`set.theme.${x}`)}</button>
      ))}
    </div>
  );
}
