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

/**
 * iOS lets a page speak by itself only after something was spoken inside a tap. Called from the tap that will
 * lead to speech later (a reply that has to come from the network first); makes no sound.
 */
export function unlockSpeech() {
  if (!canSpeak()) return;
  const u = new SpeechSynthesisUtterance(" ");
  u.volume = 0;
  speechSynthesis.speak(u);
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
      const off = () => setOn((x) => (x === text ? null : x));
      speak(text, lang, slow, off);
      // Safari may silently refuse (no tap before it) and then never says that it has ended
      setTimeout(() => { if (canSpeak() && !speechSynthesis.speaking && !speechSynthesis.pending) off(); }, 1500);
    },
  };
}
