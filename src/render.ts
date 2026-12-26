// Tuvale çizim. Yol üretimi (shapeOps) PDF ile ortaktır.
import type { Doc, Item, Page } from './types';
import { colBoxes, type Seg } from './compose';
import { isImg, isText, layout, spreadAt } from './doc';
import { itemMat, parentPage } from './geom';
import { css } from './colour';
import { effSize } from './compose';
import { isTable, live, parts } from './table';

export type Op = ['M' | 'L', number, number] | ['C', number, number, number, number, number, number] | ['Z'];
const K = 0.5522847498;
export function shapeOps(i: Item, ins = 0): Op[] {
  const x = ins, y = ins, w = i.w - 2 * ins, h = i.h - 2 * ins;
  if (i.shape === 'line') return [['M', 0, 0], ['L', i.w, i.h]];
  if (i.shape === 'path' && i.subs) return i.subs.flatMap(s => { const p = s.p, n = p.length / 6, o: Op[] = [['M', p[0] * i.w, p[1] * i.h]]; for (let k = 0; k < (s.closed ? n : n - 1); k++) { const a = k * 6, b = ((k + 1) % n) * 6; if (p[a] === p[a + 4] && p[a + 1] === p[a + 5] && p[b] === p[b + 2] && p[b + 1] === p[b + 3]) o.push(['L', p[b] * i.w, p[b + 1] * i.h]); else o.push(['C', p[a + 4] * i.w, p[a + 5] * i.h, p[b + 2] * i.w, p[b + 3] * i.h, p[b] * i.w, p[b + 1] * i.h]); } if (s.closed) o.push(['Z']); return o; });
  if (i.shape === 'ellipse') return rounded(x, y, w, h, w / 2, h / 2);
  const r = Math.max(0, Math.min(i.r - ins, w / 2, h / 2)); return r > 0 ? rounded(x, y, w, h, r, r) : [['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']];
}
const rounded = (x: number, y: number, w: number, h: number, a: number, b: number): Op[] => { const p = a * (1 - K), q = b * (1 - K), X = x + w, Y = y + h; return [['M', x + a, y], ['L', X - a, y], ['C', X - p, y, X, y + q, X, y + b], ['L', X, Y - b], ['C', X, Y - q, X - p, Y, X - a, Y], ['L', x + a, Y], ['C', x + p, Y, x, Y - q, x, Y - b], ['L', x, y + b], ['C', x, y + q, x + p, y, x + a, y], ['Z']]; };
export const toPath = (o: Op[]) => { const p = new Path2D(); for (const s of o) s[0] === 'M' ? p.moveTo(s[1], s[2]) : s[0] === 'L' ? p.lineTo(s[1], s[2]) : s[0] === 'C' ? p.bezierCurveTo(s[1], s[2], s[3], s[4], s[5], s[6]) : p.closePath(); return p; };
export const dashOf = (i: Pick<Item, 'dash' | 'sw'>): number[] => i.dash === 'dash' ? [i.sw * 4, i.sw * 2.5] : i.dash === 'dot' ? [0, i.sw * 2.2] : [];
/** Çizginin çerçeve içine kayması. Yollarda yalnız orta hizalama var. */
export const strokeIns = (i: Item) => i.shape === 'line' || i.shape === 'path' || i.al === 'c' ? 0 : i.al === 'i' ? i.sw / 2 : -i.sw / 2;
export function arrows(i: Item): Op[][] { if (i.shape !== 'line') return []; const L = Math.hypot(i.w, i.h) || 1, ux = i.w / L, uy = i.h / L, s = Math.max(4, i.sw * 4.5), t = (x: number, y: number, d: number): Op[] => [['M', x, y], ['L', x - d * ux * s - uy * s * 0.4, y - d * uy * s + ux * s * 0.4], ['L', x - d * ux * s + uy * s * 0.4, y - d * uy * s - ux * s * 0.4], ['Z']]; return [...(i.arrow[0] ? [t(0, 0, -1)] : []), ...(i.arrow[1] ? [t(i.w, i.h, 1)] : [])]; }
/** Ok ucunun altında çizgi görünmesin diye kısaltılmış çizgi. */
export function lineOps(i: Item): Op[] { const L = Math.hypot(i.w, i.h) || 1, s = Math.max(4, i.sw * 4.5) * 0.9 / L, a = i.arrow[0] ? s : 0, b = i.arrow[1] ? s : 0; return a + b < 1 ? [['M', i.w * a, i.h * a], ['L', i.w * (1 - b), i.h * (1 - b)]] : []; }

export interface Env {
  image(asset: string, pg: number, pxPerPt: number): { src: CanvasImageSource; w: number; h: number } | null;
  frames: boolean; // boş çerçeve işaretleri görünsün mü
  low?: boolean; // küçük resim: metin çizgi olarak
}
export function segPath(s: Seg): Path2D { if (s.path) return s.path; const p = new Path2D(), k = s.k, sx = k * s.a.sx / 100; for (let i = 0; i < s.gl.length; i += 3) p.addPath(s.f.path(s.gl[i]), { a: sx, b: 0, c: 0, d: -k, e: s.gl[i + 1], f: -s.gl[i + 2] - s.dy }); return s.path = p; }
/** Satırın süsleri: [x0, x1, y, kalınlık]. */
export const decor = (s: Seg): [number, number, number, number][] => { const z = effSize(s.a) / s.f.upem, o: [number, number, number, number][] = []; if (s.a.under) o.push([s.x0, s.x1, -s.f.ul[0] * z - s.dy, Math.max(0.3, s.f.ul[1] * z)]); if (s.a.strike) o.push([s.x0, s.x1, -s.f.so[0] * z - s.dy, Math.max(0.3, s.f.so[1] * z)]); return o; };
export function drawText(c: CanvasRenderingContext2D, d: Doc, i: Item, via: number | null, low = false) {
  if (!isText(i)) return; const L = layout(d, i.c.story, via), sc = c.getTransform(), px = Math.hypot(sc.a, sc.b);
  for (const l of L.lines) { if (l.it !== i.id) continue; if (low || (l.bot - l.top) * px < 3.2) { c.globalAlpha *= 0.5; for (const s of l.segs) { c.fillStyle = css(d, s.a.ink); c.fillRect(l.x + s.x0, l.y - s.a.size * 0.45, s.x1 - s.x0, s.a.size * 0.4); } c.globalAlpha /= 0.5; continue; }
    c.save(); c.translate(l.x, l.y); for (const s of l.segs) { c.fillStyle = css(d, s.a.ink); c.fill(segPath(s)); for (const [a, b, y, w] of decor(s)) c.fillRect(a, y - w / 2, b - a, w); } c.restore(); if (l.rule) { c.fillStyle = css(d, l.segs[0]?.a.ink ?? { s: 'black', t: 100 }); c.fillRect(l.rule.x0, l.rule.y - l.rule.w / 2, l.rule.x1 - l.rule.x0, l.rule.w); } }
}
export function drawItem(c: CanvasRenderingContext2D, d: Doc, i: Item, via: number | null, env: Env) {
  if (i.hide) return; c.save(); c.transform(...itemMat(i)); c.globalAlpha *= i.o; if (i.mul) c.globalCompositeOperation = 'multiply';
  const p = toPath(shapeOps(i)); if (i.fill && i.shape !== 'line') { c.fillStyle = css(d, i.fill); c.fill(p, 'evenodd'); }
  if (isTable(i)) { const T = parts(d, i); for (const f of T.fills) { c.fillStyle = css(d, f.ink); c.fillRect(f.x, f.y, f.w, f.h); } for (const r of T.rules) { c.strokeStyle = css(d, r.e.ink); c.lineWidth = r.e.w; c.setLineDash(dashOf({ dash: r.e.dash, sw: r.e.w })); c.lineCap = r.e.dash === 'dot' ? 'round' : 'butt'; c.beginPath(); c.moveTo(r.x0, r.y0); c.lineTo(r.x1, r.y1); c.stroke(); } c.setLineDash([]); }
  else if (isImg(i)) { const a = d.assets[i.c.asset], C = i.c; c.save(); c.clip(p, 'evenodd'); if (a) { const w = a.w * C.sx, h = a.h * C.sy; c.translate(C.x + w / 2, C.y + h / 2); if (C.rot) c.rotate(C.rot * Math.PI / 180); const t = c.getTransform(), im = env.image(C.asset, C.pg, Math.hypot(t.a, t.b) * Math.abs(C.sx)); if (im) { c.imageSmoothingQuality = 'high'; c.scale(Math.sign(w) || 1, Math.sign(h) || 1); c.drawImage(im.src, -Math.abs(w) / 2, -Math.abs(h) / 2, Math.abs(w), Math.abs(h)); } else { c.fillStyle = '#9995'; c.fillRect(-w / 2, -h / 2, w, h); } } c.restore(); }
  else if (isText(i)) drawText(c, d, i, via, env.low);
  if (i.stroke && i.sw > 0) { c.strokeStyle = c.fillStyle = css(d, i.stroke); c.lineWidth = i.sw; c.setLineDash(dashOf(i)); c.lineCap = i.dash === 'dot' ? 'round' : 'butt'; c.lineJoin = 'miter'; c.miterLimit = 4; const q = strokeIns(i); c.stroke(i.shape === 'line' ? toPath(lineOps(i)) : q ? toPath(shapeOps(i, q)) : p); for (const a of arrows(i)) c.fill(toPath(a)); }
  c.restore();
}
/** Tablo ölçülmüş haliyle, ardından hücreleri gelir. */
const open = (d: Doc, it: Item): Item[] => { if (!isTable(it)) return [it]; const L = live(d, it); return [L.it, ...L.cells.values()]; };
/** Yayılımın nesneleri çizim sırasıyla: katman → ana sayfa nesneleri → sayfa nesneleri. */
export function order(d: Doc, pages: number[], xs: number[]): { it: Item; dx: number; via: number | null; pi: number }[] {
  const out: { it: Item; dx: number; via: number | null; pi: number }[] = [];
  for (const L of d.layers) { if (!L.on) continue; pages.forEach((pi, j) => { const P = d.pages[pi], M = parentPage(d, pi); if (M) for (const it of M.items) if (it.layer === L.id && !P.hidden.includes(it.id)) for (const q of open(d, it)) out.push({ it: q, dx: xs[j], via: pi, pi }); }); pages.forEach((pi, j) => { for (const it of d.pages[pi].items) if (it.layer === L.id) for (const q of open(d, it)) out.push({ it: q, dx: xs[j], via: null, pi }); }); }
  return out;
}
export const orderParent = (d: Doc, P: Page[]): { it: Item; dx: number; via: null; pi: number }[] => d.layers.filter(l => l.on).flatMap(L => P.flatMap((p, j) => p.items.filter(i => i.layer === L.id).flatMap(i => open(d, i)).map(it => ({ it, dx: (P.length > 1 ? j - 1 : 0) * d.w, via: null, pi: j }))));
export function drawPage(c: CanvasRenderingContext2D, d: Doc, pi: number, env: Env) { const s = spreadAt(d, pi), k = s.pages.indexOf(pi); c.save(); c.translate(-s.x[k], 0); for (const o of order(d, s.pages, s.x)) { c.save(); c.translate(o.dx, 0); drawItem(c, d, o.it, o.via, env); c.restore(); } c.restore(); }
export { colBoxes };
