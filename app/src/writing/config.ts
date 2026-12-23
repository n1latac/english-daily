// Settings of the writing check. The Claude key sits under its own localStorage key: the export,
// the QR transfer and the share link are built from profile / history / phrases only, so it never leaves.
import { browserKeyValue, KEYS, touched, type KeyValue } from "../storage";
import { createClaude, DEFAULT_MODEL, CLAUDE_MODELS } from "./claude";
import { createLanguageTool } from "./languagetool";
import { createProxy, proxyOffered, proxyReady, type ProxyQuota } from "./proxy";
import type { FetchLike, ProviderId, WritingProvider } from "./types";

export interface WritingPrefs {
  provider: ProviderId;
  model: string;
  /** The learner agreed that text goes to LanguageTool's server. */
  ltConsent: boolean;
}

export const DEFAULT_PREFS: WritingPrefs = { provider: "languagetool", model: DEFAULT_MODEL, ltConsent: false };

let kv: KeyValue | null = null;
const store = () => (kv ??= browserKeyValue());
/** For tests. */
export function useKeyValue(next: KeyValue | null) { kv = next; }

/** The choice of the learner; before any choice, the free check for those who are signed in. Never one that is off. */
function pickProvider(p: unknown): ProviderId {
  if (p === "claude" || p === "languagetool") return p;
  return p === "proxy" ? (proxyOffered() ? "proxy" : "languagetool") : proxyReady() ? "proxy" : "languagetool";
}

export function loadPrefs(): WritingPrefs {
  try {
    const raw = JSON.parse(store().getItem(KEYS.writingPrefs) ?? "null") as Partial<WritingPrefs> | null;
    return {
      provider: pickProvider(raw?.provider),
      model: (CLAUDE_MODELS as readonly string[]).includes(raw?.model ?? "") ? raw!.model! : DEFAULT_MODEL,
      ltConsent: raw?.ltConsent === true,
    };
  } catch { return { ...DEFAULT_PREFS, provider: pickProvider(undefined) }; }
}

export function savePrefs(patch: Partial<WritingPrefs>): WritingPrefs {
  const next = { ...loadPrefs(), ...patch };
  try { store().setItem(KEYS.writingPrefs, JSON.stringify(next)); touched(); } catch { /* blocked storage: lives until reload */ }
  return next;
}

export function loadApiKey(): string {
  try { return store().getItem(KEYS.claudeKey) ?? ""; } catch { return ""; }
}
export function saveApiKey(key: string) {
  try {
    const k = key.trim();
    if (k) store().setItem(KEYS.claudeKey, k); else store().removeItem(KEYS.claudeKey);
  } catch { /* blocked storage */ }
}
export function deleteApiKey() { saveApiKey(""); }
/** What the UI may show of a key: never the whole of it. */
export function maskKey(key: string): string {
  return key.length <= 8 ? "••••" : `${key.slice(0, 7)}…${key.slice(-4)}`;
}

/** The free check on our server comes first while it is on. */
export function availableProviders(): ProviderId[] {
  return [...(proxyOffered() ? (["proxy"] as const) : []), "languagetool", "claude"];
}

/** The provider the prefs ask for, or null when it cannot work yet (no key, no consent). */
export function providerFor(prefs: WritingPrefs, o: { fetch?: FetchLike; onQuota?: (q: ProxyQuota) => void } = {}): WritingProvider | null {
  if (prefs.provider === "proxy") return createProxy(o);
  if (prefs.provider === "claude") {
    const apiKey = loadApiKey();
    return apiKey ? createClaude({ apiKey, model: prefs.model, fetch: o.fetch }) : null;
  }
  return createLanguageTool({ fetch: o.fetch });
}
