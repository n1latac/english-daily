import { useCallback, useEffect, useMemo, useState } from "react";
import type { Content, DateKey, DayPlan, ExcuseReason, History, Profile } from "../types";
import {
  applySettings, autoDay, buildDay, dayStatus, doneMinutes, editDay as engineEditDay, excuse, keyOf,
  resetDay as engineResetDay, stats as calcStats, withStarter,
} from "../engine";
import { loadContent } from "../content";
import { LocalStorage, type Storage } from "../storage";
import { makeT } from "../i18n";
import {
  addCard, addCards, answer, editCard, emptyDeck, reconcileDay, removeCard, restoreCard, setPrefs, syncHistory, type Deck,
} from "../srs";
import { addTalkStats } from "../writing/record";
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

export type Boot =
  | { phase: "loading" }
  /** No profile yet: show the onboarding. Content keeps loading in the background. */
  | { phase: "onboarding"; content: Content | null; todayKey: DateKey; finish(p: Profile): void }
  | { phase: "ready"; state: AppState };

/** Loads profile + history (+ content) and exposes the actions. */
export function useAppState(storage: Storage = defaultStorage()): Boot {
  const [content, setContent] = useState<Content | null>(null);
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [history, setHistory] = useState<History>({});
  const [deck, setDeck] = useState<Deck>(emptyDeck);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const todayKey = useTodayKey();

  useEffect(() => {
    let alive = true;
    // content is a separate chunk: the onboarding starts without waiting for it
    loadContent().then((c) => { if (alive) setContent(c); }, (e) => console.error("english-daily: content", e));
    const load = () => Promise.all([storage.loadProfile(), storage.loadHistory(), storage.loadPhrases()]).then(([p, h, d]) => {
      if (!alive) return;
      // phrases written before the cards existed (or on another device) become cards
      const synced = syncHistory(d, h, new Date().toISOString());
      if (synced !== d) void storage.savePhrases(synced);
      setProfile(p);
      setHistory(h);
      setDeck(synced);
    });
    void load();
    // sync (P2-2) wrote data from another device: read it again
    const onSynced = () => void load();
    addEventListener("english-daily:synced", onSynced);
    return () => { alive = false; removeEventListener("english-daily:synced", onSynced); };
  }, [storage]);

  const saveProfile = useCallback((fn: (p: Profile) => Profile) => {
    setProfile((prev) => {
      if (!prev) return prev;
      const next = fn(prev);
      if (next !== prev) void storage.saveProfile(next);
      return next;
    });
  }, [storage]);

  const updateHistory = useCallback((fn: (h: History) => History) => {
    setHistory((prev) => {
      let next = fn(prev);
      if (next !== prev) {
        // every changed day gets the time of the change: sync and imports keep the newer copy
        const at = new Date().toISOString();
        for (const k of Object.keys(next)) if (next[k] !== prev[k] && next[k]) next = { ...next, [k]: { ...next[k], updatedAt: at } };
        void storage.saveHistory(next);
      }
      return next;
    });
  }, [storage]);

  const updateDeck = useCallback((fn: (d: Deck) => Deck) => {
    setDeck((prev) => {
      const next = fn(prev);
      if (next !== prev) void storage.savePhrases(next);
      return next;
    });
  }, [storage]);

  // a new profile with an (almost) empty deck starts with in-app starter phrases (engine/day.ts)
  const finish = useCallback((made: Profile) => {
    const p = withStarter(made, deck.cards.length);
    void storage.saveProfile(p);
    setProfile(p);
  }, [storage, deck]);

  useEffect(() => {
    if (profile) document.documentElement.lang = profile.uiLang;
  }, [profile]);

  const ready = useMemo<AppState | null>(() => {
    if (!content || !profile) return null;
    const cache = new Map<DateKey, DayPlan>();
    const plan = (k: DateKey) => {
      let p = cache.get(k);
      if (!p) cache.set(k, (p = buildDay(profile, k, content, history)));
      return p;
    };
    /** After a day's plan changed: drop marks of tasks that left the day, recount minutes. */
    const syncRecord = (k: DateKey, next: Profile) => {
      const np = buildDay(next, k, content, history);
      updateHistory((h) => {
        const rec = h[k];
        if (!rec) return h;
        const ids = new Set(np.items.map((i) => i.activityId));
        const done = Object.fromEntries(Object.entries(rec.done).filter(([id]) => ids.has(id)));
        return { ...h, [k]: { ...rec, done, minutes: doneMinutes(np, { ...rec, done }) } };
      });
    };
    const changeDay = (k: DateKey, fn: (p: Profile) => Profile) => {
      const next = fn(profile);
      saveProfile(() => next);
      syncRecord(k, next);
    };
    return {
      profile, history, content, todayKey, plan,
      t: makeT(profile.uiLang),
      stats: calcStats(history, profile, content, todayKey),
      toast,
      notify: (text) => setToast({ id: Date.now(), text }),
      status: (k) => dayStatus(plan(k), history[k]),
      toggle: (k, id, on) =>
        updateHistory((h) => {
          const rec = h[k] ?? { done: {}, minutes: 0 };
          const next = { ...rec, done: { ...rec.done, [id]: on } };
          next.minutes = doneMinutes(plan(k), next);
          return { ...h, [k]: next };
        }),
      setText: (k, field, value) => {
        updateHistory((h) => ({ ...h, [k]: { ...(h[k] ?? { done: {}, minutes: 0 }), [field]: value } }));
        if (field === "phrases") updateDeck((d) => reconcileDay(d, k, value, new Date().toISOString()));
      },
      setWriting: (k, w) =>
        updateHistory((h) => {
          const rec = { ...(h[k] ?? { done: {}, minutes: 0 }) };
          if (w && w.text.trim()) rec.writing = w; else delete rec.writing;
          return { ...h, [k]: rec };
        }),
      addTalk: (k, s) =>
        updateHistory((h) => {
          const rec = h[k] ?? { done: {}, minutes: 0 };
          return { ...h, [k]: { ...rec, talk: addTalkStats(rec.talk, s) } };
        }),
      deck,
      cards: {
        answer: (id, grade) => updateDeck((d) => answer(d, id, grade, todayKey, new Date().toISOString())),
        add: (front, back, tags) => updateDeck((d) => addCard(d, front, back, todayKey, new Date().toISOString(), tags)),
        addMany: (entries) => updateDeck((d) => addCards(d, entries, todayKey, new Date().toISOString())),
        edit: (id, patch) => updateDeck((d) => editCard(d, id, patch, new Date().toISOString())),
        remove: (id) => updateDeck((d) => removeCard(d, id)),
        restore: (card) => updateDeck((d) => restoreCard(d, card)),
        prefs: (patch) => updateDeck((d) => setPrefs(d, patch)),
      },
      updateProfile: (patch) => saveProfile((p) => applySettings(p, patch, todayKey)),
      editDay: (k, fn) => changeDay(k, (p) => engineEditDay(p, k, content, fn, history)),
      resetDay: (k) => changeDay(k, (p) => engineResetDay(p, k)),
      setExcused: (k, reason: ExcuseReason | null) => changeDay(k, (p) => {
        if (reason) return engineEditDay(p, k, content, (x) => excuse(x, reason), history);
        const before = p.overrides?.[k]?.before;
        // the plan before was the engine's own: drop the override instead of freezing it
        if (!before || JSON.stringify({ ...before, date: k }) === JSON.stringify(autoDay(p, k, content, history))) return engineResetDay(p, k);
        return engineEditDay(p, k, content, (x) => excuse(x, null), history);
      }),
      reset: () => {
        void storage.clear();
        setHistory({});
        setDeck(emptyDeck());
        setProfile(null);
        location.hash = "";
      },
    };
  }, [content, profile, history, deck, todayKey, toast, updateHistory, updateDeck, saveProfile, storage]);

  if (profile === undefined) return { phase: "loading" };
  if (profile === null) return { phase: "onboarding", content, todayKey, finish };
  return ready ? { phase: "ready", state: ready } : { phase: "loading" };
}

let shared: Storage | null = null;
function defaultStorage(): Storage {
  return (shared ??= new LocalStorage());
}
