import { useEffect, useState } from "react";

/** Bottom tabs. */
export const VIEWS = ["today", "calendar", "stats", "plan"] as const;
/** Screens reachable by hash: the tabs plus Settings (header button). */
export const SCREENS = [...VIEWS, "settings"] as const;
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
