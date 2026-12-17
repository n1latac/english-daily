import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { play, reducedMotion } from "./motion";

/** One split-flap digit: the top half falls (200ms), the bottom half opens with a bounce (260ms). */
function Flap({ v }: { v: string }) {
  const [bottom, setBottom] = useState(v);
  const [flip, setFlip] = useState<{ from: string; to: string } | null>(null);
  const prev = useRef(v);
  const ft = useRef<HTMLDivElement>(null), fb = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (v === prev.current) return;
    const from = prev.current;
    prev.current = v;
    if (reducedMotion() || typeof Element.prototype.animate !== "function") { setBottom(v); return; }
    setFlip({ from, to: v });
  }, [v]);

  useLayoutEffect(() => {
    if (!flip) return;
    const done = () => { setBottom(flip.to); setFlip(null); };
    const a = play(ft.current, [{ transform: "rotateX(0)" }, { transform: "rotateX(-90deg)" }], { duration: 200, easing: "ease-in", fill: "forwards" });
    if (!a) return done();
    a.onfinish = () => {
      const b = play(fb.current, [{ transform: "rotateX(90deg)" }, { transform: "rotateX(0)" }], { duration: 260, easing: "cubic-bezier(.3,1.5,.5,1)", fill: "forwards" });
      if (b) b.onfinish = done; else done();
    };
  }, [flip]);

  return (
    <div className="flap">
      <div className="h t"><span>{v}</span></div>
      <div className="h b"><span>{bottom}</span></div>
      {flip && <>
        <div ref={ft} className="h t ft"><span>{flip.from}</span></div>
        <div ref={fb} className="h b fb"><span>{flip.to}</span></div>
      </>}
    </div>
  );
}

export default function Streak({ n, caption, label }: { n: number; caption: string; label: string }) {
  const digits = String(n).split("");
  return (
    <div className="streak" data-testid="streak" data-count={n} role="img" aria-label={label}>
      <div className="flaps" aria-hidden="true">{digits.map((d, i) => <Flap key={digits.length - i} v={d} />)}</div>
      <small aria-hidden="true">{caption}</small>
    </div>
  );
}

