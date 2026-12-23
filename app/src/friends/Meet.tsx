// Two route lines that become one: the friend's comes first, the learner's joins it once they accept.
// The line is drawn as short pieces that appear one after another (opacity only), the rings travel along it.
import { useLayoutEffect, useRef } from "react";
import { EASE, play, sparks } from "../components/motion";
import { herLine, MEET, myLine, type Pt } from "./route";
import { initial, v } from "./parts";

const px = (p: Pt) => `translate(${p[0]}px, ${p[1]}px)`;
const HER_FROM = 7, HER_TO = 36, MY_FROM = 7, MY_TO = myLine.length - 1;

function Line({ pts, cls, wait }: { pts: Pt[]; cls: string; wait: number }) {
  // each piece runs on into the next one, so no seams show between them
  return <g className={cls}>{pts.slice(1).map((p, i) => <path key={i} d={`M${pts[i]}L${p}${pts[i + 2] ? `L${pts[i + 2]}` : ""}`} style={v({ "--i": i, "--wait": `${wait}ms` })} />)}</g>;
}

export default function Meet({ her, me, met }: { her?: string; me?: string; met: boolean }) {
  const a = useRef<SVGGElement>(null), b = useRef<SVGGElement>(null), box = useRef<HTMLDivElement>(null), fx = useRef<HTMLDivElement>(null);
  const was = useRef(met);
  useLayoutEffect(() => {
    if (!met || was.current) return;
    was.current = true;
    const go = (pts: Pt[]) => pts.map((p) => ({ transform: px(p) }));
    play(a.current, go(herLine.slice(HER_FROM, HER_TO + 1)), { duration: 760, easing: EASE.line });
    play(b.current, go(myLine.slice(MY_FROM, MY_TO + 1)), { duration: 760, easing: EASE.line });
    sparks(fx.current, box.current?.querySelector(".fr-meet-at"));
  }, [met]);
  return (
    <div className={`fr-meet${met ? " is-met" : ""}`} ref={box} aria-hidden="true">
      <svg viewBox={`0 0 ${MEET.w} ${MEET.h}`}>
        <Line pts={myLine} cls="l-plan" wait={0} />
        <Line pts={herLine} cls="l-her" wait={0} />
        {met && <Line pts={myLine} cls="l-mine" wait={0} />}
        <circle className="fr-meet-at" cx="240" cy="66" r="11" />
        <g ref={a} style={{ transform: px(herLine[met ? HER_TO : HER_FROM]) }}><g className="p-her"><circle r="19" /><text y="6">{her ? initial(her) : ""}</text></g></g>
        <g ref={b} style={{ transform: px(myLine[met ? MY_TO : MY_FROM]) }}><g className="p-me"><circle r="19" /><text y="6">{me ? initial(me) : ""}</text></g></g>
      </svg>
      <div className="fr-fx" ref={fx} />
    </div>
  );
}
