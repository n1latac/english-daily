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

/** "denied": the microphone is not allowed; "service": no recognition here (iPhone with dictation off, some home-screen apps); "none": nothing was heard; "fail": the rest. */
export type VoiceError = "denied" | "service" | "none" | "fail";

/** Safari can listen on without an end, ignore stop() or never answer: these end it anyway. */
const QUIET = 2_500, STOP = 1_500, DEAD = 20_000;

export function listen(lang: string, on: { text(t: string): void; end(err?: VoiceError): void }): { stop(): void; abort(): void } {
  const C = ctor();
  if (!C) { on.end("service"); return { stop() {}, abort() {} }; }
  const r = new C();
  r.lang = lang; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
  let heard = "", err: VoiceError | undefined, closed = false, timer: ReturnType<typeof setTimeout> | undefined;
  const after = (ms: number, f: () => void) => { clearTimeout(timer); timer = setTimeout(f, ms); };
  const quit = () => { try { r.abort(); } catch { /* not started */ } };
  const close = () => { closed = true; clearTimeout(timer); document.removeEventListener("visibilitychange", hidden); };
  const end = () => { if (closed) return; close(); on.end(err ?? (heard ? undefined : "none")); };
  const stop = () => { if (closed) return; try { r.stop(); } catch { /* already over */ } after(STOP, () => { end(); quit(); }); };
  // the screen was locked or another app opened: don't keep the microphone
  const hidden = () => { if (document.visibilityState === "hidden") { end(); quit(); } };
  r.onresult = (e) => {
    const t = joined(Array.from(e.results, (x) => x[0]?.transcript ?? ""));
    if (closed || !t || t === heard) return;
    heard = t; on.text(t); after(QUIET, stop);
  };
  r.onerror = (e) => { err = e.error === "not-allowed" ? "denied" : e.error === "service-not-allowed" || e.error === "language-not-supported" ? "service" : e.error === "no-speech" || e.error === "aborted" ? undefined : "fail"; };
  r.onend = end;
  document.addEventListener("visibilitychange", hidden);
  after(DEAD, () => { err = heard ? undefined : "service"; end(); quit(); });
  try { r.start(); } catch { err = "fail"; end(); }
  return { stop, abort: () => { if (closed) return; close(); quit(); } };
}

/** One line out of all the pieces. Safari may repeat a phrase as a new, longer piece: the longer one replaces it. */
export function joined(parts: string[]): string {
  const out: string[] = [];
  for (const p of parts.map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean)) {
    const last = out.at(-1)?.toLowerCase(), now = p.toLowerCase();
    if (last && (now === last || now.startsWith(`${last} `))) out[out.length - 1] = p; else out.push(p);
  }
  return out.join(" ");
}
