import { useState } from "react";
import Icon from "./Icon";
import { setTheme, shownTheme } from "./theme";

/** Quick switch in the header: flips what is on screen; «system / light / dark» is in Settings. */
export default function ThemeButton({ label }: { label: string }) {
  const [spin, setSpin] = useState(0);
  return (
    <button type="button" className={`icon-btn${spin ? " is-spin" : ""}`} aria-label={label} data-testid="theme-toggle" onAnimationEnd={() => setSpin(0)}
      onClick={() => {
        setTheme(shownTheme() === "dark" ? "light" : "dark");
        setSpin(1);
      }}>
      <Icon name="theme" />
    </button>
  );
}
