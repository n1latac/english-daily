import { useMemo } from "react";
import type { DateKey } from "../types";
import { adaptationFor } from "../engine";
import { useApp } from "../state/context";

/** How the plan leans on a day (engine/adapt.ts). */
export function useAdaptation(k: DateKey) {
  const { profile, content, history } = useApp();
  return useMemo(() => adaptationFor(profile, k, content, history), [profile, content, history, k]);
}
