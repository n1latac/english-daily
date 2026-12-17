// Profile fields shared by the onboarding and Settings. Every control is a button with
// aria-pressed (one source of truth for the screen reader and for the styles).
import { useId, type CSSProperties, type ReactNode } from "react";
import { LEVELS, type GoalId, type Level, type Profile, type UiLang, type WeekendStyle } from "../types";
import { weeklyMinutes } from "../engine";
import type { T } from "../i18n";
import { GOALS, MINUTES, TOOLS, TOPIC_TAGS, UI_LANGS, WEEKEND_STYLES, WEEK_ORDER } from "../options";

const LANG_NAMES: Record<UiLang, string> = { ru: "Русский", uk: "Українська", en: "English" };
const v = (o: Record<string, string | number>) => o as CSSProperties;

export function toggle<X>(list: X[], x: X): X[] {
  return list.includes(x) ? list.filter((y) => y !== x) : [...list, x];
}

/** Multi-select chips. `min` keeps at least that many selected. */
export function Chips<X extends string>({ items, value, onChange, label, name, min = 0, testid }: {
  items: readonly X[]; value: X[]; onChange(v: X[]): void; label: string; name(x: X): string; min?: number; testid?: string;
}) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {items.map((x, i) => {
        const on = value.includes(x);
        return (
          <button key={x} type="button" className="chip" aria-pressed={on} style={v({ "--i": i })} data-testid={testid && `${testid}-${x}`}
            onClick={() => { if (on && value.length <= min) return; onChange(toggle(value, x)); }}>
            <i aria-hidden="true" />{name(x)}
          </button>
        );
      })}
    </div>
  );
}

/** Single choice as large rows: a dot on the line, a title and a hint. */
export function Options<X extends string>({ items, value, onChange, label, title, hint, extra, testid }: {
  items: readonly X[]; value: X | null; onChange(v: X): void; label: string;
  title(x: X): ReactNode; hint?(x: X): ReactNode; extra?(x: X): ReactNode; testid?: string;
}) {
  return (
    <div className="opts" role="group" aria-label={label}>
      {items.map((x, i) => (
        <button key={x} type="button" className="opt" aria-pressed={value === x} style={v({ "--i": i })} data-testid={testid && `${testid}-${x}`} onClick={() => onChange(x)}>
          <span className="opt-dot" aria-hidden="true" />
          <span className="opt-txt"><b>{title(x)}</b>{hint && <small>{hint(x)}</small>}</span>
          {extra?.(x)}
        </button>
      ))}
    </div>
  );
}

export function LangPicker({ value, onChange, label }: { value: UiLang; onChange(l: UiLang): void; label: string }) {
  return <Options items={UI_LANGS} value={value} onChange={onChange} label={label} testid="lang" title={(l) => LANG_NAMES[l]} extra={(l) => <span className="opt-tag">{l.toUpperCase()}</span>} />;
}

export function GoalsPicker({ t, value, onChange }: { t: T; value: GoalId[]; onChange(g: GoalId[]): void }) {
  return (
    <div className="chips goals" role="group" aria-label={t.t("p.goals")}>
      {GOALS.map((g, i) => {
        const on = value.includes(g);
        return (
          <button key={g} type="button" className="chip tile" aria-pressed={on} style={v({ "--i": i })} data-testid={`goal-${g}`}
            onClick={() => { if (on && value.length <= 1) return; onChange(toggle(value, g)); }}>
            <i aria-hidden="true" /><span><b>{t.any(`goal.${g}`)}</b><small>{t.any(`goal.${g}.hint`)}</small></span>
          </button>
        );
      })}
    </div>
  );
}

export function LevelPicker({ t, value, onChange, label, compact }: { t: T; value: Level | null; onChange(l: Level): void; label: string; compact?: boolean }) {
  if (compact) {
    return (
      <>
        <div className="chips levels" role="group" aria-label={label}>
          {LEVELS.map((l, i) => (
            <button key={l} type="button" className="chip lv" aria-pressed={value === l} style={v({ "--i": i })} onClick={() => onChange(l)}><i aria-hidden="true" />{l}</button>
          ))}
        </div>
        {value && <p key={value} className="hint lvl-hint">{t.any(`lvl.${value}`)}</p>}
      </>
    );
  }
  return <Options items={LEVELS} value={value} onChange={onChange} label={label} testid="level" title={(l) => l} hint={(l) => t.any(`lvl.${l}`)} />;
}

export function TargetPicker({ t, level, value, onChange }: { t: T; level: Level; value: Level; onChange(l: Level): void }) {
  const above = LEVELS.filter((l) => LEVELS.indexOf(l) > LEVELS.indexOf(level));
  const items = above.length ? above : [level];
  return (
    <div className="chips levels" role="group" aria-label={t.t("ob.target")}>
      {items.map((l, i) => (
        <button key={l} type="button" className="chip lv" data-testid={`target-${l}`} aria-pressed={value === l} style={v({ "--i": i })} onClick={() => onChange(l)}>
          <i aria-hidden="true" />{l}
        </button>
      ))}
    </div>
  );
}

export function MinutesPicker({ t, value, onChange }: { t: T; value: number; onChange(m: number): void }) {
  const id = useId();
  const custom = !MINUTES.includes(value);
  return (
    <div className="chips minutes" role="group" aria-label={t.t("p.minutes")}>
      {MINUTES.map((m, i) => (
        <button key={m} type="button" className="chip lv" aria-pressed={value === m} style={v({ "--i": i })} data-testid={`minutes-${m}`} onClick={() => onChange(m)}>
          <i aria-hidden="true" />{t.t("min", { n: m })}
        </button>
      ))}
      <label className={`chip own${custom ? " is-on" : ""}`} htmlFor={id} style={v({ "--i": MINUTES.length })}>
        <span>{t.t("ob.custom")}</span>
        <input id={id} type="number" inputMode="numeric" min={5} max={240} step={5} aria-label={t.t("ob.customMin")}
          value={custom ? value : ""} placeholder="—"
          onChange={(e) => { const n = Math.round(Number(e.target.value)); if (n >= 5 && n <= 240) onChange(n); }} />
      </label>
    </div>
  );
}

/** Seven day circles, Monday first; days in a row share a band like the streak on Today. */
export function DaysPicker({ t, value, onChange }: { t: T; value: number[]; onChange(d: number[]): void }) {
  const names = t.dows();
  const long = t.dows("long");
  const runs: { from: number; to: number }[] = [];
  for (let i = 0; i < 7; i++) {
    if (!value.includes(WEEK_ORDER[i])) continue;
    let j = i;
    while (j < 6 && value.includes(WEEK_ORDER[j + 1])) j++;
    if (j > i) runs.push({ from: i, to: j });
    i = j;
  }
  return (
    <div className="days" role="group" aria-label={t.t("ob.days")}>
      {runs.map((r) => (
        <span key={`${r.from}-${r.to}`} className="run" style={{ left: `calc(${r.from + .5} * 100% / 7 - 21px)`, width: `calc(${r.to - r.from} * 100% / 7 + 42px)` }} />
      ))}
      {WEEK_ORDER.map((d, i) => {
        const on = value.includes(d);
        return (
          <button key={d} type="button" className="day" aria-pressed={on} data-testid={`dow-${d}`}
            onClick={() => { if (on && value.length <= 1) return; onChange(toggle(value, d).sort()); }}>
            <i>{names[i]}</i><span className="sr">, {long[i]}</span>
          </button>
        );
      })}
    </div>
  );
}

export function WeekendPicker({ t, value, onChange }: { t: T; value: WeekendStyle; onChange(w: WeekendStyle): void }) {
  return (
    <div className="chips" role="group" aria-label={t.t("ob.weekend")}>
      {WEEKEND_STYLES.map((w, i) => (
        <button key={w} type="button" className="chip" aria-pressed={value === w} style={v({ "--i": i })} data-testid={`weekend-${w}`} onClick={() => onChange(w)}>
          <i aria-hidden="true" />{t.ws(w)}
        </button>
      ))}
    </div>
  );
}

export const tagName = (t: T) => (x: string) => t.any(`tag.${x}`);
export const toolName = (t: T) => (x: string) => t.any(`tool.${x}`);
export { TOPIC_TAGS, TOOLS };

/** Hours a week for the time step: weekdays + weekend style. */
export function weeklyHours(t: T, minutesPerDay: number, schedule: number[], weekendStyle: WeekendStyle) {
  return t.t("ob.weekly", { h: t.hours(weeklyMinutes({ minutesPerDay, schedule, weekendStyle } as Profile)) });
}

export function Field({ label, children, hint }: { label: string; children?: ReactNode; hint?: string }) {
  return (
    <div className="set-field">
      <h2>{label}</h2>
      {hint && <p className="hint">{hint}</p>}
      {children}
    </div>
  );
}
