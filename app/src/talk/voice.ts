// Speaking instead of typing, where the browser can: the Web Speech API. Started only by a tap on the
// microphone, one phrase at a time; the text goes into the input and is never sent by itself.
// Chrome and Safari may send the audio to Google or Apple to recognise it: the screen says so first.

interface Alternative { transcript: string }
interface ResultEvent { results: ArrayLike<ArrayLike<Alternative>> }
interface Recognition {
  lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number;
  onresult: ((e: ResultEvent) => void) | null; onerror: ((e: { error?: string }) => void) | null; onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
type Ctor = new () => Recognition;

const ctor = (): Ctor | undefined => {
  if (typeof window === "undefined") return undefined;
  const w = window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
export const canListen = () => !!ctor();

/** "denied": the microphone is not allowed; "none": nothing was heard; "fail": the rest. */
export type VoiceError = "denied" | "none" | "fail";

export function listen(lang: string, on: { text(t: string): void; end(err?: VoiceError): void }): { stop(): void; abort(): void } {
  const C = ctor();
  if (!C) { on.end("fail"); return { stop() {}, abort() {} }; }
  const r = new C();
  r.lang = lang; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
  let heard = false, err: VoiceError | undefined, closed = false;
  const end = () => { if (closed) return; closed = true; on.end(err ?? (heard ? undefined : "none")); };
  r.onresult = (e) => {
    const t = Array.from(e.results, (x) => x[0]?.transcript ?? "").join(" ").replace(/\s+/g, " ").trim();
    if (t && !closed) { heard = true; on.text(t); }
  };
  r.onerror = (e) => { err = e.error === "not-allowed" || e.error === "service-not-allowed" ? "denied" : e.error === "no-speech" || e.error === "aborted" ? undefined : "fail"; };
  r.onend = end;
  try { r.start(); } catch { err = "fail"; end(); }
  return { stop: () => r.stop(), abort: () => { closed = true; r.abort(); } };
}
