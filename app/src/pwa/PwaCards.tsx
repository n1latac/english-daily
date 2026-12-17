// Settings cards (P2-1): «Установить на телефон» and «Напоминание». Only promise what
// this browser really does: see reminders.ts / remind.ts.
import { useEffect, useState, type CSSProperties } from "react";
import { useApp } from "../state/context";
import Icon from "../components/Icon";
import type { MsgKey } from "../i18n";
import { WEEK_ORDER } from "../options";
import { install, isIos, usePwa } from "./register";
import { buildIcs } from "./remind";
import { disableNotify, enableNotify, loadPrefs, notifySupport, saveFile, savePrefs, type NotifySupport, type ReminderPrefs } from "./reminders";
import { appUrl, syncReminder } from "./PwaLayer";

const ShareIcon = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8H5a1.5 1.5 0 0 0-1.5 1.5v7A1.5 1.5 0 0 0 5 18h10a1.5 1.5 0 0 0 1.5-1.5v-7A1.5 1.5 0 0 0 15 8h-1" /><path d="M10 12V2M6.5 5.5 10 2l3.5 3.5" /></g></svg>
);
const AddIcon = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><rect x="2.5" y="2.5" width="15" height="15" rx="4" /><path d="M10 6.5v7M6.5 10h7" /></g></svg>
);

export function InstallCard({ style }: { style?: CSSProperties }) {
  const { t } = useApp();
  const pwa = usePwa();
  const [justInstalled, setJustInstalled] = useState(false);
  if (pwa.standalone) return null; // already opened as the app
  const done = pwa.installed || justInstalled;
  const ios = isIos();
  return (
    <section className="card pwa-card" style={style}>
      <h2>{t.t("pwa.installTitle")}</h2>
      {done ? (
        <p key="done" className="pwa-done"><i aria-hidden="true"><Icon name="check" /></i>{t.t("pwa.installed")}</p>
      ) : (
        <>
          <p className="note">{t.t("pwa.installLead")}</p>
          {pwa.canInstall ? (
            <button type="button" className="pill is-primary" onClick={() => void install().then(setJustInstalled)}>
              <Icon name="plus" />{t.t("pwa.install")}
            </button>
          ) : ios ? (
            <ol className="pwa-steps">
              <li style={{ "--i": 0 } as CSSProperties}><span className="pwa-ic"><ShareIcon /></span>{t.t("pwa.ios1")}</li>
              <li style={{ "--i": 1 } as CSSProperties}><span className="pwa-ic"><AddIcon /></span>{t.t("pwa.ios2")}</li>
              <li style={{ "--i": 2 } as CSSProperties}><span className="pwa-ic"><Icon name="check" /></span>{t.t("pwa.ios3")}</li>
            </ol>
          ) : <p className="hint">{t.t("pwa.other")}</p>}
        </>
      )}
      {pwa.offline && <p className="pwa-off"><i aria-hidden="true" />{t.t("pwa.offlineOk")}</p>}
    </section>
  );
}

const HINT: Record<Exclude<NotifySupport, "ok">, MsgKey> = {
  install: "rem.notifyInstall", blocked: "rem.notifyBlocked", denied: "rem.notifyDenied", none: "rem.notifyNone",
};

export function ReminderCard({ style }: { style?: CSSProperties }) {
  const { t, profile, history, todayKey, notify } = useApp();
  const { standalone } = usePwa();
  const [prefs, setPrefs] = useState<ReminderPrefs>(loadPrefs);
  const [support, setSupport] = useState<NotifySupport | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { let alive = true; void notifySupport().then((s) => alive && setSupport(s)); return () => { alive = false; }; }, [standalone]);

  const update = (p: ReminderPrefs) => { setPrefs(p); savePrefs(p); syncReminder(t, profile, history, todayKey); };
  const names = t.dows();
  const days = WEEK_ORDER.filter((d) => profile.schedule.includes(d)).map((d) => names[WEEK_ORDER.indexOf(d)]).join(", ");

  const ics = () => {
    const url = appUrl();
    saveFile("english-daily.ics", buildIcs({
      uid: profile.id, time: prefs.time, days: profile.schedule, minutes: profile.minutesPerDay,
      from: todayKey > profile.startDate ? todayKey : profile.startDate,
      summary: t.t("rem.summary", { min: profile.minutesPerDay }), description: t.t("rem.desc", { url }), url, now: new Date(),
    }), "text/calendar;charset=utf-8");
    notify(t.t("rem.icsSaved"));
  };

  const toggle = async () => {
    setBusy(true);
    if (prefs.notify) {
      await disableNotify();
      update({ ...prefs, notify: false });
      notify(t.t("rem.off"));
    } else {
      const s = await enableNotify();
      setSupport(s);
      if (s === "ok") { update({ ...prefs, notify: true }); notify(t.t("rem.on")); }
    }
    setBusy(false);
  };

  return (
    <section className="card rem-card" style={style}>
      <h2>{t.t("rem.title")}</h2>
      <label className="date-field is-on">
        <span>{t.t("rem.time")}<small>{t.t("rem.days", { days })}</small></span>
        <input type="time" aria-label={t.t("rem.time")} value={prefs.time} step={300}
          onChange={(e) => e.target.value && update({ ...prefs, time: e.target.value })} />
      </label>
      <div className="rem-row">
        <button type="button" className="pill is-primary" onClick={ics}><Icon name="calendar" />{t.t("rem.ics")}</button>
        <p className="hint">{t.t("rem.icsHint")}</p>
      </div>
      {support === "ok" || prefs.notify ? (
        <div className="rem-row">
          <button type="button" role="switch" aria-checked={prefs.notify} className="switch" disabled={busy} onClick={() => void toggle()}>
            <span>{t.t("rem.notify")}</span><i aria-hidden="true" />
          </button>
          <p className="hint">{t.t(support && support !== "ok" ? HINT[support] : "rem.notifyOk")}</p>
        </div>
      ) : support && (
        <p className="hint rem-note">{t.t(HINT[support])}</p>
      )}
    </section>
  );
}
