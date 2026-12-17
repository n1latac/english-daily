// Language of the pages a visitor sees before having a profile (landing, privacy).
// The landing has its own address per language — /, /en/, /uk/ (the build prerenders each,
// see vite.config.ts) — and remembers a choice made on it, so the onboarding starts in it too.
import type { UiLang } from "../types";

export const LANG_KEY = "english-daily:lang";
const isLang = (x: unknown): x is UiLang => x === "ru" || x === "uk" || x === "en";

/** The language of the address: /en/ and /uk/ under the site base, else null (the root is Russian). */
export function pathLang(path = typeof location === "undefined" ? "/" : location.pathname): UiLang | null {
  const rest = path.startsWith(import.meta.env.BASE_URL) ? path.slice(import.meta.env.BASE_URL.length) : path.replace(/^\//, "");
  const m = /^(en|uk)(\/|\/index\.html)?$/.exec(rest);
  return m ? (m[1] as UiLang) : null;
}

export function storedLang(): UiLang | null {
  try { const v = localStorage.getItem(LANG_KEY); return isLang(v) ? v : null; } catch { return null; }
}

export function saveLang(l: UiLang) {
  try { localStorage.setItem(LANG_KEY, l); } catch { /* private mode */ }
}

/** The landing's language: the address, then a choice made earlier, then Russian (= the prerendered root). */
export const landingLang = (): UiLang => pathLang() ?? storedLang() ?? "ru";

/** Where each language version of the landing lives. */
export const langHref = (l: UiLang) => import.meta.env.BASE_URL + (l === "ru" ? "" : `${l}/`);
