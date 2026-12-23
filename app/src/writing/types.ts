// Writing check (P3-3): the contract every provider fulfils. No UI and no storage in this folder,
// so the own key, LanguageTool and our server (proxy.ts) look the same to the screen.
import type { Level, UiLang } from "../types";

export type IssueCategory = "grammar" | "spelling" | "style" | "punctuation";
export const CATEGORIES: IssueCategory[] = ["grammar", "spelling", "style", "punctuation"];

export interface Issue {
  /** Position in the checked text (UTF-16 units, like String.slice). */
  offset: number;
  length: number;
  /** Short explanation, in the interface language where the provider can (Claude), else English (LanguageTool). */
  message: string;
  /** Suggested replacements, best first. May be empty (then there is nothing to apply). */
  replacements: string[];
  category: IssueCategory;
}

export interface CheckResult {
  issues: Issue[];
  /** The whole text with the fixes applied. */
  corrected?: string;
  /** A few sentences about what to work on. */
  explanation?: string;
  /** CEFR level of the text (Claude only). */
  levelEstimate?: Level;
  /** 3–5 useful phrases from or for the text, to become cards. */
  phrases?: string[];
}

export interface CheckOptions {
  /** The learner's level: sets how strict the check is. */
  level: Level;
  /** Language of the explanations. */
  lang: UiLang;
  signal?: AbortSignal;
}

export type ProviderId = "languagetool" | "claude" | "proxy";

export interface WritingProvider {
  id: ProviderId;
  check(text: string, opts: CheckOptions): Promise<CheckResult>;
}

/** Why a check failed; the UI shows a message per code and keeps the draft. */
export type CheckErrorCode =
  | "network"    // offline, DNS, blocked by the browser
  | "auth"       // 401/403: the key is wrong or missing
  | "rate"       // 429 (after one retry) or overloaded
  | "tooLong"    // over the provider's limit
  | "badResponse" // the answer was not what we asked for
  | "signin"     // our server: not signed in, or the session is over
  | "daily"      // our server: the learner's checks for today are used up
  | "full"       // our server: the whole site's limit for today
  | "setup"      // our server: not configured yet
  | "refused"    // the model declined the text
  | "http";      // any other status

export class CheckError extends Error {
  /** When a daily limit resets (our server only). */
  resetAt?: string;
  constructor(public code: CheckErrorCode, message?: string, public status?: number, public retryAfter?: number) {
    super(message ?? code);
    this.name = "CheckError";
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
