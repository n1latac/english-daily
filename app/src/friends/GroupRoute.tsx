// One route for the whole group: the start, 30 days, the finish. Everyone stands where their days have
// taken them, the learner in the «here» colour. The list under it says the same in words, so this is a picture.
import { useLayoutEffect, useRef } from "react";
import { EASE, play } from "../components/motion";
import type { Member } from "./api";
import { DAYS, FINISH, link, node, pins, VIEW, way, type Pt } from "./route";
import { initial, v } from "./parts";

const px = (p: Pt) => `translate(${p[0]}px, ${p[1]}px)`;
/** How far apart people on one stop stand: every initial stays readable. */
const GAP = 20;

/** A person on the route: comes from the start the first time, then from the last stop to the new one. */
function Walker({ m, dx, wait }: { m: Member; dx: number; wait: number }) {
  const el = useRef<SVGGElement>(null), last = useRef(0);
  useLayoutEffect(() => {
    const from = last.current;
    last.current = m.done;
    if (from === m.done) return;
    const pts = way(from, m.done).map(([x, y], i, all): Pt => [x + (i === all.length - 1 ? dx : 0), y]);
    play(el.current, pts.map((p) => ({ transform: px(p) })), { duration: Math.min(1100, 380 + Math.abs(m.done - from) * 32), delay: from ? 0 : wait, easing: EASE.line, fill: "backwards" });
  }, [m.done]); // eslint-disable-line react-hooks/exhaustive-deps
  const [x, y] = node(m.done);
  return (
    <g ref={el} className={`gr-who${m.me ? " me" : ""}${m.today ? " on" : ""}`} style={{ transform: px([x + dx, y]) }}>
      <circle r="13" /><text y="4.5">{initial(m.name)}</text>
    </g>
  );
}

export default function GroupRoute({ members }: { members: Member[] }) {
  const mine = members.find((m) => m.me)?.done ?? 0;
  const far = Math.max(0, ...members.map((m) => m.done));
  const at = pins(members);
  // drawn in one fixed order, so a person keeps their place in the tree while walking; the learner is on top
  const spot = new Map(at.flatMap((p) => { const n = p.members.length + (p.more ? 1 : 0); return p.members.map((m, i) => [m.id, (i - (n - 1) / 2) * GAP] as const); }));
  const walkers = members.filter((m) => spot.has(m.id)).sort((a, b) => Number(a.me) - Number(b.me));
  const [fx, fy] = node(FINISH);
  return (
    <svg className="gr" viewBox={`0 0 ${VIEW.w} ${VIEW.h}`} aria-hidden="true" data-testid="fr-route" data-mine={mine}>
      {Array.from({ length: FINISH }, (_, i) => <path key={i} className={`gr-l${i < mine ? " mine" : i < far ? " far" : ""}`} d={link(i)} style={v({ "--i": i })} />)}
      {Array.from({ length: DAYS }, (_, i) => {
        const [x, y] = node(i + 1), ten = (i + 1) % 10 === 0;
        return (
          <g key={i}>
            <circle className={`gr-s${i < mine ? " mine" : ""}${ten ? " ten" : ""}`} cx={x} cy={y} r={ten ? 5.5 : 3.5} />
            {ten && <text className="gr-n" x={x} y={y + 25}>{i + 1}</text>}
          </g>
        );
      })}
      <circle className="gr-s ten mine" cx={node(0)[0]} cy={node(0)[1]} r="5.5" />
      <g className={`gr-end${mine >= DAYS ? " on" : ""}`} transform={`translate(${fx} ${fy})`}><circle r="11" /><path d="m0-6 1.8 3.9 4.2.5-3.1 2.9.8 4.2L0 3.4l-3.7 2.1.8-4.2L-6-1.6l4.2-.5z" /></g>
      {walkers.map((m, i) => <Walker key={m.id} m={m} dx={spot.get(m.id) ?? 0} wait={120 + i * 60} />)}
      {at.filter((p) => p.more > 0).map((p) => {
        const n = p.members.length + 1, [x, y] = node(p.at);
        return <g key={p.at} className="gr-more" transform={`translate(${x + ((n - 1) / 2) * GAP} ${y - 13})`}><circle r="9" /><text y="3.5">+{p.more}</text></g>;
      })}
    </svg>
  );
}
