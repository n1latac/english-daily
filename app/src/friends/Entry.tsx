// The parts of friends that sit in the main bundle: the header button, the quiet background layer,
// and the way back to an invite after signing in.
import { lazy, useEffect, useRef } from "react";
import type { UiLang } from "../types";
import { useApp } from "../state/context";
import { hasSession } from "../sync/config";
import { useSyncStatus } from "../sync/status";
import { FRIENDS_ENABLED, FRIENDS_KEY, getPending, setDot, setPending, useDot, write } from "./config";

export const FriendsPage = lazy(() => import("./FriendsPage"));
export const InvitePage = lazy(() => import("./InvitePage"));

const NAME: Record<UiLang, string> = { ru: "Друзья", uk: "Друзі", en: "Friends" };
const NEWS: Record<UiLang, string> = { ru: "Друзья: есть новая реакция", uk: "Друзі: є нова реакція", en: "Friends: a new reaction" };

/** Two lines that meet: friends live next to the theme and settings buttons, not in the four study tabs. */
export function FriendsLink({ on }: { on: boolean }) {
  const { profile: { uiLang } } = useApp();
  const dot = useDot() && !on;
  if (!FRIENDS_ENABLED) return null;
  const label = (dot ? NEWS : NAME)[uiLang];
  return (
    <a className={`icon-btn${on ? " is-on" : ""}`} href="#friends" data-testid="nav-friends" aria-label={label} title={label} aria-current={on ? "page" : undefined}>
      <span className="tab-ic">
        <svg viewBox="0 0 26 26" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M9.5 7c5 0 4 6 8 6M9.5 19c5 0 4-6 8-6h5" /><circle cx="6.5" cy="7" r="3" /><circle cx="6.5" cy="19" r="3" fill="currentColor" /></g></svg>
        {dot && <i className="tab-dot" data-testid="friends-dot" aria-hidden="true" />}
      </span>
    </a>
  );
}

/** After each sync round: sends the learner's figures (only if they turned friends on) and looks for reactions. */
export function FriendsLayer() {
  const app = useApp();
  const sync = useSyncStatus().state;
  const now = useRef(app);
  now.current = app;
  useEffect(() => {
    if (!FRIENDS_ENABLED) return;
    const h = setTimeout(() => {
      // signed out: nothing about friends stays on the device
      if (!hasSession()) { write(FRIENDS_KEY, null); setDot(false); }
      else if (sync === "synced") void import("./live").then((m) => m.round(now.current)).catch(() => {});
    }, 1200);
    return () => clearTimeout(h);
  }, [app.history, app.profile, app.todayKey, sync]);
  return null;
}

/**
 * The setup is done: open what was waiting, once. An invite comes back even when the learner has not signed
 * in yet (they went to look at the app first); the friends screen only after the sign-in it asked for.
 */
export function useResume(ready: boolean, hash: string) {
  useEffect(() => {
    if (!FRIENDS_ENABLED || !ready || !["", "#", "#today", "#start"].includes(hash)) return;
    const to = getPending();
    if (!to || (to === "#friends" && !hasSession())) return;
    setPending(null);
    location.replace(to);
  }, [ready, hash]);
}
