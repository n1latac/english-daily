import { useState, type ComponentType } from "react";
import { useApp } from "../state/context";

type SheetProps = { open: boolean; onClose(): void };
let Sheet: ComponentType<SheetProps> | null = null;
let chunk: Promise<unknown> | undefined;
const load = () => (chunk ??= import("./ShareSheet").then((m) => { Sheet = m.default; }));

/** «Поделиться прогрессом». The sheet (and the canvas code) is its own chunk, fetched on hover, focus or tap. */
export default function ShareButton({ className = "pill" }: { className?: string }) {
  const { t } = useApp();
  const [open, setOpen] = useState(false);
  const [, ready] = useState(0);
  return (
    <>
      <button type="button" className={`${className} share-btn`} data-testid="share-button" onPointerEnter={load} onFocus={load}
        onClick={() => { void load().then(() => { ready((n) => n + 1); setOpen(true); }); }}>
        <svg viewBox="0 0 18 18" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 13 14 5" /><circle cx="4" cy="13" r="2.3" fill="currentColor" /><circle cx="14" cy="5" r="2.3" /></g></svg>
        {t.t("sh.button")}
      </button>
      {Sheet && <Sheet open={open} onClose={() => setOpen(false)} />}
    </>
  );
}
