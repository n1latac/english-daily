// The free check on our server (the `talk` Edge Function, action «write»): signed-in learners, the project's
// key, a small daily limit. Offered while the server is on (talk/access.ts). The client that talks to the
// server is loaded only when it is needed; positions of the mistakes are found here, as for an own key.
import { hasSession, serverOn } from "../talk/access";
import { parseAnswer } from "./claude";
import { applyAll } from "./text";
import { CheckError, type CheckErrorCode, type CheckOptions, type CheckResult, type FetchLike, type WritingProvider } from "./types";

/** The same number as on the server (supabase/functions/talk/write.ts). */
export const PROXY_MAX_CHARS = 3_000;
export interface ProxyOptions { url?: string; fetch?: FetchLike; token?: () => Promise<string | null>; signal?: AbortSignal }
export interface ProxyQuota { left: number; limit: number; full?: boolean; resetAt?: string }

const CODES: Record<string, CheckErrorCode> = {
  network: "network", offline: "network", auth: "signin", daily: "daily", full: "full", setup: "setup", refused: "refused", tooLong: "tooLong",
};
async function viaServer<T>(run: (api: typeof import("../talk/api")) => Promise<T>): Promise<T> {
  let api: typeof import("../talk/api");
  try { api = await import("../talk/api"); } catch { throw new CheckError("network"); }
  try { return await run(api); } catch (e) {
    if (!(e instanceof api.TalkError)) throw e;
    const err = new CheckError(CODES[e.code] ?? "http");
    err.resetAt = e.resetAt;
    throw err;
  }
}

export const proxyOffered = serverOn;
/** Offered, and the learner is signed in: works without any setting up. */
export const proxyReady = () => serverOn() && hasSession();
export const proxyQuota = (o: ProxyOptions = {}): Promise<ProxyQuota> => viaServer((api) => api.writeQuota(o));

export function createProxy(o: ProxyOptions & { onQuota?: (q: ProxyQuota) => void } = {}): WritingProvider | null {
  if (!o.url && !serverOn()) return null;
  return {
    id: "proxy",
    async check(text: string, opts: CheckOptions): Promise<CheckResult> {
      if (text.length > PROXY_MAX_CHARS) throw new CheckError("tooLong");
      const { result, quota } = await viaServer((api) => api.writeCheck({ ...o, signal: opts.signal }, text, opts.level, opts.lang));
      o.onQuota?.(quota);
      const r = parseAnswer(result, text);
      // the server sends only the mistakes; the corrected text is put together here
      return r.issues.length ? { ...r, corrected: applyAll(text, r.issues, []) } : r;
    },
  };
}
