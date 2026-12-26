// Tablo: tek başına duran bir nesne. Her hücre kendi metnini taşır; hücre, "tabloKimliği/…" kimlikli bir metin çerçevesi gibi davranır.
import type { Cell, Doc, Edge, Ink, Item, Para, Story, TableC } from './types';
import { uid } from './types';
import { compose, type Ctx } from './compose';
import { fonts } from './fonts';
import { at, itemMat } from './geom';
export const isTable = (i: Item | undefined | null): i is Item & { c: TableC } => i?.c?.k === 'table';
/** Hücre kimliğinden tablo kimliği; hücre değilse null. */
export const tableOf = (id: string) => { const k = id.indexOf('/'); return k > 0 ? id.slice(0, k) : null; };
export interface Live { it: Item & { c: TableC }; x: number[]; y: number[]; cells: Map<string, Item> } // x, y: sütun ve satır sınırları
const memo = new WeakMap<Item, { k: unknown[]; v: Live }>(), CTX: Ctx = { page: '0', count: '0' };
const pick = (d: Doc, id: string) => d.stories[id];
/** Satır yükseklikleri metne göre büyür; dönen nesnede en ve boy ölçülmüştür. */
export function live(d: Doc, it: Item & { c: TableC }): Live {
  const T = it.c, k: unknown[] = [d.ps, d.cs, fonts.epoch, d.base, ...T.cells.map(c => pick(d, c.story))], m = memo.get(it); if (m && m.k.length === k.length && m.k.every((q, i) => q === k[i])) return m.v;
  const x = [0]; for (const w of T.cols) x.push(x.at(-1)! + w);
  const frame = (c: Cell, h: number): Item => ({ ...it, id: c.id, g: [], shape: 'rect', x: 0, y: 0, w: x[Math.min(T.cols.length, c.c + c.cs)] - x[c.c], h, rot: 0, fx: false, fy: false, fill: null, stroke: null, r: 0, wrap: '', c: { k: 'text', story: c.story, cols: 1, gut: 0, ins: c.ins, va: c.va } });
  const need = (c: Cell) => { const s = pick(d, c.story); if (!s) return 0; const f = frame(c, 1e6); (f.c as { va: string }).va = 't'; const L = compose(d, s, [{ it: f, wraps: [], pageY: 0 }], CTX).lines; return L.reduce((b, l) => Math.max(b, l.y), c.ins[0]) + c.ins[2]; };
  const H = T.rows.map(r => r.h); for (const c of [...T.cells].sort((a, b) => a.rs - b.rs)) { const last = Math.min(H.length, c.r + c.rs) - 1; if (last < c.r || T.rows[last].fix) continue; const have = H.slice(c.r, last + 1).reduce((a, b) => a + b, 0), n = need(c); if (n > have) H[last] += n - have; }
  const y = [0]; for (const h of H) y.push(y.at(-1)! + h);
  const me = { ...it, w: x.at(-1)!, h: y.at(-1)! }, M = itemMat({ ...me, fx: false, fy: false }), cells = new Map<string, Item>();
  for (const c of T.cells) { const h = y[Math.min(H.length, c.r + c.rs)] - y[c.r], f = frame(c, h), [cx, cy] = at(M, x[c.c] + f.w / 2, y[c.r] + h / 2); cells.set(c.id, { ...f, x: cx - f.w / 2, y: cy - h / 2, rot: it.rot }); }
  const v = { it: me, x, y, cells }; memo.set(it, { k, v }); return v;
}
/** Tablo nesnesini ölçülmüş haliyle verir; diğer nesneler aynen döner. */
export const fresh = (d: Doc, it: Item): Item => isTable(it) ? live(d, it).it : it;
export interface Rule { x0: number; y0: number; x1: number; y1: number; e: Edge }
/** Hücre zeminleri ve çizgiler, tablo kutusuna göre. Ortak kenarda kalın olan görünür. */
export function parts(d: Doc, it: Item & { c: TableC }): { fills: { x: number; y: number; w: number; h: number; ink: Ink }[]; rules: Rule[] } {
  const { x, y } = live(d, it), T = it.c, fills: { x: number; y: number; w: number; h: number; ink: Ink }[] = [], seg = new Map<string, Edge>(), put = (k: string, e: Edge | null) => { if (e && e.w > 0 && e.w >= (seg.get(k)?.w ?? 0)) seg.set(k, e); };
  for (const c of T.cells) { const r1 = Math.min(T.rows.length, c.r + c.rs), c1 = Math.min(T.cols.length, c.c + c.cs); if (c.fill) fills.push({ x: x[c.c], y: y[c.r], w: x[c1] - x[c.c], h: y[r1] - y[c.r], ink: c.fill }); for (let i = c.c; i < c1; i++) { put(`h${c.r},${i}`, c.e[0]); put(`h${r1},${i}`, c.e[2]); } for (let i = c.r; i < r1; i++) { put(`v${c1},${i}`, c.e[1]); put(`v${c.c},${i}`, c.e[3]); } }
  const rules: Rule[] = [], same = (a: Edge, b?: Edge) => !!b && a.w === b.w && a.dash === b.dash && a.ink.s === b.ink.s && a.ink.t === b.ink.t, half = (k: string) => (seg.get(k)?.w ?? 0) / 2;
  // Aynı çizgi parçaları birleşir (kesikli çizgi hücre sınırında baştan başlamasın); uçlar dik çizginin kalınlığını örter.
  for (let r = 0; r <= T.rows.length; r++) for (let i = 0; i < T.cols.length; i++) { const e = seg.get(`h${r},${i}`); if (!e) continue; let j = i; while (same(e, seg.get(`h${r},${j + 1}`))) j++; rules.push({ x0: x[i] - Math.max(half(`v${i},${r}`), half(`v${i},${r - 1}`)), y0: y[r], x1: x[j + 1] + Math.max(half(`v${j + 1},${r}`), half(`v${j + 1},${r - 1}`)), y1: y[r], e }); i = j; }
  for (let c = 0; c <= T.cols.length; c++) for (let i = 0; i < T.rows.length; i++) { const e = seg.get(`v${c},${i}`); if (!e) continue; let j = i; while (same(e, seg.get(`v${c},${j + 1}`))) j++; rules.push({ x0: x[c], y0: y[i], x1: x[c], y1: y[j + 1], e }); i = j; }
  return { fills, rules };
}
export const EDGE = (w = 0.5): Edge => ({ ink: { s: 'black', t: 100 }, w, dash: 'solid' });
const INS: Cell['ins'] = [3, 4, 3, 4];
export const mkCell = (table: string, r: number, c: number, story: string, like?: Cell): Cell => ({ id: `${table}/${uid()}`, r, c, rs: 1, cs: 1, story, fill: like?.fill ?? null, ins: like?.ins ?? INS, va: like?.va ?? 't', e: like?.e ?? [EDGE(), EDGE(), EDGE(), EDGE()] });
type Made = { c: TableC; stories: Record<string, Story> };
export function mkTable(id: string, w: number, rows: (Para[] | null)[][], ps: string): Made {
  const n = Math.max(1, ...rows.map(r => r.length)), stories: Record<string, Story> = {}, cells: Cell[] = [];
  rows.forEach((r, ri) => { for (let ci = 0; ci < n; ci++) { const s = uid(), c = mkCell(id, ri, ci, s); cells.push(c); stories[s] = { id: s, paras: r[ci] ?? [{ s: ps, runs: [{ t: '' }] }], frames: [c.id] }; } });
  return { c: { k: 'table', cols: Array.from({ length: n }, () => w / n), rows: rows.map(() => ({ h: 0 })), cells }, stories };
}
/** at sırasına boş satır ya da sütun ekler; komşusunun biçimini alır. Sınırı aşan birleşik hücreler genişler. */
export function insert(d: Doc, it: Item & { c: TableC }, axis: 'r' | 'c', pos: number): Made {
  const T = it.c, S = axis === 'r' ? 'rs' : 'cs', o = axis === 'r' ? 'c' : 'r', O = axis === 'r' ? 'cs' : 'rs', n = axis === 'r' ? T.cols.length : T.rows.length, from = Math.max(0, pos - 1), stories: Record<string, Story> = {}, covered = new Set<number>();
  const cells = T.cells.map(c => { if (c[axis] >= pos) return { ...c, [axis]: c[axis] + 1 }; if (c[axis] + c[S] > pos) { for (let i = 0; i < c[O]; i++) covered.add(c[o] + i); return { ...c, [S]: c[S] + 1 }; } return c; });
  for (let i = 0; i < n; i++) if (!covered.has(i)) { const like = T.cells.find(c => c[axis] <= from && c[axis] + c[S] > from && c[o] <= i && c[o] + c[O] > i), s = uid(), p = like && d.stories[like.story]?.paras[0], c = mkCell(it.id, axis === 'r' ? pos : i, axis === 'r' ? i : pos, s, like); cells.push(c); stories[s] = { id: s, frames: [c.id], paras: [{ s: p?.s ?? d.ps[0].id, ...(p?.a ? { a: p.a } : {}), runs: [{ ...p?.runs[0], t: '' }] }] }; }
  const add = <X,>(l: X[], v: X) => [...l.slice(0, pos), v, ...l.slice(pos)]; return { c: axis === 'r' ? { ...T, cells, rows: add(T.rows, T.rows[from] ?? { h: 0 }) } : { ...T, cells, cols: add(T.cols, T.cols[from] ?? 40) }, stories };
}
/** Satır ya da sütunu çıkarır; gidenlerin metin kimlikleri de döner. */
export function remove(it: Item & { c: TableC }, axis: 'r' | 'c', pos: number): { c: TableC; gone: string[] } {
  const T = it.c, S = axis === 'r' ? 'rs' : 'cs', gone: string[] = [], cells = T.cells.flatMap(c => { if (c[axis] > pos) return [{ ...c, [axis]: c[axis] - 1 }]; if (c[axis] + c[S] <= pos) return [c]; if (c[S] > 1) return [{ ...c, [S]: c[S] - 1 }]; gone.push(c.story); return []; });
  return { c: { ...T, cells, ...(axis === 'r' ? { rows: T.rows.filter((_, i) => i !== pos) } : { cols: T.cols.filter((_, i) => i !== pos) }) }, gone };
}
/** Hücreyi sağındaki ya da altındaki ile birleştirir. Komşu aynı hizada bitmiyorsa null. */
export function merge(d: Doc, it: Item & { c: TableC }, id: string, dir: 'c' | 'r'): Made & { gone: string[] } | null {
  const T = it.c, a = T.cells.find(c => c.id === id); if (!a) return null; const S = dir === 'c' ? 'cs' : 'rs', o = dir === 'c' ? 'r' : 'c', O = dir === 'c' ? 'rs' : 'cs', b = T.cells.find(c => c[dir] === a[dir] + a[S] && c[o] === a[o] && c[O] === a[O]); if (!b) return null;
  const sa = d.stories[a.story], sb = d.stories[b.story], blank = (s: Story) => s.paras.every(p => p.runs.every(r => !r.t)), paras = blank(sb) ? sa.paras : blank(sa) ? sb.paras : [...sa.paras, ...sb.paras], e: Cell['e'] = dir === 'c' ? [a.e[0], b.e[1], a.e[2], a.e[3]] : [a.e[0], a.e[1], b.e[2], a.e[3]];
  return { c: { ...T, cells: T.cells.filter(c => c !== b).map(c => c === a ? { ...a, [S]: a[S] + b[S], e } : c) }, stories: { [sa.id]: { ...sa, paras } }, gone: [b.story] };
}
export function unmerge(d: Doc, it: Item & { c: TableC }, id: string): Made | null {
  const T = it.c, a = T.cells.find(c => c.id === id); if (!a || a.rs * a.cs === 1) return null; const stories: Record<string, Story> = {}, add: Cell[] = [], p = d.stories[a.story].paras[0];
  for (let r = 0; r < a.rs; r++) for (let c = 0; c < a.cs; c++) if (r || c) { const s = uid(), n = mkCell(it.id, a.r + r, a.c + c, s, a); add.push(n); stories[s] = { id: s, frames: [n.id], paras: [{ s: p.s, ...(p.a ? { a: p.a } : {}), runs: [{ ...p.runs[0], t: '' }] }] }; }
  return { c: { ...T, cells: [...T.cells.map(c => c === a ? { ...a, rs: 1, cs: 1 } : c), ...add] }, stories };
}
/** Kutu yeniden boyutlanınca sütunlar ve satırlar orantılı değişir. */
export function refit(d: Doc, old: Item & { c: TableC }, n: Item & { c: TableC }): Item {
  if (n.c !== old.c || (n.w === old.w && n.h === old.h)) return n; const L = live(d, old), kw = n.w === old.w ? 1 : n.w / L.it.w, kh = n.h === old.h ? 1 : n.h / L.it.h;
  return { ...n, c: { ...n.c, cols: n.c.cols.map(w => Math.max(4, w * kw)), rows: Math.abs(kh - 1) < 1e-6 ? n.c.rows : n.c.rows.map((r, i) => ({ ...r, h: Math.max(0, (L.y[i + 1] - L.y[i]) * kh) })) } };
}
/** Hücrelerin verilen kenarını değiştirir; aynı çizgiyi taşıyan komşu hücreler de uyar. */
export function setEdge(T: TableC, ids: Set<string>, side: 0 | 1 | 2 | 3, f: (e: Edge | null) => Edge | null): TableC {
  const own = T.cells.filter(c => ids.has(c.id)), opp = ((side + 2) % 4) as 0 | 1 | 2 | 3, touch = (n: Cell) => own.some(c => side === 0 ? n.r + n.rs === c.r && n.c < c.c + c.cs && n.c + n.cs > c.c : side === 2 ? n.r === c.r + c.rs && n.c < c.c + c.cs && n.c + n.cs > c.c : side === 1 ? n.c === c.c + c.cs && n.r < c.r + c.rs && n.r + n.rs > c.r : n.c + n.cs === c.c && n.r < c.r + c.rs && n.r + n.rs > c.r);
  const put = (c: Cell, k: number, v: Edge | null): Cell => ({ ...c, e: c.e.map((x, i) => i === k ? v : x) as Cell['e'] });
  return { ...T, cells: T.cells.map(c => { let n = c; if (ids.has(c.id)) n = put(n, side, f(c.e[side])); if (touch(c)) n = put(n, opp, f(c.e[opp])); return n; }) };
}
/** Okuma sırasıyla komşu hücre. */
export const nextCell = (T: TableC, id: string, dir: 1 | -1): Cell | undefined => { const l = [...T.cells].sort((a, b) => a.r - b.r || a.c - b.c); return l[l.findIndex(c => c.id === id) + dir]; };
