// Colour theme: "system" follows prefers-color-scheme, "light"/"dark" are pinned.
// The choice lives in localStorage ("ed-theme") so the inline script in index.html applies it before the first paint.
export type ThemePref = "system" | "light" | "dark";
export const THEMES: readonly ThemePref[] = ["system", "light", "dark"];

const KEY = "ed-theme";
const COLOR = { light: "#efede6", dark: "#17181c" } as const;

export function themePref(): ThemePref {
  const t = document.documentElement.dataset.theme;
  return t === "light" || t === "dark" ? t : "system";
}

/** The theme on screen now: the pinned one, or what the system asks for. */
export function shownTheme(): "light" | "dark" {
  const p = themePref();
  if (p !== "system") return p;
  return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function setTheme(p: ThemePref) {
  const root = document.documentElement;
  if (p === "system") delete root.dataset.theme;
  else root.dataset.theme = p;
  try {
    if (p === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, p);
  } catch { /* private mode */ }
  // the browser bar: pinned → one colour for both metas; system → each meta back to its own media
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
    const own = m.media.includes("dark") ? COLOR.dark : COLOR.light;
    m.content = p === "system" ? own : COLOR[p];
  });
  dispatchEvent(new CustomEvent("ed-theme", { detail: p }));
}
