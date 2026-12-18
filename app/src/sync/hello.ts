// The word the route line writes on the sign-in page: one stroke, «hello», cut into six stretches
// (h · e · l · l · o · the way to the door), one per digit of the code. Pure geometry, no DOM:
// each stretch is sampled into short pieces that HelloLine shows one after another.
export type Pt = readonly [number, number];
export interface Piece { d: string; /** the pen turns back here: the end is round, not cut */ turn: boolean }
export interface Line { segs: Piece[][]; /** where each piece starts, plus the very end */ pts: Pt[]; /** index of the piece at each of the 7 stops */ at: number[]; stops: Pt[] }

const BASE = 300;
const SLANT = 0.14;
const PIECE = 17;

const letterL = (x: number) =>
  `M${x} 300C${x + 50} 292 ${x + 97} 178 ${x + 97} 96C${x + 97} 56 ${x + 86} 40 ${x + 74} 40C${x + 58} 40 ${x + 51} 66 ${x + 51} 100L${x + 51} 246C${x + 51} 284 ${x + 66} 300 ${x + 92} 300L${x + 115} 300`;

const WORD = [
  "M0 300C50 292 97 178 97 96C97 56 86 40 74 40C58 40 51 66 51 100L51 300C51 232 78 182 112 182C140 182 149 206 149 236L149 254C149 286 162 300 186 300L200 300",
  "M200 300C252 300 298 264 298 222C298 194 283 180 264 180C238 180 225 208 225 240C225 280 246 300 276 300L322 300",
  letterL(322),
  letterL(437),
  // the pen goes up over the top to the right shoulder, comes back the same way and round, and leaves on the right
  "M552 300C598 298 606 180 664 180C700 180 720 206 720 240C720 206 700 180 664 180C628 180 608 206 608 240C608 276 630 300 664 300C700 300 718 272 722 240C726 208 744 196 772 196",
];
/** The last stretch: to the side of the card next to the word, or down to the top of the card under it. */
const TO_SIDE = "M772 196L880 196"; // 880 leans to 894.6: the edge of the drawing
const TO_TOP = "M772 196L804 196C846 196 868 222 874 262L893 392";

type Cubic = [Pt, Pt, Pt, Pt];
function parse(d: string): Cubic[] {
  const out: Cubic[] = [];
  let p: Pt = [0, 0];
  for (const [, cmd, args] of d.matchAll(/([MCL])([^MCL]*)/g)) {
    const n = args.trim().split(/\s+/).map(Number);
    if (cmd === "M") p = [n[0], n[1]];
    else {
      const q: Cubic = cmd === "L" ? [p, p, [n[0], n[1]], [n[0], n[1]]] : [p, [n[0], n[1]], [n[2], n[3]], [n[4], n[5]]];
      out.push(q);
      p = q[3];
    }
  }
  return out;
}
const lean = ([x, y]: Pt): Pt => [x + (BASE - y) * SLANT, y];
const at = (c: Cubic, t: number): Pt => {
  const u = 1 - t, k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return [0, 1].map((i) => c.reduce((s, p, j) => s + p[i] * k[j], 0)) as unknown as Pt;
};

/** `n` + 1 points at equal steps along the path. */
function walk(d: string, n: (len: number) => number): Pt[] {
  const fine: Pt[] = parse(d).flatMap((c, i) => Array.from({ length: i ? 40 : 41 }, (_, k) => lean(at(c, (k + (i ? 1 : 0)) / 40))));
  const len = [0];
  for (let i = 1; i < fine.length; i++) len.push(len[i - 1] + Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1]));
  const total = len[len.length - 1], count = n(total);
  let j = 1;
  return Array.from({ length: count + 1 }, (_, i) => {
    const want = (total * i) / count;
    while (j < len.length - 1 && len[j] < want) j++;
    const f = len[j] === len[j - 1] ? 0 : (want - len[j - 1]) / (len[j] - len[j - 1]);
    return [fine[j - 1][0] + (fine[j][0] - fine[j - 1][0]) * f, fine[j - 1][1] + (fine[j][1] - fine[j - 1][1]) * f] as Pt;
  });
}
const r1 = (n: number) => Math.round(n * 10) / 10;

const cache: Partial<Record<"side" | "top", Line>> = {};
export function helloLine(to: "side" | "top"): Line {
  if (cache[to]) return cache[to];
  const line: Line = { segs: [], pts: [], at: [0], stops: [] };
  for (const d of [...WORD, to === "side" ? TO_SIDE : TO_TOP]) {
    const SUB = 4;
    const p = walk(d, (len) => Math.max(3, Math.round(len / PIECE)) * SUB);
    const n = (p.length - 1) / SUB;
    const dir = (i: number) => Math.atan2(p[i + 1][1] - p[i][1], p[i + 1][0] - p[i][0]);
    const sharp = (i: number) => i > 0 && i < p.length - 1 && Math.cos(dir(i) - dir(i - 1)) < 0.3;
    line.segs.push(Array.from({ length: n }, (_, i) => {
      // cut ends, each piece reaching a hair into the next one: round ends would show as beads along the edge
      const q = p.slice(i * SUB, i * SUB + SUB + 1), z = q[SUB], next = p[i * SUB + SUB + 1];
      if (next) q.push([z[0] + (next[0] - z[0]) * 0.3, z[1] + (next[1] - z[1]) * 0.3]);
      return { d: `M${q.map((x) => x.map(r1).join(" ")).join("L")}`, turn: [-1, 0, 1].some((k) => sharp((i + 1) * SUB + k) || sharp(i * SUB + k)) };
    }));
    if (!line.stops.length) line.stops.push(p[0]);
    line.stops.push(p[p.length - 1]);
    for (let i = 0; i < n; i++) line.pts.push(p[i * SUB]);
    line.at.push(line.pts.length);
  }
  line.pts.push(line.stops[6]);
  return (cache[to] = line);
}
