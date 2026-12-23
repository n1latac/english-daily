import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import ThemeButton from "./components/ThemeButton";
import Landing from "./landing/Landing";
import Privacy from "./landing/Privacy";
import { useRawHash } from "./state/useHashView";
import { KEYS } from "./storage";
import { landingLang } from "./landing/lang";
import { AppContext } from "./state/context";
import { useAppState } from "./state/useAppState";
import { SCREENS, useHashView, VIEWS } from "./state/useHashView";
import Today from "./screens/Today";
import CalendarView from "./screens/CalendarView";
import StatsView from "./screens/StatsView";
import PlanView from "./screens/PlanView";
import PhrasesView from "./screens/PhrasesView";
import Onboarding from "./setup/Onboarding";
import Icon from "./components/Icon";
import Motivation from "./motivation/Motivation";
import AdaptLayer from "./adapt/AdaptLayer";
import { ImportLink } from "./components/DataTransfer";
import PwaLayer from "./pwa/PwaLayer";
import { useFirstShow } from "./components/motion";
import { useSnapshotRoute, pageMod } from "./share/route";
import { SYNC_ENABLED } from "./sync/config";
import { useSyncStatus } from "./sync/status";
import { queueInfo } from "./srs";
import { inviteToken } from "./friends/config";
import { FriendsLayer, FriendsLink, FriendsPage, InvitePage, useResume } from "./friends/Entry";

// Settings and the placement test are rarely opened: their own chunk, loaded when needed (or when
// the pointer or focus reaches the settings link). Not React.lazy: a Suspense fallback is held on
// screen for at least 300ms, which on a page opened right at #settings delays the first real paint.
type SettingsModule = typeof import("./screens/Settings");
let settingsMod: SettingsModule | null = null;
let settingsChunk: Promise<SettingsModule> | undefined;
const Recheck = lazy(() => import("./adapt/Recheck"));
const WriteView = lazy(() => import("./screens/WriteView"));
const StarterSession = lazy(() => import("./screens/StarterSession"));
const TalkView = lazy(() => import("./talk/TalkView"));
const AccountPage = lazy(() => import("./sync/AccountPage"));
const loadSettings = () => (settingsChunk ??= import("./screens/Settings").then((m) => (settingsMod = m)));
if (typeof location !== "undefined" && location.hash === "#settings") loadSettings();

function Toast({ toast }: { toast: { id: number; text: string } | null }) {
  const [shown, setShown] = useState(toast);
  useEffect(() => {
    if (!toast) return;
    setShown(toast);
    const h = setTimeout(() => setShown(null), 2600);
    return () => clearTimeout(h);
  }, [toast]);
  return <div className="toast-slot" role="status" aria-live="polite">{shown && <div key={shown.id} className="toast">{shown.text}</div>}</div>;
}

function storedProfile(): boolean {
  try { return !!localStorage.getItem(KEYS.profile); } catch { return false; }
}

export default function App() {
  const boot = useAppState();
  const sync = useSyncStatus().state;
  const view = useHashView();
  const hash = useRawHash();
  const idx = SCREENS.indexOf(view);
  /** The tab a screen belongs to: Stats sits inside «План». */
  const tab = view === "stats" ? "plan" : view === "write" || view === "starter" || view === "talk" ? "today" : view;
  const prevIdx = useRef(idx);
  const dir = idx === prevIdx.current ? 0 : idx > prevIdx.current ? 1 : -1;
  useEffect(() => { prevIdx.current = idx; }, [idx]);
  // the screen shown right after load paints at once; entrances with a fade come with navigation
  const first = useFirstShow(boot.phase === "loading" ? null : `${boot.phase}:${view}:${hash}`);
  // index.html hid its prerendered landing (html.no-pre) when the app shows something else; once React
  // has replaced it, the class must not hide the app's own landing
  useLayoutEffect(() => { document.documentElement.classList.remove("no-pre"); }, []);
  const [, settingsLoaded] = useState(0);
  useEffect(() => { if (view === "settings" && !settingsMod) loadSettings().then(() => settingsLoaded((n) => n + 1)); }, [view]);
  // when the onboarding ends its button is gone: put keyboard and screen reader focus on the new screen
  const main = useRef<HTMLElement>(null);
  const wasOnboarding = useRef(false);
  useEffect(() => {
    if (boot.phase === "onboarding") wasOnboarding.current = true;
    // (signed in on a new device: the cloud's profile arrives under the sign-in page, which then opens #today)
    else if (boot.phase === "ready" && wasOnboarding.current && hash !== "#account") {
      wasOnboarding.current = false;
      main.current?.focus({ preventScroll: true });
    }
  }, [boot.phase, hash]);
  // «back» on the sign-in page: the screen it was opened from
  const before = useRef("#");
  useEffect(() => { if (hash !== "#account" && hash !== "#privacy") before.current = hash || "#"; }, [hash]);

  useResume(boot.phase === "ready", hash);
  // a shared progress snapshot (#/p/…) is shown with or without a profile, never under the onboarding
  const snapshot = useSnapshotRoute();
  if (snapshot.payload) {
    return snapshot.ready && pageMod
      ? <pageMod.default payload={snapshot.payload} hasProfile={boot.phase === "ready"} viewerLang={boot.phase === "ready" ? boot.state.profile.uiLang : null} Theme={ThemeButton} />
      : <div className="loading" aria-busy="true"><i /></div>;
  }
  // a friend's invite (#/i/…): the same, before the onboarding and the sign-in
  const invite = inviteToken(hash);
  if (invite) {
    const loading = <div className="loading" aria-busy="true"><i /></div>;
    return boot.phase === "loading" ? loading : (
      <Suspense fallback={loading}>
        <InvitePage key={invite} token={invite} lang={boot.phase === "ready" ? boot.state.profile.uiLang : landingLang()} hasProfile={boot.phase === "ready"} myName={(boot.phase === "ready" && boot.state.profile.name) || ""} Theme={ThemeButton} />
      </Suspense>
    );
  }
  // Before the profile is read (it is async), localStorage already says whether there is one:
  // a new visitor gets the landing on the very first render, over its prerendered copy.
  const hasProfile = boot.phase === "ready" || (boot.phase === "loading" && storedProfile());
  if (hash === "#privacy") {
    return <Privacy lang={boot.phase === "ready" ? boot.state.profile.uiLang : landingLang()} hasProfile={hasProfile} Theme={ThemeButton} />;
  }
  if (hash === "#account" && SYNC_ENABLED && boot.phase !== "loading") {
    return (
      <Suspense fallback={<div className="loading" aria-busy="true"><i /></div>}>
        <AccountPage lang={boot.phase === "ready" ? boot.state.profile.uiLang : landingLang()} hasProfile={hasProfile} back={before.current} Theme={ThemeButton} />
      </Suspense>
    );
  }
  if (hasProfile ? hash === "#about" : hash !== "#start" && !(SYNC_ENABLED && hash === "#account")) {
    return <Landing lang={boot.phase === "ready" ? boot.state.profile.uiLang : landingLang()} hasProfile={hasProfile} Theme={ThemeButton} />;
  }
  if (boot.phase === "loading") return <div className="loading" aria-busy="true"><i /></div>;
  if (boot.phase === "onboarding") return <Onboarding first={first} content={boot.content} todayKey={boot.todayKey} onFinish={boot.finish} />;
  const state = boot.state;
  const { t } = state;
  const waiting = queueInfo(state.deck, state.todayKey).total;
  return (
    <AppContext.Provider value={state}>
      <div className="app">
        <header className="top">
          <a className="logo" href="#today">
            <svg viewBox="0 0 34 18" aria-hidden="true"><path d="M2 9h30" stroke="var(--c-accent)" strokeWidth="5" strokeLinecap="round" /><circle cx="17" cy="9" r="6" fill="var(--c-surface)" stroke="var(--c-ink)" strokeWidth="3" /></svg>
            English Daily
          </a>
          <nav className={`tabs${view === "settings" || view === "recheck" || view === "friends" ? " is-off" : ""}`} aria-label={t.t("view")} style={{ "--at": Math.max(0, VIEWS.indexOf(tab as (typeof VIEWS)[number])), "--n": VIEWS.length } as CSSProperties}>
            {VIEWS.map((v) => {
              // a soft dot, not a red number (UX audit, proposal 5): cards wait for review; the count is in the name and the tooltip
              const dot = v === "phrases" && tab !== v && waiting > 0 ? t.t("tab.due", { n: waiting }) : undefined;
              return (
                <a key={v} href={`#${v}`} data-testid={`nav-${v}`} aria-current={view === v ? "page" : tab === v ? "true" : undefined} aria-label={dot} title={dot}>
                  <span className="tab-ic"><Icon name={v} />{dot && <i className="tab-dot" data-testid="phrases-dot" aria-hidden="true" />}</span>{t.t(`tab.${v}`)}
                </a>
              );
            })}
          </nav>
          <FriendsLink on={view === "friends"} />
          <ThemeButton label={t.t("theme")} />
          <a className={`icon-btn${view === "settings" ? " is-on" : ""}`} href="#settings" data-sync={sync === "error" || sync === "offline" ? sync : undefined} data-testid="nav-settings" onPointerEnter={loadSettings} onFocus={loadSettings} aria-label={t.t("settings")} aria-current={view === "settings" ? "page" : undefined}><Icon name="settings" /></a>
        </header>
        <main key={view} ref={main} tabIndex={-1} data-testid={`screen-${view}`} className={`screen${first ? " is-first" : ""}`} style={{ "--dir": dir } as CSSProperties}>
          {view === "today" && <Today />}
          {view === "calendar" && <CalendarView />}
          {view === "stats" && <StatsView />}
          {view === "plan" && <PlanView />}
          {view === "phrases" && <PhrasesView />}
          {view === "recheck" && <Suspense fallback={<div className="loading" aria-busy="true"><i /></div>}><Recheck /></Suspense>}
          {view === "starter" && <Suspense fallback={<div className="loading" aria-busy="true"><i /></div>}><StarterSession /></Suspense>}
          {view === "write" && <Suspense fallback={<div className="loading" aria-busy="true"><i /></div>}><WriteView /></Suspense>}
          {view === "talk" && <Suspense fallback={<div className="loading" aria-busy="true"><i /></div>}><TalkView /></Suspense>}
          {view === "friends" && <Suspense fallback={<div className="loading" aria-busy="true"><i /></div>}><FriendsPage /></Suspense>}
          {view === "settings" && (settingsMod ? <settingsMod.default /> : <div className="loading" aria-busy="true"><i /></div>)}
        </main>
        <Motivation />
        <AdaptLayer />
        <FriendsLayer />
        <Toast toast={state.toast} />
        <ImportLink />
        <PwaLayer />
      </div>
    </AppContext.Provider>
  );
}
