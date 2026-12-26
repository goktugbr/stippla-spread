// Dönüşüm ve şekil geometrisi.
import type { Box, Doc, Item, Mat, Page } from './types';
export const I: Mat = [1, 0, 0, 1, 0, 0];
/** Önce b, sonra a uygulanır. */
export const mul = (a: Mat, b: Mat): Mat => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
export const inv = (m: Mat): Mat => { const d = m[0] * m[3] - m[1] * m[2] || 1e-12; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
export const at = (m: Mat, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
export const rotAt = (deg: number, cx: number, cy: number): Mat => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy]; };
/** Nesnenin kutu koordinatından (sol üst 0,0) sayfa koordinatına. */
export function itemMat(i: Item): Mat {
  let m: Mat = [1, 0, 0, 1, i.x, i.y]; if (i.rot) m = mul(rotAt(i.rot, i.x + i.w / 2, i.y + i.h / 2), m);
  if (i.fx || i.fy) m = mul(m, [i.fx ? -1 : 1, 0, 0, i.fy ? -1 : 1, i.fx ? i.w : 0, i.fy ? i.h : 0]); return m;
}
export const corners = (i: Item): [number, number][] => { const m = itemMat(i); return [at(m, 0, 0), at(m, i.w, 0), at(m, i.w, i.h), at(m, 0, i.h)]; };
export const boxOf = (p: [number, number][]): Box => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const [x, y] of p) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return { x: a, y: b, w: c - a, h: d - b }; };
export const bounds = (i: Item): Box => i.rot ? boxOf(corners(i)) : { x: i.x, y: i.y, w: i.w, h: i.h };
export const union = (l: Box[]): Box => boxOf(l.flatMap(b => [[b.x, b.y], [b.x + b.w, b.y + b.h]] as [number, number][]));
export const hits = (a: Box, b: Box) => a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;
/** Şeklin dış çizgisi, kutu koordinatında çokgen olarak. */
export function outline(i: Item): [number, number][] {
  if (i.shape === 'ellipse') return Array.from({ length: 48 }, (_, k) => { const a = k / 24 * Math.PI; return [i.w / 2 * (1 + Math.cos(a)), i.h / 2 * (1 + Math.sin(a))]; });
  if (i.shape === 'path' && i.subs) return i.subs.flatMap(s => flat(s.p, s.closed).map(([x, y]) => [x * i.w, y * i.h] as [number, number]));
  return [[0, 0], [i.w, 0], [i.w, i.h], [0, i.h]];
}
export function flat(p: number[], closed: boolean): [number, number][] {
  const n = p.length / 6, out: [number, number][] = []; if (!n) return out; out.push([p[0], p[1]]);
  for (let k = 0; k < (closed ? n : n - 1); k++) { const a = k * 6, b = ((k + 1) % n) * 6; const X = [p[a], p[a + 4], p[b + 2], p[b]], Y = [p[a + 1], p[a + 5], p[b + 3], p[b + 1]]; const st = X[0] === X[1] && Y[0] === Y[1] && X[2] === X[3] && Y[2] === Y[3] ? 1 : 12; for (let j = 1; j <= st; j++) { const t = j / st, u = 1 - t; const f = (v: number[]) => u * u * u * v[0] + 3 * u * u * t * v[1] + 3 * u * t * t * v[2] + t * t * t * v[3]; out.push([f(X), f(Y)]); } }
  return out;
}
/** y bandında çokgenin kapladığı x aralığı; dokunmuyorsa null. */
export function band(poly: [number, number][], y0: number, y1: number): [number, number] | null {
  let a = 1e9, b = -1e9; const n = poly.length;
  for (let k = 0; k < n; k++) { let [x1, Y1] = poly[k], [x2, Y2] = poly[(k + 1) % n]; if (Y1 > Y2) { [x1, x2] = [x2, x1]; [Y1, Y2] = [Y2, Y1]; } if (Y2 < y0 || Y1 > y1) continue; const f = (y: number) => Y2 === Y1 ? x1 : x1 + (x2 - x1) * (y - Y1) / (Y2 - Y1); const p = [Y1 >= y0 ? x1 : f(y0), Y2 <= y1 ? x2 : f(y1)]; a = Math.min(a, ...p); b = Math.max(b, ...p); }
  return b < a ? null : [a, b];
}
// ---------- sayfa düzeni ----------
export interface Spread { pages: number[]; y: number; x: number[] }
export const GAP = 60;
/** Karşılıklı düzende ilk sayfa sağda tek başına, sonrakiler ikişer. Sırt x = 0'dadır. */
export function spreads(d: Doc): Spread[] {
  const out: Spread[] = [], n = d.pages.length, row = (pages: number[], x: number[]) => out.push({ pages, x, y: out.length * (d.h + GAP + 2 * d.bleed) });
  if (!d.facing) { for (let i = 0; i < n; i++) row([i], [0]); return out; }
  row([0], [0]); for (let i = 1; i < n; i += 2) i + 1 < n ? row([i, i + 1], [-d.w, 0]) : row([i], [-d.w]); return out;
}
export const isLeft = (d: Doc, i: number) => d.facing && i % 2 === 1;
export const margins = (d: Doc, left: boolean): Box => { const l = d.facing && left ? d.m.o : d.m.i, r = d.facing && left ? d.m.i : d.m.o; return { x: l, y: d.m.t, w: d.w - l - r, h: d.h - d.m.t - d.m.b }; };
export const columns = (d: Doc, left: boolean): Box[] => { const m = margins(d, left), n = Math.max(1, d.cols), w = (m.w - d.gut * (n - 1)) / n; return Array.from({ length: n }, (_, k) => ({ x: m.x + k * (w + d.gut), y: m.y, w, h: m.h })); };
/** Sayfanın ana sayfasından gelen nesneler. */
export function parentPage(d: Doc, i: number): Page | null { const p = d.pages[i], m = p.parent && d.parents.find(x => x.id === p.parent); return m ? m.pages[m.pages.length > 1 && !isLeft(d, i) ? 1 : 0] : null; }
