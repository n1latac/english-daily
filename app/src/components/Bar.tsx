import type { CSSProperties } from "react";

/** Progress bar; the fill is scaleX(--p), --p in 0…1, so it animates on transform only. */
/** `label` names the bar for screen readers (role="progressbar" needs a name). */
export default function Bar({ value, title, label }: { value: number; title?: string; label: string }) {
  const p = Math.min(1, Math.max(0, value));
  return (
    <div className="bar" title={title} role="progressbar" aria-label={label} aria-valuenow={Math.round(p * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div style={{ "--p": p } as CSSProperties} />
    </div>
  );
}
