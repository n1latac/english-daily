import { useLayoutEffect, useRef, type CSSProperties } from "react";
import type { DateKey } from "../types";
import { isActive, type StripDay } from "../state/views";
import { EASE, play, sparks } from "./motion";

/**
 * Seven day circles. Days in a row with practice share one soft band (the streak).
 * `celebrate` changes when today's plan has just been completed: the band grows into today,
 * today's circle pops and sparks fly.
 */
export default function WeekStrip({ days, sel, onPick, celebrate, label }: {
  days: StripDay[]; sel: DateKey; onPick(k: DateKey): void; celebrate: number; label: string;
}) {
  const box = useRef<HTMLDivElement>(null), layer = useRef<HTMLDivElement>(null);

  const runs: { from: number; to: number; endsToday: boolean }[] = [];
  for (let i = 0; i < 7; i++) {
    if (!isActive(days[i].cls)) continue;
    let j = i;
    while (j < 6 && isActive(days[j + 1].cls)) j++;
    if (j > i) runs.push({ from: i, to: j, endsToday: days[j].isToday });
    i = j;
  }

  useLayoutEffect(() => {
    if (!celebrate || !box.current) return;
    const today = box.current.querySelector<HTMLElement>(".wd.is-today");
    const circle = today?.querySelector("i");
    if (circle) play(circle, [{ transform: "scale(1)" }, { transform: "scale(1.14)", offset: .4 }, { transform: "scale(1)" }], { duration: 480, delay: 300, easing: EASE.pop });
    const run = box.current.querySelector<HTMLElement>(".run.grow");
    if (run) {
      const n = Number(run.dataset.n), w = run.offsetWidth, cw = (w - 38) / n;
      play(run, [{ transform: `scaleX(${(w - cw) / w})` }, { transform: "none" }], { duration: 520, easing: EASE.line });
    }
    sparks(layer.current, circle);
  }, [celebrate]);

  return (
    <div className="week" ref={box} role="group" aria-label={label}>
      {runs.map((r) => (
        <span key={`${r.from}-${r.to}`} className={`run${r.endsToday ? " grow" : ""}`} data-n={r.to - r.from}
          style={{ left: `calc(${r.from + .5} * 100% / 7 - 19px)`, width: `calc(${r.to - r.from} * 100% / 7 + 38px)` } as CSSProperties} />
      ))}
      {days.map((d) => (
        <button key={d.k} type="button" className={`wd ${d.cls}${d.isToday ? " is-today" : ""}${d.k === sel ? " is-selected" : ""}`}
          disabled={d.disabled} aria-pressed={d.k === sel} onClick={() => onPick(d.k)}>
          {/* the name starts with what is seen ("Mon 14"), so voice control can say it; the full date follows for screen readers */}
          <small>{d.dow}</small>{" "}<i>{d.day}</i><span className="sr">, {d.label}</span>
        </button>
      ))}
      <div className="sparks" ref={layer} aria-hidden="true" />
    </div>
  );
}
