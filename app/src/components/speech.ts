// Text to speech through the browser's own voices (speechSynthesis). No network, no library.
import { useEffect, useState } from "react";
import type { Voice } from "../srs";

export function canSpeak(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance === "function";
}

/** Best installed voice for the accent: an exact locale match, preferring local (offline) voices. */
function pickVoice(lang: Voice): SpeechSynthesisVoice | undefined {
  const all = speechSynthesis.getVoices();
  const exact = all.filter((v) => v.lang.replace("_", "-") === lang);
  return exact.find((v) => v.localService) ?? exact[0] ?? all.find((v) => v.lang.startsWith("en"));
}

let current = 0;

/** Says `text`; calls onEnd when done or interrupted. Returns a stop function. */
export function speak(text: string, lang: Voice, slow: boolean, onEnd?: () => void): () => void {
  if (!canSpeak()) { onEnd?.(); return () => {}; }
  const id = ++current;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  const v = pickVoice(lang);
  if (v) u.voice = v;
  u.rate = slow ? 0.65 : 0.95;
  const end = () => { if (id === current) onEnd?.(); };
  u.onend = end;
  u.onerror = end;
  speechSynthesis.speak(u);
  return () => { if (id === current) speechSynthesis.cancel(); };
}

/** State for a ▶ button: whether it is speaking now, and the toggle. */
export function useSpeaker(lang: Voice, slow: boolean) {
  const [on, setOn] = useState<string | null>(null);
  useEffect(() => () => { if (canSpeak()) speechSynthesis.cancel(); }, []);
  return {
    speaking: on,
    say(text: string) {
      if (on === text) { speechSynthesis.cancel(); setOn(null); return; }
      setOn(text);
      speak(text, lang, slow, () => setOn((x) => (x === text ? null : x)));
    },
  };
}
