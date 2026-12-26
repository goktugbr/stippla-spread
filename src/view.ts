// Görünüm: yakınlaştırma, kaydırma, cetveller, seçim çizimi ve isabet sınaması.
import type { Box, Doc, Item, Mat } from './types';
import { at, band, bounds, columns, corners, GAP, inv, itemMat, margins, mul, outline, parentPage, spreads } from './geom';
import { drawItem, order, orderParent, shapeOps, toPath, type Env } from './render';
import { colBoxes, type Layout, type Line } from './compose';
import { isImg, isText, layout, where, pageLabel } from './doc';
import { tableOf } from './table';
import type { Store } from './store';
import { PER } from './units';
import { flat } from './geom';

export interface Row { pages: number[]; x: number[]; y: number }
export interface Prefs { theme: '' | 'system' | 'light' | 'dark'; lang: '' | 'en' | 'tr' | 'de'; guides: boolean; grid: boolean; rulers: boolean; frames: boolean; snap: boolean; hidden: boolean; pages: boolean; side: boolean; tools: string[]; tab: string; recentFonts: string[] }
export interface Hit { it: Item; pi: number; dx: number; row: Row; via: number | null }
export const RUL = 20;
export const HANDLES: [number, number][] = [[0, 0], [0.5, 0], [1, 0], [1, 0.5], [1, 1], [0.5, 1], [0, 1], [0, 0.5]];
/** Görselin çerçeve içindeki dönüşümü: doğal kutu (0..w, 0..h pt) → çerçeve. */
export function contentMat(d: Doc, i: Item): { m: Mat; w: number; h: number } | null { if (!isImg(i)) return null; const a = d.assets[i.c.asset]; if (!a) return null; const C = i.c, w = a.w * Math.abs(C.sx), h = a.h * Math.abs(C.sy), r = C.rot * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), cx = C.x + a.w * C.sx / 2, cy = C.y + a.h * C.sy / 2; return { m: mul([c, s, -s, c, cx, cy], [1, 0, 0, 1, -w / 2, -h / 2]), w, h }; }
export class View {
  el = document.createElement('div'); base = document.createElement('canvas'); over = document.createElement('canvas'); x = 0; y = 0; z = 1; w = 100; h = 100; dpr = 1; private dirty = 0; private raf = 0;
  snapLines: { v: boolean; p: number; row: Row }[] = []; rubber: Box | null = null; rubberRow: Row | null = null; inner: string | null = null; caretOn = true; dropAt: Hit | null = null; rubberLine: [number, number, number, number] | null = null; onmove: () => void = () => { }; crop = false;
  constructor(private s: Store, private p: Prefs, private env: Env) { this.el.className = 'stage'; this.el.append(this.base, this.over); }
  resize() { const r = this.el.getBoundingClientRect(); if (!r.width) return; const d = devicePixelRatio || 1; if (r.width === this.w && r.height === this.h && d === this.dpr) return; this.w = r.width; this.h = r.height; this.dpr = d; for (const c of [this.base, this.over]) { c.width = Math.round(r.width * d); c.height = Math.round(r.height * d); c.style.width = r.width + 'px'; c.style.height = r.height + 'px'; } this.draw(); }
  /** 1: hepsi, 2: yalnız üst katman. */
  draw(what: 1 | 2 = 1) { this.dirty |= what === 1 ? 3 : 2; if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; if (!this.s.doc) return; const k = this.dirty; this.dirty = 0; if (k & 1) this.paint(); this.paintOver(); }); }
  get rows(): Row[] { const d = this.s.doc, P = this.s.P; if (P) return [{ pages: P.pages.map((_, i) => i), x: P.pages.length > 1 ? [-d.w, 0] : [0], y: 0 }]; return spreads(d); }
  rowOf(pi: number) { return this.rows.find(r => r.pages.includes(pi)) ?? this.rows[0]; }
  get preview() { return this.p.hidden; }
  // ---------- koordinatlar: ekran px ↔ yayılım pt ----------
  toWorld(px: number, py: number): [number, number] { return [px / this.z + this.x, py / this.z + this.y]; }
  toScreen(x: number, y: number): [number, number] { return [(x - this.x) * this.z, (y - this.y) * this.z]; }
  rowAt(wy: number): Row { const H = this.s.doc.h; let best = this.rows[0], bd = 1e12; for (const r of this.rows) { const d = wy < r.y ? r.y - wy : wy > r.y + H ? wy - r.y - H : 0; if (d < bd) { bd = d; best = r; } } return best; }
  pageAt(row: Row, x: number): number { const d = this.s.doc; let best = 0, bd = 1e12; row.x.forEach((q, i) => { const k = x < q ? q - x : x > q + d.w ? x - q - d.w : 0; if (k < bd) { bd = k; best = i; } }); return best; }
  zoomAt(z: number, px = this.w / 2, py = this.h / 2) { z = Math.max(0.02, Math.min(64, z)); const [a, b] = this.toWorld(px, py); this.z = z; this.x = a - px / z; this.y = b - py / z; this.moved(); }
  pan(dx: number, dy: number) { this.x -= dx / this.z; this.y -= dy / this.z; this.moved(); }
  private moved() { const d = this.s.doc, R = this.rows, H = R.at(-1)!.y + d.h, m = 60 / this.z, vw = this.w / this.z, vh = this.h / this.z, W = d.w; this.y = Math.max(-vh + m, Math.min(H - m, this.y)); this.x = Math.max(-vw - W + m, Math.min(W * 2 - m, this.x)); if (!this.s.P) { const i = this.current(); if (i !== this.s.page) { this.s.page = i; this.onmove(); } } this.onmove(); this.draw(); }
  current(): number { const [cx, cy] = this.toWorld(this.w / 2, this.h / 2), r = this.rowAt(cy); if (r.pages.includes(this.s.page) && this.visible(r)) return this.s.page; return r.pages[this.pageAt(r, cx)]; }
  private visible(r: Row) { const c = this.toWorld(0, this.h / 2)[1]; return c >= r.y - GAP && c <= r.y + this.s.doc.h + GAP; }
  fitBox(b: Box, pad = 36) { const r = this.p.rulers && !this.preview ? RUL : 0, z = Math.max(0.02, Math.min(64, Math.min((this.w - 2 * pad - r) / b.w, (this.h - 2 * pad - r) / b.h))); this.z = z; this.x = b.x + b.w / 2 - (this.w + r) / 2 / z; this.y = b.y + b.h / 2 - (this.h + r) / 2 / z; this.moved(); }
  fitPage(pi = this.s.page) { const d = this.s.doc, r = this.rowOf(pi); this.fitBox({ x: r.x[r.pages.indexOf(pi)] ?? 0, y: r.y, w: d.w, h: d.h }); }
  fitSpread(pi = this.s.page) { const d = this.s.doc, r = this.rowOf(pi); this.fitBox({ x: Math.min(...r.x), y: r.y, w: d.w * r.x.length, h: d.h }); }
  /** Sayfa görünmüyorsa oraya kaydırır. */
  reveal(pi: number) { const d = this.s.doc, r = this.rowOf(pi), y0 = (r.y - this.y) * this.z, y1 = (r.y + d.h - this.y) * this.z; if (y0 > this.h * 0.7 || y1 < this.h * 0.3) { this.y = r.y - Math.max(RUL + 16, (this.h - d.h * this.z) / 2) / this.z; } const i = r.pages.indexOf(pi), x0 = (r.x[i] - this.x) * this.z, x1 = x0 + d.w * this.z; if (x0 > this.w * 0.8 || x1 < this.w * 0.2) this.x = r.x[i] + d.w / 2 - this.w / 2 / this.z; this.moved(); }
  // ---------- nesneler ----------
  list(row: Row): Hit[] { const d = this.s.doc, P = this.s.P; return (P ? orderParent(d, P.pages) : order(d, row.pages, row.x)).map(o => ({ ...o, row })); }
  hitOf(id: string): Hit | null { const w = where(this.s.doc, id); if (!w) return null; if (w.par ? w.par.id !== this.s.parent : !!this.s.parent) return null; const row = this.rowOf(w.pi); return { it: w.it, pi: w.pi, dx: row.x[row.pages.indexOf(w.pi)], row, via: null }; }
  /** Nesnenin kutu koordinatından ekrana. */
  mat(h: Hit): Mat { return mul([this.z, 0, 0, this.z, (h.dx - this.x) * this.z, (h.row.y - this.y) * this.z], itemMat(h.it)); }
  inside(h: Hit, wx: number, wy: number, tol = 3): boolean {
    const i = h.it, [x, y] = at(inv(itemMat(i)), wx - h.dx, wy - h.row.y), t = tol / this.z; if (i.shape === 'line') { const L = i.w * i.w + i.h * i.h || 1, k = Math.max(0, Math.min(1, (x * i.w + y * i.h) / L)); return Math.hypot(x - k * i.w, y - k * i.h) <= t + i.sw / 2; }
    if (x < -t || y < -t || x > i.w + t || y > i.h + t) return false; if (i.shape === 'rect') { return !!(i.fill || i.c) || x < t + i.sw || y < t + i.sw || x > i.w - t - i.sw || y > i.h - t - i.sw; }
    const poly = outline(i); let near = false, odd = false; const subs = i.shape === 'path' && i.subs ? i.subs.map(s => flat(s.p, s.closed).map(([a, b]) => [a * i.w, b * i.h] as [number, number])) : [poly]; for (const q of subs) for (let k = 0, j = q.length - 1; k < q.length; j = k++) { const [a, b] = q[k], [c, e] = q[j], L = (c - a) ** 2 + (e - b) ** 2 || 1, u = Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (e - b)) / L)); if (Math.hypot(x - a - u * (c - a), y - b - u * (e - b)) < t + i.sw / 2) near = true; if ((b > y) !== (e > y) && x < (c - a) * (y - b) / (e - b) + a) odd = !odd; } return near || (odd && !!(i.fill || i.c));
  }
  /** Noktadaki metin çerçevesi ya da tablo hücresi. */
  textAt(px: number, py: number): Hit | undefined { return this.hits(px, py, false, true).find(h => isText(h.it)); }
  hits(px: number, py: number, locked = false, cells = false): Hit[] { const [x, y] = this.toWorld(px, py), out: Hit[] = []; for (const r of this.rows) { if (y < r.y - GAP * 2 - this.s.doc.h || y > r.y + this.s.doc.h * 2) continue; for (const h of this.list(r).reverse()) { if (h.via !== null || h.it.hide || (!cells && tableOf(h.it.id)) || (!locked && (h.it.lock || this.s.doc.layers.find(l => l.id === h.it.layer)?.lock))) continue; if (this.inside(h, x, y)) out.push(h); } } return out; }
  /** Ekrandaki noktanın metindeki yeri. */
  textPos(h: Hit, px: number, py: number): number { if (!isText(h.it)) return 0; const [x, y] = at(inv(this.mat(h)), px, py), L = layout(this.s.doc, h.it.c.story).lines.filter(l => l.it === h.it.id); if (!L.length) { const st = this.s.doc.stories[h.it.c.story], all = layout(this.s.doc, h.it.c.story).lines, k = st.frames.indexOf(h.it.id); const prev = all.filter(l => st.frames.indexOf(l.it) < k).at(-1); return prev ? prev.e : 0; }
    const cols = colBoxes(h.it), ci = cols.reduce((b, c, i) => Math.abs(x - c.x - c.w / 2) < Math.abs(x - cols[b].x - cols[b].w / 2) ? i : b, 0), C = cols[ci], inC = L.filter(l => l.x >= C.x - 1 && l.x <= C.x + C.w + 1), S = inC.length ? inC : L; const dy = (l: Line) => y < l.top ? l.top - y : y > l.bot ? y - l.bot : 0, dx = (l: Line) => { const e = l.x + (l.cx.at(-1) ?? 0); return x < l.x ? l.x - x : x > e ? x - e : 0; }; const l = S.reduce((b, q) => { const a = dy(q) - dy(b); return a < -0.01 || (Math.abs(a) <= 0.01 && dx(q) < dx(b)) ? q : b; }); return this.posIn(l, x - l.x); }
  posIn(l: Line, x: number): number { let b = 0; for (let i = 0; i < l.cx.length; i++) if (Math.abs(l.cx[i] - x) <= Math.abs(l.cx[b] - x) && !(i === l.cx.length - 1 && i > 0 && this.softEnd(l))) b = i; return l.s + b; }
  /** Satır, paragraf ortasında bölündüyse sonu bir sonraki satırın başıdır. */
  private softEnd(l: Line) { const L = this.lay; const k = L?.lines.indexOf(l) ?? -1; return k >= 0 && L!.lines[k + 1]?.s === l.e && L!.lines[k + 1].para === l.para; }
  get lay(): Layout | null { return this.s.text ? layout(this.s.doc, this.s.text.story) : null; }
  lineOf(pos: number): Line | null { const L = this.lay?.lines; if (!L) return null; let r: Line | null = null; for (const l of L) if (pos >= l.s && pos <= l.e) r = l; return r; }
  caret(pos: number): { h: Hit; l: Line; x: number } | null { const l = this.lineOf(pos), h = l && this.hitOf(l.it); return l && h ? { h, l, x: l.x + l.cx[pos - l.s] } : null; }
  // ---------- çizim ----------
  private paint() {
    const c = this.base.getContext('2d')!, d = this.s.doc, z = this.z * this.dpr, css = getComputedStyle(this.el), V = (n: string) => css.getPropertyValue(n); c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = V('--canvas'); c.fillRect(0, 0, this.base.width, this.base.height); const P = this.s.P, pv = this.preview;
    for (const r of this.rows) {
      const sy = (r.y - this.y) * this.z; if (sy > this.h + 400 || sy + d.h * this.z < -400) continue; c.setTransform(z, 0, 0, z, -this.x * z, (r.y - this.y) * z);
      c.save(); c.shadowColor = '#0004'; c.shadowBlur = 10 * this.dpr; c.shadowOffsetY = 2 * this.dpr; c.fillStyle = '#fff'; for (const x of r.x) c.fillRect(x, 0, d.w, d.h); c.restore(); c.fillStyle = '#fff'; for (const x of r.x) c.fillRect(x, 0, d.w, d.h);
      c.save(); if (pv) { c.beginPath(); for (const x of r.x) c.rect(x, 0, d.w, d.h); c.clip(); }
      if (!pv && this.p.grid && d.base.step > 0 && d.base.step * this.z > 4) { c.strokeStyle = '#7fb2e8'; c.lineWidth = 0.5 / this.z; c.beginPath(); for (let y = d.base.start; y < d.h; y += d.base.step) for (const x of r.x) { c.moveTo(x, y); c.lineTo(x + d.w, y); } c.stroke(); }
      for (const o of P ? orderParent(d, P.pages) : order(d, r.pages, r.x)) { const b = bounds(o.it), k = (b.y + b.h + r.y - this.y) * this.z, t = (b.y + r.y - this.y) * this.z, l = (b.x + o.dx - this.x) * this.z, q = (b.x + b.w + o.dx - this.x) * this.z, m = 20 + o.it.sw * this.z; if (k < -m || t > this.h + m || q < -m || l > this.w + m) continue; c.save(); c.translate(o.dx, 0); drawItem(c, d, o.it, o.via, this.env); c.restore(); }
      c.restore();
    }
  }
  private paintOver() {
    const c = this.over.getContext('2d')!, d = this.s.doc, D = this.dpr, css = getComputedStyle(this.el), V = (n: string) => css.getPropertyValue(n).trim(); c.setTransform(D, 0, 0, D, 0, 0); c.clearRect(0, 0, this.w, this.h); const P = this.s.P, pv = this.preview, z = this.z, X = (x: number) => Math.round((x - this.x) * z) + 0.5, Y = (r: Row, y: number) => Math.round((y + r.y - this.y) * z) + 0.5; const col = (i: Item) => d.layers.find(l => l.id === i.layer)?.color ?? '#2f78ea';
    c.lineWidth = 1;
    for (const r of this.rows) {
      const sy = (r.y - this.y) * z; if (sy > this.h + 60 || sy + d.h * z < -60) continue;
      if (!pv) {
        r.pages.forEach((pi, j) => { const x = r.x[j], left = P ? P.pages.length > 1 && j === 0 : d.facing && pi % 2 === 1; const box = (b: Box) => c.strokeRect(X(b.x), Y(r, b.y), Math.round(b.w * z), Math.round(b.h * z));
          if (this.p.guides) { c.strokeStyle = '#d6402b99'; if (d.bleed > 0) { const l = j === 0 ? d.bleed : 0, q = j === r.x.length - 1 ? d.bleed : 0; c.beginPath(); c.moveTo(X(x), Y(r, -d.bleed)); if (l) { c.moveTo(X(x - l), Y(r, d.h + d.bleed)); c.lineTo(X(x - l), Y(r, -d.bleed)); } c.lineTo(X(x + d.w + q), Y(r, -d.bleed)); q ? c.lineTo(X(x + d.w + q), Y(r, d.h + d.bleed)) : c.moveTo(X(x + d.w), Y(r, d.h + d.bleed)); c.lineTo(X(x - l), Y(r, d.h + d.bleed)); c.stroke(); }
            c.strokeStyle = '#a055d680'; if (d.cols > 1) for (const b of columns(d, left)) box({ ...b, x: b.x + x }); c.strokeStyle = '#d14fae99'; const m = margins(d, left); box({ ...m, x: m.x + x }); const pg = this.s.pages[pi], mp = P ? null : parentPage(d, pi); c.strokeStyle = '#1fa3b8'; c.beginPath(); for (const g of [...pg.gv, ...mp?.gv ?? []]) { c.moveTo(X(x + g), Y(r, -d.bleed - 8)); c.lineTo(X(x + g), Y(r, d.h + d.bleed + 8)); } for (const g of [...pg.gh, ...mp?.gh ?? []]) { c.moveTo(X(x - (j ? 0 : 8)), Y(r, g)); c.lineTo(X(x + d.w + 8), Y(r, g)); } c.stroke(); } });
        if (this.p.frames) for (const h of this.list(r)) { if (h.it.hide || h.it.shape === 'line' || (h.it.fill && !h.it.c) || (h.it.stroke && !h.it.c)) continue; const m = this.mat(h); this.trace(c, h, m, col(h.it) + (tableOf(h.it.id) ? '30' : '66'), h.via !== null ? [2, 3] : []); if (!h.it.c && h.via === null && !h.it.fill) { c.save(); c.transform(...m); c.beginPath(); c.moveTo(0, 0); c.lineTo(h.it.w, h.it.h); c.moveTo(h.it.w, 0); c.lineTo(0, h.it.h); c.restore(); c.strokeStyle = col(h.it) + '55'; c.stroke(); } }
      }
      if (!P && !pv) { c.fillStyle = V('--muted'); c.font = `11px ${V('--font')}`; c.textAlign = 'center'; c.textBaseline = 'top'; r.pages.forEach((pi, j) => { if (d.w * z > 60) c.fillText(pageLabel(d, pi), (r.x[j] + d.w / 2 - this.x) * z, (r.y + d.h + d.bleed - this.y) * z + 6); }); }
    }
    if (this.dropAt) { this.trace(c, this.dropAt, this.mat(this.dropAt), V('--accent'), [], 3); }
    this.paintText(c, V);
    const sel = [...this.s.sel].map(i => this.hitOf(i)).filter((h): h is Hit => !!h); for (const h of sel) this.trace(c, h, this.mat(h), col(h.it), []);
    if (sel.length && !this.s.text) { if (this.inner && sel.length === 1) this.paintInner(c, sel[0]); else this.paintHandles(c, sel, col(sel[0].it), V); }
    if (this.rubberLine) { const [a, b, e, f] = this.rubberLine; c.strokeStyle = V('--accent'); c.beginPath(); c.moveTo(a, b); c.lineTo(e, f); c.stroke(); }
    if (this.rubber) { const b = this.rubber; c.strokeStyle = V('--accent'); c.fillStyle = V('--accent') + '14'; c.fillRect(b.x, b.y, b.w, b.h); c.strokeRect(b.x + 0.5, b.y + 0.5, b.w, b.h); }
    c.strokeStyle = '#e0409a'; c.beginPath(); for (const g of this.snapLines) { if (g.v) { c.moveTo(X(g.p), Math.max(0, Y(g.row, -40))); c.lineTo(X(g.p), Math.min(this.h, Y(g.row, d.h + 40))); } else { c.moveTo(0, Y(g.row, g.p)); c.lineTo(this.w, Y(g.row, g.p)); } } c.stroke();
    if (this.p.rulers && !pv) this.paintRulers(c, V);
  }
  private trace(c: CanvasRenderingContext2D, h: Hit, m: Mat, color: string, dash: number[], w = 1) { c.save(); c.transform(...m); const p = toPath(h.it.shape === 'ellipse' || h.it.shape === 'line' || h.it.shape === 'path' ? shapeOps(h.it) : [['M', 0, 0], ['L', h.it.w, 0], ['L', h.it.w, h.it.h], ['L', 0, h.it.h], ['Z']]); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); const q = new Path2D(); q.addPath(p, { a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5] }); c.strokeStyle = color; c.lineWidth = w; c.setLineDash(dash); c.stroke(q); c.restore(); }
  /** Seçimin ekrandaki çerçevesi: tek nesnede döndürülmüş kutu, çoklu seçimde düz kutu. */
  frame(sel: Hit[]): [number, number][] { if (sel.length === 1) { const m = this.mat(sel[0]), i = sel[0].it; return [at(m, 0, 0), at(m, i.w, 0), at(m, i.w, i.h), at(m, 0, i.h)]; } const p = sel.flatMap(h => corners(h.it).map(([x, y]) => this.toScreen(x + h.dx, y + h.row.y))), xs = p.map(q => q[0]), ys = p.map(q => q[1]), a = Math.min(...xs), b = Math.min(...ys), e = Math.max(...xs), f = Math.max(...ys); return [[a, b], [e, b], [e, f], [a, f]]; }
  handles(sel: Hit[]): [number, number][] { if (sel.length === 1 && sel[0].it.shape === 'line') { const m = this.mat(sel[0]); return [at(m, 0, 0), at(m, sel[0].it.w, sel[0].it.h)]; } const f = this.frame(sel); return HANDLES.map(([u, v]) => [f[0][0] + (f[1][0] - f[0][0]) * u + (f[3][0] - f[0][0]) * v, f[0][1] + (f[1][1] - f[0][1]) * u + (f[3][1] - f[0][1]) * v]); }
  private paintHandles(c: CanvasRenderingContext2D, sel: Hit[], color: string, V: (n: string) => string) {
    const sq = (x: number, y: number, s = 7) => { c.fillStyle = '#fff'; c.strokeStyle = color; c.lineWidth = 1.2; c.beginPath(); c.rect(x - s / 2, y - s / 2, s, s); c.fill(); c.stroke(); }; if (sel.length > 1) { const f = this.frame(sel); c.strokeStyle = color; c.setLineDash([4, 3]); c.strokeRect(f[0][0], f[0][1], f[1][0] - f[0][0], f[2][1] - f[1][1]); c.setLineDash([]); } if (sel.some(h => h.it.lock)) return; const H = this.handles(sel); H.forEach(([x, y]) => sq(x, y));
    if (sel.length === 1 && isText(sel[0].it)) { const st = this.s.doc.stories[sel[0].it.c.story], k = st.frames.indexOf(sel[0].it.id), over = layout(this.s.doc, st.id).over >= 0 && k === st.frames.length - 1, [a, b] = this.ports(sel[0]); const port = (p: [number, number], full: boolean, bad: boolean) => { c.fillStyle = '#fff'; c.strokeStyle = bad ? '#d6402b' : color; c.lineWidth = 1.3; c.beginPath(); c.rect(p[0] - 5, p[1] - 5, 10, 10); c.fill(); c.stroke(); c.beginPath(); if (bad) { c.moveTo(p[0] - 3, p[1]); c.lineTo(p[0] + 3, p[1]); c.moveTo(p[0], p[1] - 3); c.lineTo(p[0], p[1] + 3); } else if (full) { c.moveTo(p[0] - 2, p[1] - 3); c.lineTo(p[0] + 2, p[1]); c.lineTo(p[0] - 2, p[1] + 3); } c.stroke(); }; port(a, k > 0, false); port(b, k < st.frames.length - 1, over); void V; }
  }
  /** Metin giriş ve çıkış kapıları. */
  ports(h: Hit): [[number, number], [number, number]] { const m = this.mat(h), s = Math.hypot(m[0], m[1]) || 1, y0 = Math.min(18 / s, h.it.h * 0.25), y1 = Math.max(h.it.h - 18 / s, h.it.h * 0.75); return [at(m, 0, y0), at(m, h.it.w, y1)]; }
  innerFrame(h: Hit): [number, number][] | null { const C = contentMat(this.s.doc, h.it); if (!C) return null; const m = mul(this.mat(h), C.m); return HANDLES.map(([u, v]) => at(m, u * C.w, v * C.h)); }
  private paintInner(c: CanvasRenderingContext2D, h: Hit) { const f = this.innerFrame(h); if (!f) return; c.strokeStyle = '#c9772b'; c.lineWidth = 1.2; c.beginPath(); [0, 2, 4, 6].forEach((k, i) => i ? c.lineTo(...f[k]) : c.moveTo(...f[k])); c.closePath(); c.stroke(); [0, 2, 4, 6].forEach(k => { c.fillStyle = '#fff'; c.beginPath(); c.rect(f[k][0] - 3.5, f[k][1] - 3.5, 7, 7); c.fill(); c.stroke(); }); }
  private paintText(c: CanvasRenderingContext2D, V: (n: string) => string) {
    const T = this.s.text, L = this.lay; if (!T || !L) return; const a = Math.min(T.a, T.b), b = Math.max(T.a, T.b), st = this.s.doc.stories[T.story]; for (const f of st.frames) { const h = this.hitOf(f); if (h) this.trace(c, h, this.mat(h), '#2f78ea88', []); }
    c.save(); if (b > a) for (const l of L.lines) { const s = Math.max(a, l.s), e = Math.min(b, l.e); if (s > e || (s === e && !(l.s === l.e && s < b && s >= a) && !(b > l.e && s === l.e && a <= l.e && e === l.e))) continue; const h = this.hitOf(l.it); if (!h) continue; const m = this.mat(h); let x0 = l.x + l.cx[s - l.s], x1 = l.x + l.cx[e - l.s]; if (b > l.e) x1 = Math.max(x1, l.x + (l.cx.at(-1) ?? 0)) + 3; if (x1 <= x0) continue; const p = [at(m, x0, l.top), at(m, x1, l.top), at(m, x1, l.bot), at(m, x0, l.bot)]; c.fillStyle = '#2f78ea55'; c.beginPath(); p.forEach((q, i) => i ? c.lineTo(...q) : c.moveTo(...q)); c.fill(); } c.restore();
    if (a === b && this.caretOn) { const k = this.caret(T.b); if (k) { const m = this.mat(k.h), p = at(m, k.x, k.l.top), q = at(m, k.x, k.l.bot); c.strokeStyle = '#111'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(...p); c.lineTo(...q); c.stroke(); } } void V;
  }
  private paintRulers(c: CanvasRenderingContext2D, V: (n: string) => string) {
    const d = this.s.doc, u = PER[d.unit] * (d.unit === 'mm' ? 10 : 1), lab = d.unit === 'mm' ? 10 : 1, r = this.rowOf(this.s.P ? 0 : this.s.page), k = r.pages.indexOf(this.s.P ? Math.min(this.s.page, r.pages.length - 1) : this.s.page), ox = r.x[Math.max(0, k)], oy = r.y; let st = u; const nice = [1, 2, 5]; let i = 0; while (st * this.z < 46) { st = u * nice[i % 3] * 10 ** Math.floor(i / 3); i++; if (i > 30) break; } const sub = st * this.z > 90 ? 10 : 5;
    c.fillStyle = V('--rail'); c.fillRect(0, 0, this.w, RUL); c.fillRect(0, 0, RUL, this.h); c.strokeStyle = V('--line'); c.lineWidth = 1; c.beginPath(); c.moveTo(0, RUL - 0.5); c.lineTo(this.w, RUL - 0.5); c.moveTo(RUL - 0.5, 0); c.lineTo(RUL - 0.5, this.h); c.stroke(); c.strokeStyle = V('--muted') + '99'; c.fillStyle = V('--muted'); c.font = `9.5px ${V('--font')}`; c.textAlign = 'left'; c.textBaseline = 'top'; const T = (v: number) => String(Math.round(v / u * lab * 100) / 100);
    c.save(); c.beginPath(); c.rect(RUL, 0, this.w, RUL); c.clip(); c.beginPath(); for (let n = Math.floor((this.x - ox) / st) * sub; ; n++) { const v = n * st / sub, x = (v + ox - this.x) * this.z; if (x > this.w) break; const big = n % sub === 0; c.moveTo(Math.round(x) + 0.5, big ? 4 : RUL - 5); c.lineTo(Math.round(x) + 0.5, RUL); if (big) c.fillText(T(v), x + 3, 3); } c.stroke(); c.restore();
    c.save(); c.beginPath(); c.rect(0, RUL, RUL, this.h); c.clip(); c.beginPath(); for (let n = Math.floor((this.y - oy) / st) * sub; ; n++) { const v = n * st / sub, y = (v + oy - this.y) * this.z; if (y > this.h) break; const big = n % sub === 0; c.moveTo(big ? 4 : RUL - 5, Math.round(y) + 0.5); c.lineTo(RUL, Math.round(y) + 0.5); if (big) { c.save(); c.translate(3, y - 3); c.rotate(-Math.PI / 2); c.fillText(T(v), 0, 0); c.restore(); } } c.stroke(); c.restore(); c.fillStyle = V('--rail'); c.fillRect(0, 0, RUL - 1, RUL - 1);
  }
}
export { band };
