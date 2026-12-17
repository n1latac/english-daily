import { useRef, type CSSProperties } from "react";
import type { DateKey } from "../types";
import { isActive, type MiniMonth, type useMonth } from "../state/views";
import Icon from "./Icon";

type Month = ReturnType<typeof useMonth>;
const v = (o: Record<string, string | number>) => o as CSSProperties;

/**
 * Month: day circles in a 7-column grid. Filled — whole plan, ring — part, plain number — missed.
 * Days in a row with practice sit on one band (the streak). Swipe or arrows change the month.
 */
export function MonthGrid({ m, onPick, prevLabel, nextLabel }: { m: Month; onPick(k: DateKey): void; prevLabel: string; nextLabel: string }) {
  const x0 = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const runs: { r: number; c: number; n: number; i: number }[] = [];
  for (let i = 0; i < m.cells.length; i++) {
    const c = i % 7;
    if (m.cells[i].cls === "empty" || !isActive(m.cells[i].cls) || (c > 0 && isActive(m.cells[i - 1].cls))) continue;
    let e = c;
    while (e < 6 && i + e - c + 1 < m.cells.length && isActive(m.cells[i + e - c + 1].cls)) e++;
    if (e > c) runs.push({ r: Math.floor(i / 7) + 1, c: c + 1, n: e - c + 1, i });
  }
  return (
    <div className={`map-box mc${m.color}`}
      onPointerDown={(e) => { x0.current = { x: e.clientX, y: e.clientY }; swiped.current = false; }}
      onPointerUp={(e) => {
        if (!x0.current) return;
        const dx = e.clientX - x0.current.x, dy = e.clientY - x0.current.y;
        x0.current = null;
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.3) { swiped.current = true; if (dx < 0 && m.canNext) m.next(); if (dx > 0 && m.canPrev) m.prev(); }
      }}>
      <div className="m-head">
        <button type="button" className="arr" onClick={m.prev} disabled={!m.canPrev} aria-label={prevLabel}><Icon name="left" /></button>
        <h2>{m.title} <small>{m.year}</small></h2>
        <button type="button" className="arr" onClick={m.next} disabled={!m.canNext} aria-label={nextLabel}><Icon name="right" /></button>
      </div>
      <div className="dows" aria-hidden="true">{m.dows.map((w) => <span key={w}>{w}</span>)}</div>
      <div key={m.key} className="cal mgrid is-in" style={v({ "--dir": m.dir })}>
        {runs.map((r) => <span key={`r${r.i}`} className="mrun" style={v({ gridRow: r.r, gridColumn: `${r.c} / span ${r.n}`, "--n": r.n, "--i": r.i })} />)}
        {m.cells.map((c, i) => c.k === null ? null : (
          <button key={c.k} type="button" className={`cell ${c.cls}${c.isToday ? " today" : ""}`} aria-label={c.label} data-date={c.k} data-status={c.cls}
            disabled={c.cls === "before"}
            style={v({ gridRow: Math.floor(i / 7) + 1, gridColumn: (i % 7) + 1, "--i": i })}
            onClick={() => { if (!swiped.current) onPick(c.k!); }}>
            <i /><span>{c.day}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Year: one small month per card, a dot per day in the same three states. */
export function YearGrid({ months, onPick, daysWord }: { months: MiniMonth[]; onPick(y: number, m: number): void; daysWord(n: number): string }) {
  return (
    <div className="map-box">
      <div className="year">
        {months.map((mm, idx) => (
          <button key={mm.key} type="button" className={`mm mc${mm.m + 1}`} style={v({ "--i": idx })} onClick={() => onPick(mm.y, mm.m)}>
            {/* the name is the visible text ("December 4") plus the unit for screen readers */}
            <span className="mm-h"><b>{mm.title}</b><span className="sr">: </span><small>{mm.active}<span className="sr"> {daysWord(mm.active)}</span></small></span>
            <span className="mm-g" aria-hidden="true">
              {Array.from({ length: mm.lead }, (_, i) => <b key={`e${i}`} />)}
              {mm.days.map((d) => <i key={d.k} className={`${d.cls}${d.isToday ? " today" : ""}`} />)}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
