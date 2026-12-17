// Motion helpers. Rules: design/MOTION.md. Only transform/opacity; nothing moves when the user asks for reduced motion.
import { useEffect, useRef, useState } from "react";

export const EASE = {
  out: "cubic-bezier(.2,.8,.2,1)",
  in: "cubic-bezier(.6,0,.9,.4)",
  line: "cubic-bezier(.65,0,.25,1)",
  pop: "cubic-bezier(.3,1.7,.5,1)",
  snap: "cubic-bezier(.3,1.4,.5,1)",
};

export function reducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** element.animate that does nothing (returns null) under reduced motion or where WAAPI is missing (tests). */
export function play(el: Element | null | undefined, frames: Keyframe[], opts: KeyframeAnimationOptions): Animation | null {
  if (!el || reducedMotion() || typeof (el as HTMLElement).animate !== "function") return null;
  return el.animate(frames, opts);
}

/** 14 dots in month colours flying out of the centre of `from`, drawn inside `layer` (an empty, React-free element). */
export function sparks(layer: HTMLElement | null, from: Element | null | undefined) {
  if (!layer || !from || reducedMotion() || typeof layer.animate !== "function") return;
  const r = from.getBoundingClientRect(), R = layer.getBoundingClientRect();
  const cx = r.left - R.left + r.width / 2 - 3.5, cy = r.top - R.top + r.height / 2 - 3.5;
  for (let i = 0; i < 14; i++) {
    const s = document.createElement("span"), a = (i / 14) * Math.PI * 2, d = 26 + ((i * 37) % 26);
    s.className = "spark";
    s.style.left = `${cx}px`; s.style.top = `${cy}px`; s.style.background = `var(--c-m${(i % 12) + 1})`;
    layer.appendChild(s);
    const an = s.animate(
      [{ transform: "translate(0,0) scale(1)", opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d}px) scale(.2)`, opacity: 0 }],
      { duration: 720 + i * 10, delay: 380, easing: EASE.out, fill: "backwards" },
    );
    an.onfinish = () => s.remove();
  }
}

export function vibrate(ms = 8) {
  try { navigator.vibrate?.(ms); } catch { /* blocked before first tap */ }
}

/**
 * True while `key` is still the first thing the page showed (the screen right after load).
 * The first screen must paint at once: an entrance from `opacity: 0` hides it from the
 * browser and pushes Largest Contentful Paint back by the whole animation (docs/lighthouse.md).
 * So it only settles on `transform`, and the full fade-in entrances play from the first change on.
 * `null` means nothing real is shown yet (the loading dot).
 */
export function useFirstShow(key: string | number | null): boolean {
  const first = useRef<string | number | null>(null);
  const [gone, setGone] = useState(false);
  if (first.current === null && key !== null) first.current = key;
  useEffect(() => { if (key !== null && first.current !== null && key !== first.current) setGone(true); }, [key]);
  return !gone && key !== null && key === first.current;
}
