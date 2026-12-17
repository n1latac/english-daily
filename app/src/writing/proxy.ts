// Slot for a future proxy (P2-2, accounts): same interface, the URL comes from config, and it will
// replace the learner's own key. Off while PROXY_URL is empty. The proxy answers with a CheckResult.
import { CheckError, type CheckOptions, type CheckResult, type FetchLike, type WritingProvider } from "./types";
import { cleanResult } from "./text";

/** Set when the proxy exists (build-time env or constant). Empty = the provider is not offered. */
export const PROXY_URL: string = (typeof import.meta !== "undefined" && (import.meta as { env?: Record<string, string> }).env?.VITE_WRITING_PROXY_URL) || "";

export function createProxy(o: { url?: string; fetch?: FetchLike; token?: () => string | null } = {}): WritingProvider | null {
  const url = o.url ?? PROXY_URL;
  if (!url) return null;
  const doFetch: FetchLike = o.fetch ?? ((u, i) => fetch(u, i));
  return {
    id: "proxy",
    async check(text: string, opts: CheckOptions): Promise<CheckResult> {
      let res: Response;
      try {
        const token = o.token?.();
        res = await doFetch(url, {
          method: "POST",
          headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify({ text, level: opts.level, lang: opts.lang }),
          signal: opts.signal,
        });
      } catch (e) {
        if ((e as Error)?.name === "AbortError") throw e;
        throw new CheckError("network");
      }
      if (res.status === 401 || res.status === 403) throw new CheckError("auth", undefined, res.status);
      if (res.status === 429) throw new CheckError("rate", undefined, 429);
      if (!res.ok) throw new CheckError("http", undefined, res.status);
      let json: unknown;
      try { json = await res.json(); } catch { throw new CheckError("badResponse"); }
      if (!json || typeof json !== "object" || !Array.isArray((json as { issues?: unknown }).issues)) throw new CheckError("badResponse");
      return cleanResult(json, text);
    },
  };
}
