import { useCallback, useEffect, useMemo, useState } from "react";
import type { Content, DateKey, DayPlan, History, Profile } from "../types";
import { buildDay, dayStatus, doneMinutes, keyOf, stats as calcStats } from "../engine";
import { loadContent } from "../content";
import { LocalStorage, type Storage } from "../storage";
import { defaultProfile } from "../profile";
import { makeT } from "../i18n";
import type { AppState } from "./context";

/** Re-renders at local midnight so "today" moves on in a tab left open. */
export function useTodayKey(): DateKey {
  const [k, setK] = useState(() => keyOf(new Date()));
  useEffect(() => {
    const id = setInterval(() => setK(keyOf(new Date())), 60_000);
    return () => clearInterval(id);
  }, []);
  return k;
}

/** Loads content + profile + history and exposes the actions. null while loading. */
export function useAppState(storage: Storage = defaultStorage()): AppState | null {
  const [content, setContent] = useState<Content | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [history, setHistory] = useState<History>({});
  const todayKey = useTodayKey();

  useEffect(() => {
    let alive = true;
    (async () => {
      const [c, p, h] = await Promise.all([loadContent(), storage.loadProfile(), storage.loadHistory()]);
      let prof = p;
      if (!prof) {
        // Temporary until onboarding (P1-4).
        prof = defaultProfile();
        await storage.saveProfile(prof);
      }
      if (!alive) return;
      setContent(c);
      setProfile(prof);
      setHistory(h);
    })();
    return () => { alive = false; };
  }, [storage]);

  const updateHistory = useCallback((fn: (h: History) => History) => {
    setHistory((prev) => {
      const next = fn(prev);
      void storage.saveHistory(next);
      return next;
    });
  }, [storage]);

  useEffect(() => {
    if (profile) document.documentElement.lang = profile.uiLang;
  }, [profile]);

  return useMemo<AppState | null>(() => {
    if (!content || !profile) return null;
    const cache = new Map<DateKey, DayPlan>();
    const plan = (k: DateKey) => {
      let p = cache.get(k);
      if (!p) cache.set(k, (p = buildDay(profile, k, content, history)));
      return p;
    };
    return {
      profile, history, content, todayKey, plan,
      t: makeT(profile.uiLang),
      stats: calcStats(history, profile, content, todayKey),
      status: (k) => dayStatus(plan(k), history[k]),
      toggle: (k, id, on) =>
        updateHistory((h) => {
          const rec = h[k] ?? { done: {}, minutes: 0 };
          const next = { ...rec, done: { ...rec.done, [id]: on } };
          next.minutes = doneMinutes(plan(k), next);
          return { ...h, [k]: next };
        }),
      setText: (k, field, value) =>
        updateHistory((h) => ({ ...h, [k]: { ...(h[k] ?? { done: {}, minutes: 0 }), [field]: value } })),
      reset: () => { void storage.clear().then(() => location.reload()); },
    };
  }, [content, profile, history, todayKey, updateHistory, storage]);
}

let shared: Storage | null = null;
function defaultStorage(): Storage {
  return (shared ??= new LocalStorage());
}
