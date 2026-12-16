import { useEffect, useState } from "react";

export const VIEWS = ["today", "calendar", "stats", "plan"] as const;
export type View = (typeof VIEWS)[number];

const read = (): View => {
  const v = location.hash.slice(1) as View;
  return VIEWS.includes(v) ? v : "today";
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
