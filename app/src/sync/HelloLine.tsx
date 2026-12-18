// The signature of the sign-in page: the route line writes «hello» and stops at the door (the card).
// While a code is awaited the word is only planned (pale), and every digit writes one more letter;
// a wrong code winds the line back; once in, the line takes the colours of the months.
// Motion (design/MOTION.md): the line is ~150 short pieces shown one after another by `opacity`,
// the «you are here» ring moves by `transform` along the same points. Under «reduce motion» each state is just there.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { play, reducedMotion, sparks } from "../components/motion";
import { helloLine, type Line } from "./hello";

const v = (o: Record<string, string | number>) => o as CSSProperties;
const FORWARD_MS = 9, BACK_MS = 3.5, MAX_MS = 1300;
const VIEW = { side: "0 24 894.6 300", top: "-8 24 944 368" } as const;
const px = (p: readonly [number, number]) => `translate(${p[0]}px, ${p[1]}px)`;

/** The colours of the year along the word, piece `k` of `n` (without October's brown: next to the others it looks like dirt). */
const YEAR = [1, 2, 3, 4, 5, 6, 7, 8, 9, 12, 1];
const month = (k: number, n: number) => {
  const x = (k / Math.max(1, n - 1)) * (YEAR.length - 1), a = Math.min(YEAR.length - 2, Math.floor(x));
  return `color-mix(in oklab, var(--c-m${YEAR[a + 1]}) ${Math.round((x - a) * 100)}%, var(--c-m${YEAR[a]}))`;
};

interface Run { from: number; to: number; ms: number; wait: number }
interface Props {
  /** How many of the six stretches are written. */
  at: number;
  /** Where the card is: beside the word (desktop) or under it. */
  to: "side" | "top";
  busy?: boolean;
  arrived?: boolean;
  /** Bumped on each failure: the ring shakes its head. */
  bad?: number;
}

export default function HelloLine({ at, to, busy, arrived, bad = 0 }: Props) {
  const line: Line = helloLine(to);
  const total = line.pts.length - 1;
  // nothing is written on the first frame, so the word is written in front of the visitor
  const [run, setRun] = useState<Run & { stop: number }>({ from: 0, to: 0, ms: FORWARD_MS, wait: 0, stop: 0 });
  const busyTill = useRef(0);
  const here = useRef<SVGGElement>(null);
  const head = useRef<SVGGElement>(null);
  const end = useRef<SVGGElement>(null);
  const fx = useRef<HTMLDivElement>(null);
  const shown = useRef({ stop: 0, to });

  useEffect(() => {
    const prev = shown.current;
    if (prev.stop === at) { shown.current = { stop: at, to }; return; }
    const id = requestAnimationFrame(() => {
      shown.current = { stop: at, to };
      const from = line.at[prev.stop], end = line.at[at], n = Math.abs(end - from), now = performance.now();
      const ms = Math.min(end > from ? FORWARD_MS : BACK_MS, MAX_MS / n);
      const wait = end > from ? Math.max(0, busyTill.current - now) : 0;
      busyTill.current = reducedMotion() ? 0 : now + wait + n * ms;
      setRun({ from, to: end, ms, wait, stop: at });
    });
    return () => cancelAnimationFrame(id);
  }, [at, to, line]);

  // the ring rides at the head of the line
  useLayoutEffect(() => {
    const { from, to: end, ms, wait } = run;
    if (from === end) return;
    const way = line.pts.slice(Math.min(from, end), Math.max(from, end) + 1);
    if (end < from) way.reverse();
    play(here.current, way.map((p) => ({ transform: px(p) })), { duration: way.length * ms, delay: wait, easing: "linear" });
  }, [run]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (bad) play(head.current, [0, -9, 8, -5, 3, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 380 });
  }, [bad]);

  // in: wait for the line to finish the word, then the colours and the sparks
  const [inNow, setIn] = useState(false);
  useEffect(() => {
    if (!arrived) { setIn(false); return; }
    const id = setTimeout(() => { setIn(true); sparks(fx.current, end.current); }, Math.max(0, busyTill.current - performance.now()));
    return () => clearTimeout(id);
  }, [arrived]);

  let k = 0;
  return (
    <div className={`hl is-${to}${inNow ? " is-in" : ""}${busy ? " is-busy" : ""}`} data-testid="hello-line" data-at={at} aria-hidden="true"
      style={v({ "--from": run.from, "--ms": `${run.ms}ms`, "--wait": `${run.wait}ms` })}>
      <svg viewBox={VIEW[to]}>
        <path className="hl-lead is-plan" d="M-2400 300H0" />
        <g className="hl-plan">
          {line.segs.map((seg, s) => <path key={s} d={seg.map((p) => p.d).join("")} />)}
        </g>
        <path className="hl-lead" d="M-2400 300H0" />
        {line.segs.map((seg, s) => (
          <g key={s} className={`hl-seg${s < run.stop ? " on" : ""}`}>
            {seg.map((p) => {
              const i = k++;
              return (
                <path key={i} className={`hl-p${p.turn ? " is-turn" : ""}`} d={p.d} style={v({ "--i": i, "--m": month(i, total) })} />
              );
            })}
          </g>
        ))}
        {line.stops.slice(0, 6).map((p, s) => (
          <g key={s} transform={`translate(${p[0]} ${p[1]})`}><circle className={`hl-stop${s <= run.stop ? " on" : ""}`} r="14" style={v({ "--i": line.at[s] })} /></g>
        ))}
        <g ref={end} transform={`translate(${line.stops[6][0]} ${line.stops[6][1]})`}><circle className="hl-end" r="21" /></g>
        <g ref={here} className="hl-here" style={{ transform: px(line.stops[run.stop]) }}>
          <g ref={head}><circle className="hl-ping" r="21" /><circle className="hl-ring" r="21" /></g>
        </g>
      </svg>
      {/* the line goes on behind the card: pale until you are in */}
      {to === "side" && (
        <svg className="hl-on" viewBox={VIEW.side}><rect className="is-plan" x="894" y="183" width="1600" height="26" /><rect x="894" y="183" width="1600" height="26" /></svg>
      )}
      <div className="hl-fx" ref={fx} />
    </div>
  );
}
