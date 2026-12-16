import type { CSSProperties } from "react";

/** Progress bar; the fill is scaleX(--p), --p in 0…1, so it animates on transform only. */
export default function Bar({ value, title }: { value: number; title?: string }) {
  const p = Math.min(1, Math.max(0, value));
  return (
    <div className="bar" title={title} role="progressbar" aria-valuenow={Math.round(p * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div style={{ "--p": p } as CSSProperties} />
    </div>
  );
}
