// LanguageTool public API: no key, text goes to their server (the learner agrees once in the UI).
// Limits of the free tier: 20 KB of text per request, about 20 requests a minute.
import { CheckError, type CheckOptions, type CheckResult, type FetchLike, type Issue, type IssueCategory, type WritingProvider } from "./types";
import { applyAll, cleanIssues } from "./text";

export const LT_URL = "https://api.languagetool.org/v2/check";
export const LT_MAX_BYTES = 20_000;
/** Longest wait before the one retry after a 429; a longer one is the user's to wait out. */
const MAX_WAIT_MS = 8_000;

/** LanguageTool category / issue type → ours. */
export function mapCategory(categoryId?: string, issueType?: string): IssueCategory {
  const c = (categoryId ?? "").toUpperCase();
  const t = (issueType ?? "").toLowerCase();
  if (c === "TYPOS" || t === "misspelling") return "spelling";
  if (c === "PUNCTUATION" || c === "TYPOGRAPHY" || t === "typographical") return "punctuation";
  if (c === "GRAMMAR" || t === "grammar") return "grammar";
  if (["STYLE", "REDUNDANCY", "PLAIN_ENGLISH", "WORDINESS", "COLLOQUIALISMS", "CREATIVE_WRITING", "REPETITIONS_STYLE"].includes(c) || ["style", "register", "locale-violation", "uncategorized"].includes(t)) return "style";
  return "grammar";
}

interface LtMatch {
  message?: string; offset?: number; length?: number;
  replacements?: { value?: string }[];
  rule?: { issueType?: string; category?: { id?: string } };
}

export interface LtOptions {
  fetch?: FetchLike;
  url?: string;
  sleep?: (ms: number) => Promise<void>;
}

export function createLanguageTool(o: LtOptions = {}): WritingProvider {
  const doFetch: FetchLike = o.fetch ?? ((u, i) => fetch(u, i));
  const url = o.url ?? LT_URL;
  const sleep = o.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));

  async function post(body: string, signal?: AbortSignal): Promise<Response> {
    try {
      return await doFetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body, signal });
    } catch (e) {
      if ((e as Error)?.name === "AbortError") throw e;
      throw new CheckError("network");
    }
  }

  return {
    id: "languagetool",
    async check(text: string, opts: CheckOptions): Promise<CheckResult> {
      if (new TextEncoder().encode(text).length > LT_MAX_BYTES) throw new CheckError("tooLong");
      const body = new URLSearchParams({ text, language: "en-US", level: "default" }).toString();
      let res = await post(body, opts.signal);
      if (res.status === 429) {
        const secs = Number(res.headers.get("Retry-After"));
        const wait = Number.isFinite(secs) && secs > 0 ? secs * 1000 : 3000;
        if (wait > MAX_WAIT_MS) throw new CheckError("rate", undefined, 429, Math.ceil(wait / 1000));
        await sleep(wait);
        res = await post(body, opts.signal);
        if (res.status === 429) throw new CheckError("rate", undefined, 429, Math.ceil(wait / 1000));
      }
      if (res.status === 401 || res.status === 403) throw new CheckError("auth", undefined, res.status);
      if (res.status === 413) throw new CheckError("tooLong", undefined, 413);
      if (!res.ok) throw new CheckError("http", undefined, res.status);
      let json: unknown;
      try { json = await res.json(); } catch { throw new CheckError("badResponse"); }
      const matches = (json as { matches?: unknown })?.matches;
      if (!Array.isArray(matches)) throw new CheckError("badResponse");
      const raw: Issue[] = (matches as LtMatch[]).filter((m) => m && typeof m === "object").map((m) => ({
        offset: m.offset as number, length: m.length as number,
        message: m.message ?? "",
        replacements: (m.replacements ?? []).map((r) => r?.value).filter((v): v is string => typeof v === "string" && v.length > 0).slice(0, 5),
        category: mapCategory(m.rule?.category?.id, m.rule?.issueType),
      }));
      const issues = cleanIssues(raw, text.length);
      const corrected = applyAll(text, issues);
      return { issues, ...(corrected !== text ? { corrected } : {}) };
    },
  };
}
