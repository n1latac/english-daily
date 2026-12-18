// #account on a device without a profile: sign in and bring the progress from the cloud instead of
// going through the setup again. App.tsx draws the frame (same as #privacy); this is the content.
import { useEffect } from "react";
import type { UiLang } from "../types";
import { KEYS } from "../storage";
import AccountPanel from "./AccountPanel";
import { useSyncStatus } from "./status";
import { accT } from "./strings";

export default function AccountPage({ lang }: { lang: UiLang }) {
  const a = accT(lang);
  const status = useSyncStatus();
  const synced = status.state === "synced";
  const hasProfile = (() => { try { return !!localStorage.getItem(KEYS.profile); } catch { return false; } })();
  // the cloud had a profile: it is stored now, and the app opens on today's plan
  useEffect(() => { if (synced && hasProfile) location.hash = "#today"; }, [synced, hasProfile]);
  return (
    <main className="prv acc-page">
      <a className="prv-back" href="#start">← {a("page.back")}</a>
      <AccountPanel lang={lang} standalone focus />
      {synced && !hasProfile && (
        <div className="acc-empty" role="status">
          <p>{a("page.empty")}</p>
          <a className="pill is-primary" href="#start">{a("page.start")}</a>
        </div>
      )}
      {status.state === "syncing" && <p className="note" role="status">{a("page.loading")}</p>}
    </main>
  );
}
