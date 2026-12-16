import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties } from "react";
import { AppContext } from "./state/context";
import { useAppState } from "./state/useAppState";
import { SCREENS, useHashView, VIEWS } from "./state/useHashView";
import Today from "./screens/Today";
import CalendarView from "./screens/CalendarView";
import StatsView from "./screens/StatsView";
import PlanView from "./screens/PlanView";
import Onboarding from "./setup/Onboarding";
import Icon from "./components/Icon";
import { ImportLink } from "./components/DataTransfer";

// Settings and the placement test are rarely opened: their own chunk.
const Settings = lazy(() => import("./screens/Settings"));

const THEME_KEY = "ed-theme";
const THEME_COLOR = { light: "#efede6", dark: "#17181c" } as const;

function currentTheme(): "light" | "dark" {
  const t = document.documentElement.dataset.theme;
  if (t === "light" || t === "dark") return t;
  return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function ThemeButton({ label }: { label: string }) {
  const [spin, setSpin] = useState(0);
  return (
    <button type="button" className={`icon-btn${spin ? " is-spin" : ""}`} aria-label={label} onAnimationEnd={() => setSpin(0)}
      onClick={() => {
        const next = currentTheme() === "dark" ? "light" : "dark";
        document.documentElement.dataset.theme = next;
        try { localStorage.setItem(THEME_KEY, next); } catch { /* private mode */ }
        document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[next]);
        setSpin(1);
      }}>
      <Icon name="theme" />
    </button>
  );
}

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

export default function App() {
  const boot = useAppState();
  const view = useHashView();
  const idx = SCREENS.indexOf(view);
  const prevIdx = useRef(idx);
  const dir = idx === prevIdx.current ? 0 : idx > prevIdx.current ? 1 : -1;
  useEffect(() => { prevIdx.current = idx; }, [idx]);

  if (boot.phase === "loading") return <div className="loading" aria-busy="true"><i /></div>;
  if (boot.phase === "onboarding") return <Onboarding content={boot.content} todayKey={boot.todayKey} onFinish={boot.finish} />;
  const state = boot.state;
  const { t } = state;
  return (
    <AppContext.Provider value={state}>
      <div className="app">
        <header className="top">
          <a className="logo" href="#today">
            <svg viewBox="0 0 34 18" aria-hidden="true"><path d="M2 9h30" stroke="var(--c-accent)" strokeWidth="5" strokeLinecap="round" /><circle cx="17" cy="9" r="6" fill="var(--c-surface)" stroke="var(--c-ink)" strokeWidth="3" /></svg>
            English Daily
          </a>
          <nav className={`tabs${view === "settings" ? " is-off" : ""}`} aria-label={t.t("view")} style={{ "--at": Math.min(idx, VIEWS.length - 1), "--n": VIEWS.length } as CSSProperties}>
            {VIEWS.map((v) => (
              <a key={v} href={`#${v}`} aria-current={view === v ? "page" : undefined}><Icon name={v === "calendar" ? "calendar" : v} />{t.t(`tab.${v}`)}</a>
            ))}
          </nav>
          <ThemeButton label={t.t("theme")} />
          <a className={`icon-btn${view === "settings" ? " is-on" : ""}`} href="#settings" aria-label={t.t("settings")} aria-current={view === "settings" ? "page" : undefined}><Icon name="settings" /></a>
        </header>
        <main key={view} className="screen" style={{ "--dir": dir } as CSSProperties}>
          {view === "today" && <Today />}
          {view === "calendar" && <CalendarView />}
          {view === "stats" && <StatsView />}
          {view === "plan" && <PlanView />}
          {view === "settings" && <Suspense fallback={<div className="loading" aria-busy="true"><i /></div>}><Settings /></Suspense>}
        </main>
        <Toast toast={state.toast} />
        <ImportLink />
      </div>
    </AppContext.Provider>
  );
}
