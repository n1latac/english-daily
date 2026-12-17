// Keeps the adaptive plan's inputs fresh (P3-2): the date adaptation starts from (profiles that
// already had history), and the long-phrase-queue flag with some hysteresis. Renders nothing.
import { useEffect } from "react";
import { backlogNow } from "../engine";
import { dueCards } from "../srs";
import { useApp } from "../state/context";

export default function AdaptLayer() {
  const { profile, deck, todayKey, updateProfile } = useApp();
  const was = !!profile.skills?.backlog;
  const missingSince = !profile.adaptSince;
  const due = dueCards(deck, todayKey).length;
  const next = backlogNow(due, was);

  useEffect(() => {
    // profiles saved before the feature: adapt from today on, earlier days stay as they were
    if (missingSince) updateProfile({ adaptSince: todayKey });
  }, [missingSince, todayKey, updateProfile]);

  useEffect(() => {
    if (next === was || missingSince) return;
    const { backlog: _old, ...rest } = profile.skills ?? { at: todayKey, weak: [], strong: [] };
    updateProfile({ skills: { ...rest, ...(next ? { backlog: true } : {}) } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [next, was, missingSince]);

  return null;
}
