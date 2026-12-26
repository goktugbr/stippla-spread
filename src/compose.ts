// Dizgi: paragrafları harflere, harfleri satırlara, satırları bağlı çerçevelere yerleştirir. Ekran ve PDF aynı sonucu kullanır.
import type { Attr, Doc, Item, Para, Story, TextC } from './types';
import { FIG, PAGE_COUNT, PAGE_NO } from './types';
import { leadOf, paraAttr, runAttr } from './attrs';
import { fonts, shape, type G, type Loaded } from './fonts';
import { hyphenate } from './hyph';
import { band } from './geom';
import { plen } from './story';

interface Cl { s: number; e: number; g: G[]; adv: number; a: Attr; f: Loaded; k: number; t: 0 | 1 | 2 | 3; br: boolean; hy: boolean; u: string } // t: 0 harf, 1 boşluk, 2 sekme, 3 satır sonu
interface Shaped { n: number; cl: Cl[]; pa: Attr; ea: Attr } // ea: boş paragrafın karakter özellikleri
export interface Seg { a: Attr; f: Loaded; k: number; gl: number[]; tx: string[]; x0: number; x1: number; dy: number; path?: Path2D } // gl: [harf, x, y]*
export interface Line { it: string; x: number; y: number; top: number; bot: number; s: number; e: number; cx: number[]; segs: Seg[]; para: number; rule?: { x0: number; x1: number; y: number; w: number } }
export interface Layout { lines: Line[]; over: number } // over: sığmayan ilk konum, -1 = hepsi sığdı
export interface Ctx { page: string; count: string; fig?: string }
export interface Wrap { poly: [number, number][]; off: number }
export interface Frame { it: Item; wraps: Wrap[]; pageY: number }

const memo = new WeakMap<Para, { k: unknown[]; v: Shaped }>();
export const effSize = (a: Attr) => a.pos ? a.size * 0.583 : a.size;
const effShift = (a: Attr) => a.shift + (a.pos === 'sup' ? a.size * 0.333 : a.pos === 'sub' ? -a.size * 0.2 : 0);
/** Büyük harf çevirisi: uzunluk değişse de (ß → SS) kaynak konumu korunur. */
function display(t: string, a: Attr, c: Ctx): [string, number[]] { let out = ''; const map: number[] = []; let i = 0; for (const ch of t) { let d = ch === PAGE_NO ? c.page : ch === PAGE_COUNT ? c.count : ch === FIG ? c.fig ?? '#' : ch; if (a.caps === 'upper') d = d.toLocaleUpperCase(a.lang || 'en'); for (let j = 0; j < d.length; j++) map.push(i); out += d; i += ch.length; } map.push(i); return [out, map]; }
function shapeRun(t: string, a: Attr, c: Ctx, base: number, out: Cl[]) {
  const [d, map] = display(t, a, c), size = effSize(a), f0 = fonts.get(a.font, a.style), feats: Record<string, number> = {}; if (!a.liga || a.track) feats.liga = feats.clig = 0; if (a.caps === 'small' && f0.feats.has('smcp')) feats.smcp = 1;
  let i = 0; const parts: [number, number, Loaded][] = [];
  while (i < d.length) { const cp = d.codePointAt(i)!, n = cp > 0xffff ? 2 : 1, sp = cp === 32 || cp === 0xA0 || cp === 9 || cp === 0x2028 || cp === 0xAD || cp === 0x200B || cp === 0x200D || (cp >= 0x300 && cp < 0x370) || (cp >= 0xFE00 && cp < 0xFE10), l = parts.at(-1), f = sp ? l?.[2] ?? f0 : fonts.covering(cp, f0); if (l && l[2] === f) l[1] = i + n; else parts.push([i, i + n, f]); i += n; }
  for (const [s, e, f] of parts) {
    const k = size / f.upem, g = shape(f, d.slice(s, e), a.lang, feats); let j = 0;
    while (j < g.length) {
      const c0 = g[j].c, gl: G[] = []; while (j < g.length && g[j].c === c0) gl.push(g[j++]); const c1 = j < g.length ? g[j].c : e - s, ch = d.charCodeAt(s + c0), S = map[s + c0], E = map[s + c1];
      const t2: Cl['t'] = ch === 32 ? 1 : ch === 9 ? 2 : ch === 0x2028 ? 3 : 0, zero = t2 === 3 || ch === 0xAD || ch === 0x200B; let adv = 0; for (const x of gl) adv += x.adv; adv = zero || t2 === 2 ? 0 : adv * k * a.sx / 100 + a.track / 1000 * size;
      const last = d.charCodeAt(s + c1 - 1), nx = d.charCodeAt(s + c1), cjk = (x: number) => x >= 0x2E80 && x < 0xE000;
      out.push({ s: base + S, e: base + E, g: zero || t2 ? [] : gl, adv, a, f, k, t: t2, br: t2 === 1 || t2 === 2 || ch === 0x200B || ((last === 45 || last === 0x2010 || last === 0x2013 || last === 0x2014) && !(last === 45 && nx >= 48 && nx <= 57)) || (last === 47 && !(nx >= 48 && nx <= 57)) || cjk(last), hy: ch === 0xAD, u: d.slice(s + c0, s + c1) });
    }
  }
}
function shaped(d: Doc, p: Para, c: Ctx): Shaped {
  const key = [d.ps, d.cs, fonts.epoch, c.page, c.count], m = memo.get(p); if (m && m.k.every((x, i) => x === key[i])) return m.v;
  const pa = paraAttr(d, p), cl: Cl[] = []; let n = 0, txt = ''; for (const r of p.runs) { if (r.t) shapeRun(r.t, runAttr(d, p, r, pa), c, n, cl); n += r.t.length; txt += r.t; }
  if (pa.hyph) { const pts = new Set<number>(), langs = new Map<number, string>(); for (const x of cl) langs.set(x.s, x.a.lang); for (const m2 of txt.matchAll(/[\p{L}\p{M}]{5,}/gu)) { if (m2[0] === m2[0].toUpperCase() && m2[0].length < 7) continue; for (const o of hyphenate(m2[0], langs.get(m2.index) ?? pa.lang)) pts.add(m2.index + o); } if (pts.size) for (const x of cl) if (pts.has(x.e)) x.hy = true; }
  const v = { n, cl, pa, ea: runAttr(d, p, p.runs[0], pa) }; memo.set(p, { k: key, v }); return v;
}
/** Tek satırlık yardımcı metin (madde imi, sayfa no, sekme dolgusu). */
function mini(t: string, a: Attr): Cl[] { const o: Cl[] = []; shapeRun(t, { ...a, track: 0 }, { page: '', count: '' }, 0, o); return o; }

export function colBoxes(it: Item): { x: number; w: number; y0: number; y1: number }[] {
  const c = it.c as TextC, [t, l, b, r] = c.ins, n = Math.max(1, c.cols), w = (it.w - l - r - c.gut * (n - 1)) / n; return Array.from({ length: n }, (_, i) => ({ x: l + i * (w + c.gut), w, y0: t, y1: it.h - b }));
}
function free(x0: number, x1: number, y0: number, y1: number, fr: Frame, min: number): [number, number][] {
  let out: [number, number][] = [[x0, x1]];
  if (fr.it.shape === 'ellipse') { const h = (y: number) => { const v = (y / fr.it.h) * 2 - 1; return Math.abs(v) >= 1 ? 0 : Math.sqrt(1 - v * v) * fr.it.w / 2; }, r = Math.min(h(y0), h(y1)), c = fr.it.w / 2; out = [[Math.max(x0, c - r), Math.min(x1, c + r)]]; }
  for (const w of fr.wraps) { const b = band(w.poly, y0 - w.off, y1 + w.off); if (!b) continue; const A = b[0] - w.off, B = b[1] + w.off; out = out.flatMap(([a, z]) => B <= a || A >= z ? [[a, z]] : [[a, A], [B, z]] as [number, number][]); }
  return out.filter(([a, z]) => z - a >= Math.min(min, x1 - x0) - 0.01);
}
const EPS = 0.02;
interface Fit { end: number; hy: boolean }
/** W genişliğe sığan harf kümelerinin sonunu bulur. */
function fill(cl: Cl[], i: number, W: number, just: boolean, whole: boolean, hyRun: number, tabX: (i: number, x: number) => number, hw: (a: Cl) => number): Fit {
  let x = 0, sp = -1, spX = 0, spN = 0, n = 0, hy = -1, hyX = 0, j = i;
  for (; j < cl.length; j++) {
    const c = cl[j]; if (c.t === 3) return { end: j + 1, hy: false };
    if (c.t === 1) { x += c.adv; n++; sp = j + 1; spX = x - c.adv; spN = n - 1; continue; }
    const nx = c.t === 2 ? tabX(j, x) : x + c.adv; if (nx > W + EPS && j > i) break; if (c.t === 2 && nx > W + EPS) break; x = nx; if (c.br) { sp = j + 1; spX = x; spN = n; }
    if (c.hy && hyRun < 3 && x + hw(c) <= W + EPS) { hy = j + 1; hyX = x; }
  }
  if (j >= cl.length) return { end: j, hy: false };
  if (hy > sp && hy > i) { const slack = W - spX; if (sp <= i || (just ? slack / Math.max(1, spN) > cl[i].a.size * 0.22 : slack > Math.max(24, W * 0.12)) && hyX > spX) return { end: hy, hy: true }; }
  if (sp > i) return { end: sp, hy: false }; return whole ? { end: Math.max(j, i + 1), hy: false } : { end: i, hy: false };
}

const SQUEEZE = 0.2; // satır sığsın diye sözcük arası en çok bu kadar daralır
/** Paragrafın bütününe bakan bölme: satır sonlarında kalan boşlukların kareleri toplamı en az olsun. Her satırın son kümesini verir; sekme, zorunlu satır sonu ya da heceleme varsa null. */
function plan(cl: Cl[], w0: number, w1: number): Map<number, number> | null {
  const n = cl.length; if (n < 8 || n > 6000 || cl.some(c => c.t > 1 || c.hy)) return null; const X = new Float64Array(n + 1), G = new Float64Array(n + 1); for (let i = 0; i < n; i++) { X[i + 1] = X[i] + cl[i].adv; G[i + 1] = G[i] + (cl[i].t === 1 ? cl[i].adv : 0); } if (X[n] <= w0) return null;
  // Satır başları soldan sağa; her baş için en ucuz yol tutulur.
  const ends: { i: number; w: number; g: number }[] = []; for (let i = 1; i < n; i++) { const c = cl[i - 1]; if (c.t === 1 && cl[i].t !== 1) { let k = i; while (k && cl[k - 1].t === 1) k--; ends.push({ i, w: X[k], g: G[k] }); } else if (c.br && c.t !== 1 && cl[i].t !== 1) ends.push({ i, w: X[i], g: G[i] }); } let k = n; while (k && cl[k - 1].t === 1) k--; ends.push({ i: n, w: X[k], g: G[k] });
  const S = [0, ...ends.map(e => e.i)], cost = new Float64Array(S.length).fill(Infinity), from = new Int32Array(S.length); cost[0] = 0;
  for (let a = 0; a < S.length - 1; a++) { if (cost[a] === Infinity) continue; const W = a ? w1 : w0; for (let b = a + 1; b < S.length; b++) { const r = W - (ends[b - 1].w - X[S[a]]); if (r < -EPS - (ends[b - 1].g - G[S[a]]) * SQUEEZE) break; const v = cost[a] + (r < -EPS ? (r * 50 / W) ** 2 : b === S.length - 1 ? 0 : (r / W) ** 2); if (v < cost[b]) { cost[b] = v; from[b] = a; } } }
  if (cost[S.length - 1] === Infinity) return null; const out = new Map<number, number>(); for (let b = S.length - 1; b > 0; b = from[b]) out.set(S[from[b]], S[b]); return out;
}
export function compose(d: Doc, st: Story, fr: Frame[], ctx: Ctx): Layout {
  const lines: Line[] = [], cols = fr.flatMap((f, i) => colBoxes(f.it).map(c => ({ ...c, f: i }))), P = st.paras; if (!cols.length) return { lines, over: 0 };
  const starts: number[] = []; { let n = 0; for (const p of P) { starts.push(n); n += plen(p) + 1; } }
  let ci = 0, y = cols[0].y0, top = true, after = 0, over = -1, num = 0, lastNum = -2; const mark: { n: number; ci: number; top: boolean; num: number; lastNum: number }[] = [], moved = new Set<number>();
  const next = () => { ci++; if (ci < cols.length) { y = cols[ci].y0; top = true; } return ci < cols.length; };
  outer: for (let pi = 0; pi < P.length; pi++) {
    const sh = shaped(d, P[pi], ctx), { cl, pa } = sh, base = starts[pi]; mark[pi] = { n: lines.length, ci, top, num, lastNum };
    if (pa.brk && pi > 0 && !moved.has(pi) && !(top && (pa.brk === 'col' || ci === 0 || cols[ci - 1]?.f !== cols[ci].f))) { const f = cols[ci].f; do { if (!next()) { over = base; break outer; } } while (pa.brk === 'frame' && cols[ci].f === f); mark[pi] = { n: lines.length, ci, top, num, lastNum }; }
    let pre: Cl[] | null = null; const a0 = cl[0]?.a ?? sh.ea;
    if (pa.list) { let s = pa.bullet || '•'; if (pa.list === 'num') { num = pa.numStart > 0 ? pa.numStart : lastNum === pi - 1 ? num + 1 : 1; lastNum = pi; s = `${num}.`; } pre = mini(s, { ...a0, caps: '', under: false, strike: false, pos: '' }); }
    let i = 0, firstLine = true, hyRun = 0; const just = pa.align === 'j' || pa.align === 'jj'; let best: Map<number, number> | null | undefined, bw = [0, 0];
    const hw = (c: Cl) => c.f.adv(c.f.gid(45)) * c.k;
    do {
      const C = cols[ci], F = fr[C.f], indL = pa.il + (firstLine ? pa.first : 0), min = Math.max(18, a0.size * 2); let A = cl[i]?.a ?? cl.at(-1)?.a ?? sh.ea, lead = leadOf(A), asc = ascOf(cl[i] ?? cl.at(-1), sh.ea), desc = descOf(cl[i] ?? cl.at(-1), sh.ea), pieces: { x0: number; x1: number; s: number; e: number; hy: boolean }[] = [], by = 0, ok = false;
      for (let tries = 0; tries < 4; tries++) {
        const gap = firstLine && !top ? after + pa.before : 0; by = top ? y + first(F.it.c as TextC, asc, lead, cl[i]?.a ?? A) : y + gap + lead; if (pa.grid && !F.it.rot && d.base.step > 0) { const g = d.base.start - F.pageY; by = g + Math.ceil((by - g - 0.01) / d.base.step) * d.base.step; }
        let iv: [number, number][] = []; const lim = C.y1 + 0.5; while (by <= lim) { iv = free(C.x, C.x + C.w, by - asc, by + desc, F, min); if (iv.length) break; by += pa.grid && d.base.step > 0 ? d.base.step : 2; }
        ok = by <= lim && iv.length > 0; if (!ok) break; pieces = []; let k = i;
        for (let q = 0; q < iv.length && (k < cl.length || (!cl.length && !q)); q++) {
          const x0 = iv[q][0] + (iv[q][0] <= C.x + 0.01 || q === 0 ? indL : 0), x1 = iv[q][1] - (q === iv.length - 1 ? pa.ir : 0); let lx = x0; if (pre && firstLine && q === 0) { const pw = pre.reduce((s, c) => s + c.adv, 0); lx = Math.max(C.x + pa.il, x0 + pw + (pa.first < 0 ? 0 : A.size * 0.4)); if (lx < x0 + pw) lx = x0 + pw + A.size * 0.3; }
          if (x1 - lx < A.size * 0.5 && iv.length > 1) continue; const w = Math.max(1, x1 - lx); if (best === undefined && !i && iv.length === 1) { bw = [w, w + (lx - C.x - pa.il)]; best = plan(cl, bw[0], bw[1]); } const p = best?.get(k), r = p !== undefined && iv.length === 1 && Math.abs(w - bw[k ? 1 : 0]) < 0.01 ? { end: p, hy: false } : cl.length ? fill(cl, k, Math.max(1, x1 - lx), just, iv.length === 1 || (q === iv.length - 1 && !pieces.length && iv[q][1] - iv[q][0] >= C.w * 0.5), hyRun, (j, x) => tabStop(cl, j, x + lx - C.x, pa, x1 - C.x).x - (lx - C.x), hw) : { end: 0, hy: false };
          if (cl.length && r.end === k) continue; pieces.push({ x0: lx, x1, s: k, e: r.end, hy: r.hy }); k = r.end; if (cl[k - 1]?.t === 3) break;
        }
        if (!pieces.length) { if (iv.length > 1 || iv[0][1] - iv[0][0] < C.w - 0.1) { y += 4; tries--; if (y > C.y1) { ok = false; break; } continue; } ok = false; break; }
        let L2 = 0, a2 = 0, d2 = 0; for (let j = i; j < Math.max(k, i + 1); j++) { const c = cl[j]; L2 = Math.max(L2, leadOf(c?.a ?? sh.ea)); a2 = Math.max(a2, ascOf(c, sh.ea)); d2 = Math.max(d2, descOf(c, sh.ea)); }
        if (Math.abs(L2 - lead) < 0.01 && Math.abs(a2 - asc) < 0.01 && Math.abs(d2 - desc) < 0.01) break; lead = L2; asc = a2; desc = d2;
      }
      if (!ok) {
        // Başlık, altındaki metinden kopmasın: zinciri sonraki sütuna taşı.
        if (firstLine && pi > 0) { let k = pi; while (k > 0 && shaped(d, P[k - 1], ctx).pa.keep && mark[k - 1].ci === ci) k--; if (k < pi && !mark[k].top && !moved.has(k) && ci + 1 < cols.length) { lines.length = mark[k].n; num = mark[k].num; lastNum = mark[k].lastNum; moved.add(k); next(); after = 0; pi = k - 1; continue outer; } }
        if (!next()) { over = base + (cl[i]?.s ?? 0); break outer; } if (firstLine) mark[pi] = { n: lines.length, ci, top, num: mark[pi].num, lastNum: mark[pi].lastNum }; continue;
      }
      pieces.forEach((q, qi) => {
        const end = q.e >= cl.length, last = end || cl[q.e - 1]?.t === 3, L = build(cl, q, pa, last, base, sh, C.x); L.it = F.it.id; L.para = pi; L.y = by; L.top = by - asc; L.bot = by + desc;
        if (pre && firstLine && qi === 0) { const px = C.x + indL; L.segs.unshift(...segsOf(pre, 0, pre.length, k => px + pre!.slice(0, k).reduce((s, c) => s + c.adv, 0) - L.x)); }
        if (end && pa.rule && qi === pieces.length - 1) L.rule = { x0: C.x + pa.il, x1: C.x + C.w - pa.ir, y: by + desc + pa.rule / 2 + A.size * 0.12, w: pa.rule }; lines.push(L); i = Math.max(i, q.e);
      });
      hyRun = pieces.at(-1)!.hy ? hyRun + 1 : 0; y = by; top = false; firstLine = false;
      // Satır sonu karakteriyle biten paragrafın altında boş bir satır daha olur.
      if (i >= cl.length && cl.length && cl[i - 1].t === 3) { const C2 = cols[ci]; const y2 = by + leadOf(cl[i - 1].a); if (y2 <= C2.y1 + 0.5) { lines.push({ it: fr[C2.f].it.id, x: C2.x + pa.il, y: y2, top: y2 - asc, bot: y2 + desc, s: base + sh.n, e: base + sh.n, cx: [0], segs: [], para: pi }); y = y2; } }
    } while (i < cl.length);
    after = pa.after + (pa.rule ? pa.rule + a0.size * 0.2 : 0);
  }
  valign(lines, fr, cols); return { lines, over };
}
/** İlk satırın taban çizgisi, çerçevenin iç üst kenarından ne kadar aşağıda. */
const first = (t: TextC, asc: number, lead: number, a: Attr) => { const f = fonts.get(a.font, a.style), k = effSize(a) / f.upem; return Math.max(t.fmin ?? 0, t.fb === 'lead' ? lead : t.fb === 'cap' ? f.cap * k : t.fb === 'x' ? f.xh * k : t.fb === 'fix' ? 0 : asc); };
const ascOf = (c: Cl | undefined, ea: Attr) => { if (c) return c.f.asc * effSize(c.a) / c.f.upem + Math.max(0, effShift(c.a)); const f = fonts.get(ea.font, ea.style); return f.asc * ea.size / f.upem; };
const descOf = (c: Cl | undefined, ea: Attr) => { if (c) return c.f.desc * effSize(c.a) / c.f.upem + Math.max(0, -effShift(c.a)); const f = fonts.get(ea.font, ea.style); return f.desc * ea.size / f.upem; };
/** x (sütun başından) konumundaki sekmenin bittiği yer. */
function tabStop(cl: Cl[], j: number, x: number, pa: Attr, right: number): { x: number; lead: string } {
  const s = [...pa.tabs].sort((a, b) => a.x - b.x).find(t => t.x > x + 0.5) ?? (pa.il > x + 0.5 ? { x: pa.il, a: 'l' as const, lead: '' } : { x: (Math.floor((x + 0.5) / 36) + 1) * 36, a: 'l' as const, lead: '' }); let pos = Math.min(s.x, s.a === 'l' ? 1e9 : right);
  if (s.a !== 'l') { let w = 0; for (let k = j + 1; k < cl.length && cl[k].t < 2; k++) { if (s.a === 'd' && /^[.,]/.test(cl[k].u)) break; w += cl[k].adv; } pos = Math.max(x, pos - (s.a === 'c' ? w / 2 : w)); } return { x: pos, lead: s.lead };
}
function build(cl: Cl[], q: { x0: number; x1: number; s: number; e: number; hy: boolean }, pa: Attr, last: boolean, base: number, sh: Shaped, colX: number): Line {
  const n = q.e - q.s, pos: number[] = []; let x = 0, trim = q.e; while (trim > q.s && (cl[trim - 1].t === 1 || cl[trim - 1].t === 3)) trim--; const leaders: Seg[] = []; let lastTab = -1;
  for (let k = q.s; k < q.e; k++) { pos.push(x); if (cl[k].t === 2) { const t = tabStop(cl, k, x + q.x0 - colX, pa, q.x1 - colX), nx = Math.max(x, t.x - (q.x0 - colX)); if (t.lead && nx - x > cl[k].a.size * 0.5) leaders.push(...leader(t.lead, cl[k].a, x, nx)); x = nx; lastTab = k; } else x += cl[k].adv; } pos.push(x);
  const hyW = q.hy ? cl[q.e - 1].f.adv(cl[q.e - 1].f.gid(45)) * cl[q.e - 1].k : 0, w = pos[trim - q.s] + hyW, W = q.x1 - q.x0; let off = 0;
  const spread = (pa.align === 'j' && !last) || pa.align === 'jj' || (w > W + EPS && lastTab < 0);
  if (spread) { let sp = 0; for (let k = Math.max(q.s, lastTab + 1); k < trim; k++) if (cl[k].t === 1) sp++; const add = sp && W > w ? (W - w) / sp : sp && w > W ? (W - w) / sp : 0; if (add) { let acc = 0; for (let k = q.s; k <= q.e; k++) { pos[k - q.s] += acc; if (k < trim && k > lastTab && cl[k].t === 1) acc += add; } } }
  if (lastTab < 0 && pa.align !== 'j' && pa.align !== 'jj' && w <= W + EPS) off = pa.align === 'c' ? (W - w) / 2 : pa.align === 'r' ? W - w : 0;
  const L: Line = { it: '', x: q.x0 + off, y: 0, top: 0, bot: 0, s: base + (n ? cl[q.s].s : 0), e: base + (n ? cl[q.e - 1].e : 0), cx: [0], segs: segsOf(cl, q.s, trim, k => pos[k - q.s]), para: 0 }; L.segs.push(...leaders);
  if (last && q.e >= cl.length) L.e = base + sh.n;
  if (q.hy) { const c = cl[q.e - 1]; L.segs.push({ a: c.a, f: c.f, k: c.k, gl: [c.f.gid(45), pos[n], 0], tx: ['-'], x0: pos[n], x1: pos[n] + hyW, dy: effShift(c.a) }); }
  const cx: number[] = new Array(L.e - L.s + 1).fill(NaN); for (let k = q.s; k < q.e; k++) { const c = cl[k], a = c.s + base - L.s, b = c.e + base - L.s, p0 = pos[k - q.s], p1 = pos[k - q.s + 1]; for (let j = a; j < b; j++) cx[j] = p0 + (p1 - p0) * (j - a) / (b - a); cx[b] = p1; } if (Number.isNaN(cx[0])) cx[0] = 0; for (let j = 1; j < cx.length; j++) if (Number.isNaN(cx[j])) cx[j] = cx[j - 1]; L.cx = cx; return L;
}
const leader = (t: string, a: Attr, x0: number, x1: number): Seg[] => { const m = mini(t, { ...a, under: false, strike: false }), w = m.reduce((s, c) => s + c.adv, 0); if (!(w > 0)) return []; const n = Math.floor((x1 - x0) / w), all: Cl[] = []; for (let i = 0; i < Math.min(n, 2000); i++) all.push(...m); const from = Math.floor(x1 / w) * w - n * w; return segsOf(all, 0, all.length, k => Math.max(x0, from) + Math.floor(k / m.length) * w); };
function segsOf(cl: Cl[], a: number, b: number, at: (k: number) => number): Seg[] {
  const out: Seg[] = []; let cur: Seg | null = null;
  for (let k = a; k < b; k++) { const c = cl[k], x = at(k), e = x + c.adv; if (!cur || cur.a !== c.a || cur.f !== c.f || c.t >= 2) { cur = null; if (c.t >= 2) continue; out.push(cur = { a: c.a, f: c.f, k: c.k, gl: [], tx: [], x0: x, x1: e, dy: effShift(c.a) }); } let gx = x; if (c.t === 1) { cur.gl.push(c.f.gid(32), x, 0); cur.tx.push(' '); } else c.g.forEach((g, i) => { cur!.gl.push(g.g, gx + g.dx * c.k * c.a.sx / 100, g.dy * c.k); cur!.tx.push(i ? '' : c.u); gx += g.adv * c.k * c.a.sx / 100; }); cur.x1 = e; }
  return out;
}
function valign(lines: Line[], fr: Frame[], cols: { x: number; w: number; y0: number; y1: number; f: number }[]) {
  fr.forEach((F, fi) => { const va = (F.it.c as TextC).va; if (va === 't') return; for (const C of cols.filter(c => c.f === fi)) { const L = lines.filter(l => l.it === F.it.id && l.x + (l.cx[0] ?? 0) >= C.x - 1000 && inCol(l, C, cols, fi)); if (!L.length) continue; const top = Math.min(...L.map(l => l.top)), bot = Math.max(...L.map(l => l.bot)), s = C.y1 - bot, dy = va === 'b' ? s : (s - (top - C.y0)) / 2; for (const l of L) { l.y += dy; l.top += dy; l.bot += dy; if (l.rule) l.rule.y += dy; } } });
}
const inCol = (l: Line, C: { x: number; w: number; f: number }, cols: { x: number; w: number; f: number }[], fi: number) => cols.filter(c => c.f === fi).length === 1 || (l.x >= C.x - 0.5 && l.x < C.x + C.w + 0.5);
