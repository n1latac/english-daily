// Pure helpers over a text and its issues: words, goals, applying a fix, a word diff, cleaning
// whatever a provider returned. Used by the providers, the screen and the adaptive plan.
import type { Level } from "../types";
import { CATEGORIES, type CheckResult, type Issue, type IssueCategory } from "./types";

export function wordCount(text: string): number {
  return text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
}

/** Words a text of this level should have: a goal, not a limit. */
export const WORD_GOALS: Record<Level, [number, number]> = {
  A1: [40, 60], A2: [60, 80], B1: [120, 150], B2: [180, 220], C1: [250, 300],
};

export function applyFix(text: string, issues: Issue[], index: number, replacement: string): { text: string; issues: Issue[] } {
  const it = issues[index];
  if (!it) return { text, issues };
  const delta = replacement.length - it.length;
  const next = text.slice(0, it.offset) + replacement + text.slice(it.offset + it.length);
  const rest: Issue[] = [];
  issues.forEach((o, i) => {
    if (i === index) return;
    const overlaps = o.offset < it.offset + it.length && it.offset < o.offset + o.length;
    if (overlaps) return; // the fix swallowed it
    rest.push(o.offset >= it.offset + it.length ? { ...o, offset: o.offset + delta } : o);
  });
  return { text: next, issues: rest };
}

/** Text with the first replacement of every issue applied; overlapping issues are skipped. Style hints are left out. */
export function applyAll(text: string, issues: Issue[], skip: IssueCategory[] = ["style"]): string {
  const sorted = issues.filter((i) => i.replacements.length && !skip.includes(i.category)).sort((a, b) => a.offset - b.offset);
  let out = "", at = 0;
  for (const i of sorted) {
    if (i.offset < at) continue;
    out += text.slice(at, i.offset) + i.replacements[0];
    at = i.offset + i.length;
  }
  return out + text.slice(at);
}

export interface DiffPart { type: "same" | "del" | "add"; text: string }

/** Word-level diff (LCS): what was removed from `a` and what was added in `b`. Texts are capped by the callers. */
export function diffWords(a: string, b: string): DiffPart[] {
  const tok = (s: string) => s.match(/\s+|[^\s]+/g) ?? [];
  const x = tok(a), y = tok(b);
  const n = x.length, m = y.length;
  if (n * m > 1_000_000) return [{ type: "del", text: a }, { type: "add", text: b }];
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = x[i] === y[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const out: DiffPart[] = [];
  const push = (type: DiffPart["type"], text: string) => {
    const last = out[out.length - 1];
    if (last && last.type === type) last.text += text; else out.push({ type, text });
  };
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) { push("same", x[i]); i++; j++; }
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) push("del", x[i++]);
    else push("add", y[j++]);
  }
  while (i < n) push("del", x[i++]);
  while (j < m) push("add", y[j++]);
  return out;
}

export const MAX_ISSUES = 200;

const isCategory = (x: unknown): x is IssueCategory => CATEGORIES.includes(x as IssueCategory);
const str = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");

/** Drops everything that does not fit the text, so a provider (or a stored result) can never break the screen. */
export function cleanIssues(raw: unknown, textLength: number): Issue[] {
  if (!Array.isArray(raw)) return [];
  const out: Issue[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const offset = o.offset, length = o.length;
    if (typeof offset !== "number" || typeof length !== "number" || !Number.isInteger(offset) || !Number.isInteger(length)) continue;
    if (offset < 0 || length < 1 || offset + length > textLength) continue;
    const replacements = Array.isArray(o.replacements)
      ? [...new Set(o.replacements.filter((s): s is string => typeof s === "string" && s.length <= 500))].slice(0, 5) : [];
    out.push({ offset, length, message: str(o.message, 400), replacements, category: isCategory(o.category) ? o.category : "grammar" });
    if (out.length >= MAX_ISSUES) break;
  }
  return out.sort((a, b) => a.offset - b.offset);
}

export const LEVEL_IDS: Level[] = ["A1", "A2", "B1", "B2", "C1"];

/** A provider answer (or a saved one) in the one shape the rest of the app trusts. */
export function cleanResult(raw: unknown, text: string): CheckResult {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const res: CheckResult = { issues: cleanIssues(o.issues, text.length) };
  const corrected = str(o.corrected, text.length * 2 + 200);
  if (corrected) res.corrected = corrected;
  const explanation = str(o.explanation, 1200);
  if (explanation) res.explanation = explanation;
  if (LEVEL_IDS.includes(o.levelEstimate as Level)) res.levelEstimate = o.levelEstimate as Level;
  if (Array.isArray(o.phrases)) {
    const ph = [...new Set(o.phrases.map((p) => str(p, 120)).filter(Boolean))].slice(0, 5);
    if (ph.length) res.phrases = ph;
  }
  return res;
}
