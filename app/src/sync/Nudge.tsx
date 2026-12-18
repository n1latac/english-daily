// A soft «keep your progress in the cloud» card on Today, after a few days of study. Once closed, it stays closed.
import { useState } from "react";
import { useApp } from "../state/context";
import { hasSession, NUDGE_KEY, SYNC_ENABLED } from "./config";
import { useSyncStatus } from "./status";

const DAYS = 3;

export default function SyncNudge() {
  const { t, history } = useApp();
  const status = useSyncStatus();
  const [closed, setClosed] = useState(() => { try { return !!localStorage.getItem(NUDGE_KEY); } catch { return true; } });
  if (!SYNC_ENABLED || closed || status.state !== "off" || hasSession()) return null;
  let n = 0;
  for (const r of Object.values(history)) if (Object.values(r.done).some(Boolean) && ++n >= DAYS) break;
  if (n < DAYS) return null;
  const close = () => { try { localStorage.setItem(NUDGE_KEY, new Date().toISOString().slice(0, 10)); } catch { /* blocked */ } setClosed(true); };
  return (
    <aside className="card nudge" data-testid="sync-nudge" aria-labelledby="nudge-h">
      <span className="nudge-ic" aria-hidden="true" />
      <div>
        <h2 id="nudge-h" className="card-label">{t.t("nudge.title")}</h2>
        <p className="sub">{t.t("nudge.text")}</p>
        <div className="row">
          <a className="pill is-primary" href="#account" data-testid="sync-nudge-go">{t.t("nudge.go")}</a>
          <button type="button" className="pill ghost" data-testid="sync-nudge-close" onClick={close}>{t.t("nudge.close")}</button>
        </div>
      </div>
    </aside>
  );
}
