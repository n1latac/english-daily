import { useEffect, useState } from "react";

/** Bottom tabs. Stats live under «План» (a switch at the top of both screens), so four tabs fit a phone. */
export const VIEWS = ["today", "phrases", "calendar", "plan"] as const;
/** Screens reachable by hash: the tabs, Stats (inside «План») and Settings (header button). */
export const SCREENS = [...VIEWS, "stats", "settings"] as const;
export type View = (typeof SCREENS)[number];

const read = (): View => {
  const v = location.hash.slice(1) as View;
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
