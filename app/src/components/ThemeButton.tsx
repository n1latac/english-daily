import { useState } from "react";
import Icon from "./Icon";

const THEME_KEY = "ed-theme";
const THEME_COLOR = { light: "#efede6", dark: "#17181c" } as const;

function currentTheme(): "light" | "dark" {
  const t = document.documentElement.dataset.theme;
  if (t === "light" || t === "dark") return t;
  return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export default function ThemeButton({ label }: { label: string }) {
  const [spin, setSpin] = useState(0);
  return (
    <button type="button" className={`icon-btn${spin ? " is-spin" : ""}`} aria-label={label} data-testid="theme-toggle" onAnimationEnd={() => setSpin(0)}
      onClick={() => {
        const next = currentTheme() === "dark" ? "light" : "dark";
        document.documentElement.dataset.theme = next;
        try { localStorage.setItem(THEME_KEY, next); } catch { /* private mode */ }
        document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[next]);
        setSpin(1);
      }}>
      <Icon name="theme" />
    </button>
  );
}
