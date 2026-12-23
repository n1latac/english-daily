// Small pieces shared by the friends screens: the ring with an initial, seven stops of a week,
// the reactions, a question before something is undone, and the words for a failure.
import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { announce } from "../components/announce";
import { vibrate } from "../components/motion";
import { FriendsError, KINDS, type Fail, type Kind } from "./api";
import { react } from "./live";
import type { FrT } from "./strings";

export const v = (o: Record<string, string | number>) => o as CSSProperties;
/** The first letter of a name (or its emoji), whole. */
export const initial = (name: string) => ([...name.trim()][0] ?? "?").toLocaleUpperCase();

export const failText = (t: FrT, f: Fail) => t(`err.${f}`, { n: 24 });
export const reasonOf = (e: unknown): Fail => (e instanceof FriendsError ? e.fail : "other");

/** A stop of the route with the person's initial: filled = studied today; the learner's own is in the «here» colour. */
export function Face({ name, today, me, lit }: { name: string; today: boolean; me?: boolean; lit?: boolean }) {
  return <span className={`fr-face${today ? " on" : ""}${me ? " me" : ""}${lit ? " lit" : ""}`} aria-hidden="true">{initial(name)}</span>;
}

/** Days this week as a short line: how many, not which. */
export function WeekDots({ n }: { n: number }) {
  return <span className="fr-week" aria-hidden="true">{Array.from({ length: 7 }, (_, i) => <i key={i} className={i < n ? "on" : ""} style={v({ "--i": i })} />)}</span>;
}

const PATH: Record<Kind, string> = {
  star: "M12 3.2l2.6 5.6 6.1.7-4.5 4.2 1.2 6.1L12 16.7l-5.4 3.1 1.2-6.1L3.3 9.5l6.1-.7z",
  flame: "M12.4 2.8c.6 3.6 5.8 5.6 5.8 11a6.2 6.2 0 0 1-12.4 0c0-2.4 1.2-4 2.4-5.2.3 1.6 1 2.5 2 2.9-.4-3.2.5-6.3 2.2-8.7z",
  heart: "M12 20.2C6.5 16.3 3.3 13 3.3 9.2A4.5 4.5 0 0 1 12 7.6a4.5 4.5 0 0 1 8.7 1.6c0 3.8-3.2 7.1-8.7 11z",
  sun: "M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4",
};
export const KindIcon = ({ kind }: { kind: Kind }) => (
  <svg viewBox="0 0 24 24" className={`fr-k is-${kind}`} aria-hidden="true"><path d={PATH[kind]} /></svg>
);

interface ReactProps { t: FrT; id: string; name: string; value: Kind | null; open: boolean; onOpen(open: boolean): void; onFail(f: Fail): void; tray: string }

/** The round button at the end of a row: opens the tray, and shows what was sent today. */
export function ReactButton({ t, name, value, open, onOpen, tray }: Pick<ReactProps, "t" | "name" | "value" | "open" | "onOpen" | "tray">) {
  return (
    <button type="button" className={`fr-react${value ? " on" : ""}`} data-testid="fr-react" aria-expanded={open} aria-controls={open ? tray : undefined}
      aria-label={value ? t("reactChange", { name, x: t(`k.${value}`) }) : t("react", { name })} onClick={() => onOpen(!open)}>
      {value ? <KindIcon key={value} kind={value} /> : (
        <svg viewBox="0 0 24 24" className="fr-k" aria-hidden="true"><path d="M11 19.5C6 15.9 3 12.9 3 9.3a4.2 4.2 0 0 1 8-1.9 4.2 4.2 0 0 1 7.6.3M18.5 12.5v7M15 16h7" /></svg>
      )}
    </button>
  );
}

/** Four reactions in a row under the person. The same one again takes it back. */
export function ReactTray({ t, id, name, value, onOpen, onFail, tray }: Omit<ReactProps, "open">) {
  const box = useRef<HTMLDivElement>(null);
  const pick = (k: Kind) => {
    const next = value === k ? null : k;
    vibrate(8);
    announce(next ? t("sent", { name, x: t(`k.${k}`) }) : t("back"));
    // focus goes back to the round button before the tray leaves
    box.current?.closest("li")?.querySelector<HTMLElement>(".fr-react")?.focus({ preventScroll: true });
    onOpen(false);
    react(id, next).catch((e) => onFail(reasonOf(e)));
  };
  return (
    <div className="fr-tray" id={tray} ref={box} role="group" aria-label={t("react", { name })} onKeyDown={(e) => { if (e.key === "Escape") onOpen(false); }}>
      {KINDS.map((k, i) => (
        <button key={k} type="button" aria-pressed={value === k} data-testid={`fr-k-${k}`} style={v({ "--i": i })} onClick={() => pick(k)}>
          <KindIcon kind={k} /><span>{t(`k.${k}`)}</span>
        </button>
      ))}
    </div>
  );
}

/** One question before something that can't be taken back. */
export function Sure({ t, text, yes, onYes, onNo }: { t: FrT; text: string; yes?: string; onYes(): Promise<void>; onNo(): void }) {
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);
  return (
    <div className="fr-sure" role="group" aria-label={text} ref={(el) => { if (el && !box.current) el.querySelector<HTMLElement>("p")?.focus({ preventScroll: true }); box.current = el; }}>
      <p tabIndex={-1}>{text}</p>
      <div className="row">
        <button type="button" className="pill is-danger" disabled={busy} data-testid="fr-yes" onClick={() => { setBusy(true); void onYes().finally(() => setBusy(false)); }}>{yes ?? t("yes")}</button>
        <button type="button" className="pill ghost" onClick={onNo}>{t("cancel")}</button>
      </div>
    </div>
  );
}

const NAME_BAD = /[<>@/\\:#\p{Cc}\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/u;
export const tidy = (s: string) => s.replace(/\s+/g, " ").trim();
/** The same rule as friends_name() on the server. */
export const goodName = (s: string, max = 24) => { const x = tidy(s); return [...x].length >= 1 && [...x].length <= max && !NAME_BAD.test(x); };

export function NameField({ t, label, value, onChange, error, max = 24, placeholder, id, children }: {
  t: FrT; label: string; value: string; onChange(v: string): void; error: boolean; max?: number; placeholder?: string; id: string; children?: ReactNode;
}) {
  return (
    <div className="fr-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} data-testid={id} value={value} maxLength={max * 2} placeholder={placeholder} autoComplete={max === 24 ? "nickname" : "off"} spellCheck={false}
        aria-invalid={error || undefined} aria-describedby={error ? `${id}-e` : undefined} onChange={(e) => onChange(e.target.value)} />
      {error && <p className="fr-err" id={`${id}-e`} role="alert">{tidy(value) ? t("err.name", { n: max }) : t("err.empty")}</p>}
      {children}
    </div>
  );
}
