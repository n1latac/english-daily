// Always mounted inside the app: the «Доступна новая версия» bar and keeping the
// reminder config current for the worker.
import { useEffect, useState } from "react";
import { useApp } from "../state/context";
import type { T } from "../i18n";
import type { History, Profile } from "../types";
import Icon from "../components/Icon";
import { applyUpdate, usePwa } from "./register";
import { loadPrefs, writeConfig } from "./reminders";

export const appUrl = (hash = "today") => new URL(`${import.meta.env.BASE_URL}#${hash}`, location.origin).href;

/** Push the current plan days, language and «done today» to the worker's copy. */
export function syncReminder(t: T, profile: Profile, history: History, todayKey: string) {
  const p = loadPrefs();
  if (!p.notify) return;
  const done = Object.values(history[todayKey]?.done ?? {}).some(Boolean);
  void writeConfig({
    time: p.time, days: profile.schedule, title: "English Daily",
    body: t.t("rem.push", { min: profile.minutesPerDay }), url: appUrl(),
    ...(done ? { done: todayKey } : {}),
  });
}

function UpdateBar({ t }: { t: T }) {
  const { update } = usePwa();
  const [later, setLater] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!update || later) return null;
  const close = () => { setLeaving(true); setTimeout(() => setLater(true), 200); };
  return (
    <div className="upd-slot">
      <div className={`upd${leaving ? " is-out" : ""}`} role="status" aria-live="polite">
        <i className="upd-dot" aria-hidden="true" />
        <span>{t.t("pwa.update")}</span>
        <button type="button" className="upd-go" disabled={busy} onClick={() => { setBusy(true); applyUpdate(); }}>
          {t.t(busy ? "pwa.reloading" : "pwa.reload")}
        </button>
        <button type="button" className="upd-x" aria-label={t.t("pwa.later")} onClick={close}><Icon name="close" /></button>
      </div>
    </div>
  );
}

export default function PwaLayer() {
  const { t, profile, history, todayKey } = useApp();
  const doneToday = Object.values(history[todayKey]?.done ?? {}).some(Boolean);
  useEffect(() => syncReminder(t, profile, history, todayKey),
    // only what the reminder text and days depend on
    [profile.schedule, profile.minutesPerDay, profile.uiLang, todayKey, doneToday]); // eslint-disable-line react-hooks/exhaustive-deps
  return <UpdateBar t={t} />;
}
