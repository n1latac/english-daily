import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { reducedMotion } from "./motion";

/** Bottom sheet: slides up (440ms), content rises after it; closes on scrim, Esc or a swipe down > 80px. */
export default function Sheet({ open, onClose, title, sub, closeLabel, children }: {
  open: boolean; onClose(): void; title: string; sub?: string; closeLabel: string; children: ReactNode;
}) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  const el = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);

  useEffect(() => {
    if (open) {
      setMounted(true);
      const id = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
      return () => cancelAnimationFrame(id);
    }
    setShown(false);
    const h = setTimeout(() => setMounted(false), reducedMotion() ? 0 : 440);
    return () => clearTimeout(h);
  }, [open]);
  useEffect(() => { if (shown) el.current?.focus(); }, [shown]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [open, onClose]);

  if (!mounted) return null;
  const move = (y: number) => { if (el.current && drag.current !== null) el.current.style.transform = `translate(-50%, ${Math.max(0, y - drag.current)}px)`; };
  const end = (y: number) => {
    if (drag.current === null || !el.current) return;
    const dy = y - drag.current;
    drag.current = null;
    el.current.style.transition = ""; el.current.style.transform = "";
    if (dy > 80) onClose();
  };
  // portal: an animated (transformed) ancestor would trap position: fixed
  return createPortal(
    <>
      <div className={`scrim${shown ? " on" : ""}`} onClick={onClose} />
      <div ref={el} className={`sheet${shown ? " on" : ""}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <div className="sheet-head"
          onPointerDown={(e) => { drag.current = e.clientY; if (el.current) el.current.style.transition = "none"; (e.target as Element).setPointerCapture?.(e.pointerId); }}
          onPointerMove={(e) => move(e.clientY)} onPointerUp={(e) => end(e.clientY)} onPointerCancel={(e) => end(e.clientY)}>
          <button type="button" className="grab" aria-label={closeLabel} onClick={onClose} style={{ display: "block", border: 0, padding: 0 }} />
          <h3>{title}</h3>
          {sub && <p className="sheet-sub">{sub}</p>}
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </>,
    document.body,
  );
}
