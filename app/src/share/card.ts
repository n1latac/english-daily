// PNG card of a progress snapshot, drawn on a canvas: 1080×1350 for stories, 1200×630 for posts
// and link previews. Colours come from the current theme, fonts are the page's own.
import { LEVELS, type Level } from "../types";
import { addDays, parseKey } from "../engine/date";
import type { T } from "../i18n";
import { mapActive, type Snapshot } from "./snapshot";

export type CardFormat = "story" | "post";
export const CARD_SIZE: Record<CardFormat, [number, number]> = { story: [1080, 1350], post: [1200, 630] };

interface Pal { bg: string; surface: string; ink: string; ink2: string; track: string; line: string; accent: string; here: string; m: string[] }

function palette(): Pal {
  const cs = getComputedStyle(document.documentElement);
  const v = (n: string, d: string) => cs.getPropertyValue(n).trim() || d;
  return {
    bg: v("--c-bg", "#efede6"), surface: v("--c-surface", "#fbfaf6"), ink: v("--c-ink", "#1c2240"), ink2: v("--c-ink-2", "#5f647a"),
    track: v("--c-track", "#e2ded3"), line: v("--c-line", "#d9d5c9"), accent: v("--c-accent", "#2f4bd8"), here: v("--c-here", "#e8502f"),
    m: Array.from({ length: 12 }, (_, i) => v(`--c-m${i + 1}`, "#2f4bd8")),
  };
}

const SERIF = '"Literata", Georgia, serif';
const UI = '"Golos Text", system-ui, sans-serif';

/** Canvas does not wait for web fonts by itself. */
async function fontsReady() {
  try {
    await Promise.all([`600 100px ${SERIF}`, `400 40px ${SERIF}`, `400 30px ${UI}`, `600 30px ${UI}`].map((f) => document.fonts.load(f)));
  } catch { /* fallback fonts are fine */ }
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, maxLines: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width <= width || !cur) cur = next;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const cut = lines.slice(0, maxLines);
    let last = cut[maxLines - 1];
    while (last && ctx.measureText(`${last}…`).width > width) last = last.slice(0, -1);
    cut[maxLines - 1] = `${last.trimEnd()}…`;
    return cut;
  }
  return lines;
}

function logo(ctx: CanvasRenderingContext2D, p: Pal, x: number, y: number, s: number) {
  ctx.lineCap = "round";
  ctx.strokeStyle = p.accent; ctx.lineWidth = s * 0.28;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + s * 1.7, y); ctx.stroke();
  ctx.fillStyle = p.surface; ctx.strokeStyle = p.ink; ctx.lineWidth = s * 0.17;
  ctx.beginPath(); ctx.arc(x + s * 0.85, y, s * 0.33, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.fillStyle = p.ink; ctx.font = `600 ${s * 0.95}px ${UI}`; ctx.textBaseline = "middle";
  ctx.fillText("English Daily", x + s * 2.2, y + s * 0.04);
  ctx.textBaseline = "alphabetic";
}

/** Weeks as columns, Monday on top; days in a row sit on one band, like the app's calendar. */
function drawMap(ctx: CanvasRenderingContext2D, p: Pal, map: NonNullable<Snapshot["map"]>, x: number, y: number, w: number, maxWeeks: number, labels: (m: number) => string) {
  const totalWeeks = Math.ceil(map.s.length / 7);
  const weeks = Math.min(maxWeeks, totalWeeks);
  const skip = (totalWeeks - weeks) * 7;
  const cell = w / weeks;
  const top = y + cell * 0.9;
  ctx.font = `500 ${Math.round(cell * 0.5)}px ${UI}`; ctx.fillStyle = p.ink2;
  // a label where a month starts; a month cut short at the left edge gives way to the next one
  const starts: { c: number; m: number }[] = [];
  for (let c = 0; c < weeks; c++) {
    const m = parseKey(addDays(map.f, skip + c * 7 + 3)).getMonth();
    if (!starts.length || starts[starts.length - 1].m !== m) starts.push({ c, m });
  }
  starts.forEach((st, i) => {
    const next = starts[i + 1];
    if ((next && next.c - st.c < 3) || weeks - st.c < 2) return;
    ctx.fillText(labels(st.m), x + st.c * cell + cell * 0.12, y + cell * 0.45);
  });
  const active = (i: number) => map.s[i] === "f" || map.s[i] === "p";
  for (let c = 0; c < weeks; c++) {
    for (let r = 0; r < 7; r++) {
      const i = skip + c * 7 + r;
      if (i >= map.s.length || !active(i) || (r > 0 && active(i - 1))) continue;
      let e = r;
      while (e < 6 && active(i + e - r + 1)) e++;
      if (e === r) continue;
      const mo = parseKey(addDays(map.f, i)).getMonth();
      ctx.globalAlpha = 0.22; ctx.fillStyle = p.m[mo];
      const bw = cell * 0.74;
      ctx.beginPath(); ctx.roundRect(x + c * cell + (cell - bw) / 2, top + r * cell + (cell - bw) / 2, bw, (e - r) * cell + bw, bw / 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
  }
  for (let c = 0; c < weeks; c++) {
    for (let r = 0; r < 7; r++) {
      const i = skip + c * 7 + r;
      if (i >= map.s.length) continue;
      const ch = map.s[i];
      const cx = x + c * cell + cell / 2, cy = top + r * cell + cell / 2;
      const col = p.m[parseKey(addDays(map.f, i)).getMonth()];
      ctx.beginPath();
      if (ch === "f") { ctx.fillStyle = col; ctx.arc(cx, cy, cell * 0.34, 0, Math.PI * 2); ctx.fill(); }
      else if (ch === "p") { ctx.strokeStyle = col; ctx.lineWidth = cell * 0.12; ctx.fillStyle = p.surface; ctx.arc(cx, cy, cell * 0.28, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      else if (ch === "m") { ctx.fillStyle = p.track; ctx.arc(cx, cy, cell * 0.2, 0, Math.PI * 2); ctx.fill(); }
      else if (ch === "r") { ctx.fillStyle = p.track; ctx.arc(cx, cy, cell * 0.12, 0, Math.PI * 2); ctx.fill(); }
      else if (ch === "n") { ctx.strokeStyle = p.here; ctx.lineWidth = cell * 0.1; ctx.arc(cx, cy, cell * 0.26, 0, Math.PI * 2); ctx.stroke(); }
    }
  }
  return cell * 0.9 + cell * 7;
}

/** A1 … C1 on one line: passed levels filled, the target as a ring, the way to it dashed. */
function drawRoute(ctx: CanvasRenderingContext2D, p: Pal, lv: NonNullable<Snapshot["lv"]>, x: number, y: number, w: number, s: number, goal: string) {
  const step = w / (LEVELS.length - 1);
  const at = (l: Level) => x + LEVELS.indexOf(l) * step;
  const a = at(lv.a), b = at(lv.b);
  ctx.lineCap = "round";
  ctx.strokeStyle = p.track; ctx.lineWidth = s * 0.22;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w, y); ctx.stroke();
  ctx.strokeStyle = p.accent;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(a, y); ctx.stroke();
  if (b > a) {
    ctx.setLineDash([s * 0.3, s * 0.45]); ctx.lineWidth = s * 0.16;
    ctx.beginPath(); ctx.moveTo(a, y); ctx.lineTo(b, y); ctx.stroke();
    ctx.setLineDash([]);
  }
  LEVELS.forEach((l, i) => {
    const cx = x + i * step, idx = LEVELS.indexOf(lv.a);
    ctx.beginPath();
    if (l === lv.b) { ctx.fillStyle = p.bg; ctx.strokeStyle = p.accent; ctx.lineWidth = s * 0.16; ctx.arc(cx, y, s * 0.46, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    else if (i <= idx) { ctx.fillStyle = p.accent; ctx.arc(cx, y, l === lv.a ? s * 0.5 : s * 0.3, 0, Math.PI * 2); ctx.fill(); }
    else { ctx.fillStyle = p.track; ctx.arc(cx, y, s * 0.26, 0, Math.PI * 2); ctx.fill(); }
    ctx.font = `600 ${s}px ${SERIF}`; ctx.fillStyle = i <= idx || l === lv.b ? p.ink : p.ink2;
    ctx.textAlign = i === 0 ? "left" : i === LEVELS.length - 1 ? "right" : "center";
    const tx = i === 0 ? cx - s * 0.5 : i === LEVELS.length - 1 ? cx + s * 0.5 : cx;
    ctx.fillText(l, tx, y + s * 1.85);
    if (l === lv.b) { ctx.font = `500 ${s * 0.62}px ${UI}`; ctx.fillStyle = p.accent; ctx.fillText(goal, tx, y - s * 0.95); }
  });
  ctx.textAlign = "left";
  return s * 2.2;
}

interface Text { title: string; date: string; hero: { n: string; cap: string } | null; stats: [string, string][]; host: string; goal: string; month(m: number): string }

function texts(s: Snapshot, t: T, host: string): Text {
  const title = s.n ? t.t("pp.title", { name: s.n }) : t.t("pp.titleAnon");
  const stats: [string, string][] = [];
  let hero: Text["hero"] = null;
  if (s.s) hero = { n: String(s.s.c), cap: t.t("pp.inRow", { days: t.days(s.s.c) }) };
  if (s.h) {
    const h: [string, string] = [t.hours(s.h.m), t.t("st.hours")];
    if (hero) stats.push(h); else hero = { n: h[0], cap: h[1] };
    stats.push([String(s.h.a), t.t("st.days")]);
  }
  if (s.s && s.s.b > s.s.c) stats.push([String(s.s.b), t.t("st.best")]);
  if (!s.h && s.map) stats.push([String(mapActive(s.map.s)), t.t("st.days")]);
  return { title, date: t.dayMonth(s.d), hero, stats: stats.slice(0, 3), host, goal: t.t("pp.goal"), month: (m) => t.monthShort(m).replace(".", "") };
}

function drawStats(ctx: CanvasRenderingContext2D, p: Pal, stats: [string, string][], x: number, y: number, colW: number, n: number, cap: number) {
  stats.forEach(([v, l], i) => {
    ctx.font = `600 ${n}px ${SERIF}`; ctx.fillStyle = p.ink;
    ctx.fillText(v, x + i * colW, y + n * 0.8);
    ctx.font = `400 ${cap}px ${UI}`; ctx.fillStyle = p.ink2;
    ctx.fillText(l, x + i * colW, y + n * 0.8 + cap * 1.5);
  });
  return stats.length ? n * 0.8 + cap * 1.5 : 0;
}

function quote(ctx: CanvasRenderingContext2D, p: Pal, phrase: string, x: number, y: number, w: number, size: number, lines: number) {
  ctx.font = `400 ${size}px ${SERIF}`; ctx.fillStyle = p.ink;
  const ls = wrap(ctx, `“${phrase}”`, w, lines);
  ls.forEach((l, i) => ctx.fillText(l, x, y + size + i * size * 1.3));
  return size * 0.3 + ls.length * size * 1.3;
}

function story(ctx: CanvasRenderingContext2D, p: Pal, s: Snapshot, tx: Text) {
  const W = 1080, H = 1350, X = 84, IW = W - X * 2;
  logo(ctx, p, X, 104, 34);
  let y = 196;
  ctx.font = `500 30px ${UI}`; ctx.fillStyle = p.ink2; ctx.fillText(tx.date, X, y);
  y += 28;
  ctx.font = `600 74px ${SERIF}`; ctx.fillStyle = p.ink;
  const tl = wrap(ctx, tx.title, IW, 2);
  tl.forEach((l, i) => ctx.fillText(l, X, y + 70 + i * 82));
  y += 70 + (tl.length - 1) * 82 + 40;

  const footer = H - 92;
  // blocks below the hero have fixed heights; the hero number takes what is left
  const crowded = !!(s.map && s.lv && s.ph?.length);
  const mapWeeks = Math.min(crowded ? 30 : 26, s.map ? Math.ceil(s.map.s.length / 7) : 0);
  const mapH = s.map ? (IW / mapWeeks) * 7.9 + 44 : 0;
  const need = (tx.stats.length ? 149 : 0) + mapH + (s.lv ? 156 : 0) + (s.ph?.length ? 96 : 0);
  const heroSize = tx.hero ? Math.max(120, Math.min(320, (footer - 40 - y - need - 122) / 0.78)) : 0;
  if (tx.hero) {
    ctx.font = `600 ${heroSize}px ${SERIF}`; ctx.fillStyle = p.accent;
    ctx.fillText(tx.hero.n, X - heroSize * 0.04, y + heroSize * 0.78);
    ctx.font = `500 42px ${UI}`; ctx.fillStyle = p.ink;
    ctx.fillText(tx.hero.cap, X, y + heroSize * 0.78 + 66);
    y += heroSize * 0.78 + 66 + 56;
  }
  y += drawStats(ctx, p, tx.stats, X, y, IW / 3, 64, 28) + (tx.stats.length ? 56 : 0);
  if (s.map) y += drawMap(ctx, p, s.map, X, y, IW, mapWeeks, tx.month) + 44;
  if (s.lv) y += 40 + drawRoute(ctx, p, s.lv, X + 12, y + 40, IW - 24, 32, tx.goal) + 46;
  if (s.ph?.length && footer - y > 80) quote(ctx, p, s.ph[0], X, y, IW, 44, Math.max(1, Math.min(3, Math.floor((footer - y - 50) / 58))));

  ctx.strokeStyle = p.line; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(X, footer - 44); ctx.lineTo(W - X, footer - 44); ctx.stroke();
  ctx.font = `500 28px ${UI}`; ctx.fillStyle = p.ink2; ctx.fillText(tx.host, X, footer + 4);
}

function post(ctx: CanvasRenderingContext2D, p: Pal, s: Snapshot, tx: Text) {
  const W = 1200, H = 630, X = 64;
  const right = !!(s.map || s.lv || s.ph?.length);
  const LW = right ? 500 : W - X * 2;
  logo(ctx, p, X, 78, 26);
  ctx.font = `500 24px ${UI}`; ctx.fillStyle = p.ink2; ctx.fillText(tx.date, X, 140);
  ctx.font = `600 50px ${SERIF}`; ctx.fillStyle = p.ink;
  const tl = wrap(ctx, tx.title, LW, 2);
  tl.forEach((l, i) => ctx.fillText(l, X, 196 + i * 58));
  let y = 196 + (tl.length - 1) * 58 + 26;
  if (tx.hero) {
    const hs = tl.length > 1 ? 150 : 190;
    ctx.font = `600 ${hs}px ${SERIF}`; ctx.fillStyle = p.accent; ctx.fillText(tx.hero.n, X - 6, y + hs * 0.78);
    const nw = ctx.measureText(tx.hero.n).width;
    ctx.font = `500 30px ${UI}`; ctx.fillStyle = p.ink;
    const cap = wrap(ctx, tx.hero.cap, Math.max(140, LW - nw - 30), 2);
    cap.forEach((l, i) => ctx.fillText(l, X + nw + 18, y + hs * 0.78 - (cap.length - 1 - i) * 36));
    y += hs * 0.78 + 40;
  }
  drawStats(ctx, p, tx.stats, X, Math.max(y, H - 190), LW / 3, 46, 21);
  if (right) {
    const RX = 640, RW = W - RX - X;
    ctx.fillStyle = p.surface;
    ctx.beginPath(); ctx.roundRect(RX - 28, 44, RW + 56, H - 88, 28); ctx.fill();
    let ry = 74;
    if (s.map) ry += drawMap(ctx, p, s.map, RX, ry, RW, s.lv || s.ph?.length ? 20 : 17, tx.month) + 36;
    if (s.lv && H - 60 - ry > 80) ry += drawRoute(ctx, p, s.lv, RX + 10, ry + 40, RW - 20, 24, tx.goal) + 52;
    if (s.ph?.length && H - 60 - ry > 60) quote(ctx, p, s.ph[0], RX, ry + 10, RW, 30, Math.max(1, Math.min(4, Math.floor((H - 70 - ry) / 39))));
  }
  ctx.font = `500 21px ${UI}`; ctx.fillStyle = p.ink2; ctx.fillText(tx.host, X, H - 50);
}

export async function drawCard(s: Snapshot, format: CardFormat, t: T, host: string): Promise<HTMLCanvasElement> {
  await fontsReady();
  const [w, h] = CARD_SIZE[format];
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  const p = palette();
  ctx.fillStyle = p.bg; ctx.fillRect(0, 0, w, h);
  const tx = texts(s, t, host);
  (format === "story" ? story : post)(ctx, p, s, tx);
  return c;
}

export function canvasBlob(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error("toBlob"))), "image/png"));
}

export const cardFileName = (s: Snapshot, f: CardFormat) => `english-daily-${s.d}-${f}.png`;
