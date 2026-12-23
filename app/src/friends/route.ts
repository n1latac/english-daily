// The shared route of a group: start, 30 days and the finish on one winding line, eight to a row.
// And the two lines that meet, on the invite and the first screen. Pure geometry, in svg units.
import type { Member } from "./api";

export type Pt = readonly [number, number];
export const COLS = 8, ROWS = 4, STEP = 40, ROW = 56;
export const VIEW = { w: COLS * STEP, h: ROWS * ROW } as const;
/** Node 0 is the start, 1…30 the days, 31 the finish. */
export const FINISH = 31;
export const DAYS = 30;
/** How far a turn swings out (the curve reaches three quarters of it). */
const BULGE = 22;

export function node(i: number): Pt {
  const n = Math.max(0, Math.min(FINISH, i)), row = Math.floor(n / COLS), col = n % COLS;
  return [STEP / 2 + (row % 2 ? COLS - 1 - col : col) * STEP, 24 + row * ROW];
}

/** The line from node `i` to the next one: straight, or a turn at the end of a row. */
export function link(i: number): string {
  const [x, y] = node(i), [x2, y2] = node(i + 1);
  if (y === y2) return `M${x} ${y}H${x2}`;
  const out = x > VIEW.w / 2 ? BULGE : -BULGE;
  return `M${x} ${y}C${x + out} ${y} ${x + out} ${y2} ${x} ${y2}`;
}

const cubic = (a: Pt, b: Pt, c: Pt, d: Pt, t: number): Pt => {
  const u = 1 - t, k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return [k[0] * a[0] + k[1] * b[0] + k[2] * c[0] + k[3] * d[0], k[0] * a[1] + k[1] * b[1] + k[2] * c[1] + k[3] * d[1]];
};

/** Points a marker passes on its way from one node to another, turns included. */
export function way(from: number, to: number): Pt[] {
  const out: Pt[] = [node(from)], d = to >= from ? 1 : -1;
  for (let i = from; i !== to; i += d) {
    const a = node(i), b = node(i + d);
    if (a[1] !== b[1]) {
      const o = a[0] > VIEW.w / 2 ? BULGE : -BULGE;
      for (const t of [.25, .5, .75]) out.push(cubic(a, [a[0] + o, a[1]], [b[0] + o, b[1]], b, t));
    }
    out.push(b);
  }
  return out;
}

export interface Pin { at: number; members: Member[]; /** how many more stand here than fit */ more: number }
/** Who stands where. The learner is always drawn, last and on top; more than three on one stop become «+n». */
export function pins(members: Member[]): Pin[] {
  const by = new Map<number, Member[]>();
  for (const m of members) by.set(m.done, [...(by.get(m.done) ?? []), m]);
  return [...by].sort((a, b) => a[0] - b[0]).map(([at, all]) => {
    const others = all.filter((m) => !m.me), me = all.filter((m) => m.me);
    const room = all.length > 3 ? 2 - me.length : 3;
    const shown = [...others.slice(0, all.length > 3 ? room : others.length), ...me];
    return { at, members: shown, more: all.length - shown.length };
  });
}

// ---------- two lines that meet ----------
export const MEET = { w: 360, h: 132 } as const;
const HER: Pt[][] = [[[-10, 34], [40, 34], [90, 34], [130, 34]], [[130, 34], [190, 34], [180, 66], [240, 66]], [[240, 66], [290, 66], [330, 66], [372, 66]]];
const MINE: Pt[][] = [[[-10, 98], [40, 98], [90, 98], [130, 98]], [[130, 98], [190, 98], [180, 66], [240, 66]]];
const sample = (parts: Pt[][], n: number) => parts.flatMap((p, k) => Array.from({ length: n + (k === parts.length - 1 ? 1 : 0) }, (_, i) => cubic(p[0], p[1], p[2], p[3], i / n)));
export const herLine = sample(HER, 14);
export const myLine = sample(MINE, 14);
