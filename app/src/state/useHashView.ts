import { useEffect, useState } from "react";
import { FRIENDS_ENABLED } from "../friends/config";

/** Bottom tabs. Stats live under «План» (a switch at the top of both screens), so four tabs fit a phone. */
export const VIEWS = ["today", "phrases", "calendar", "plan"] as const;
/** Screens reachable by hash: the tabs, Stats (inside «План») and Settings (header button), the monthly level check (P3-2) the in-app starter phrases (#starter, from Today), the AI conversation (#talk, #talk/<activity id>) and friends (header button, P2-6). */
export const SCREENS = [...VIEWS, "stats", "settings", "recheck", "write", "starter", "talk", "friends"] as const;
export type View = (typeof SCREENS)[number];

const read = (): View => {
  const v = location.hash.slice(1) as View;
  // #account is the sign-in page (App.tsx); in a build without accounts it falls back to Settings
  if ((v as string) === "account") return "settings";
  if (v.startsWith("talk/")) return "talk";
  if (v === "friends" && !FRIENDS_ENABLED) return "today";
  return SCREENS.includes(v) ? v : "today";
};

export function useHashView(): View {
  const [view, setView] = useState<View>(read);
  useEffect(() => {
    const on = () => setView(read());
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return view;
}

/** The whole hash as it is ("#privacy", "#start", ""), for the pages outside the tabs. */
export function useRawHash(): string {
  const [hash, setHash] = useState(() => (typeof location === "undefined" ? "" : location.hash));
  useEffect(() => {
    const on = () => setHash(location.hash);
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return hash;
}
