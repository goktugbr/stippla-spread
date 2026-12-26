// Yeni belge parçaları ve belge üstünde sık kullanılan sorgular.
import type { Attr, Doc, ImgC, Ink, Item, Layer, Page, Para, Parent, Story, Style, Swatch, TextC } from './types';
import { FIG, uid } from './types';
import { bounds, hits, inv, itemMat, mul, at, isLeft, outline, parentPage, spreads } from './geom';
import { compose, type Frame, type Layout, type Wrap } from './compose';
import { fonts } from './fonts';
import { fresh, isTable, live, tableOf } from './table';
export const MM = 72 / 25.4;
export const ink = (s: string, t = 100): Ink => ({ s, t });
export const SWATCHES = (): Swatch[] => [{ id: 'black', name: 'Black', mode: 'cmyk', v: [0, 0, 0, 100] }, { id: 'white', name: 'Paper', mode: 'cmyk', v: [0, 0, 0, 0] }, { id: 'red', name: 'Red', mode: 'cmyk', v: [10, 90, 85, 0] }, { id: 'ochre', name: 'Ochre', mode: 'cmyk', v: [10, 35, 85, 0] }, { id: 'green', name: 'Green', mode: 'cmyk', v: [70, 25, 75, 10] }, { id: 'blue', name: 'Blue', mode: 'cmyk', v: [85, 50, 10, 0] }, { id: 'sand', name: 'Sand', mode: 'cmyk', v: [8, 10, 18, 0] }];
export const mkPage = (parent: string | null = null): Page => ({ id: uid(), parent, items: [], gv: [], gh: [], hidden: [] });
export const mkLayer = (name: string, i = 0): Layer => ({ id: uid(), name, on: true, lock: false, color: LAYER_COLORS[i % LAYER_COLORS.length] });
export const LAYER_COLORS = ['#2f78ea', '#d6402b', '#3a9a5b', '#a055d6', '#d98a1f', '#1f9fb0'];
export const mkItem = (layer: string, p: Partial<Item>): Item => ({ id: uid(), layer, g: [], shape: 'rect', x: 0, y: 0, w: 100, h: 100, rot: 0, fx: false, fy: false, fill: null, stroke: null, sw: 1, dash: 'solid', al: 'c', r: 0, arrow: [false, false], o: 1, mul: false, lock: false, hide: false, wrap: '', woff: 8, c: null, ...p });
export const mkText = (story: string, p: Partial<TextC> = {}): TextC => ({ k: 'text', story, cols: 1, gut: 12, ins: [0, 0, 0, 0], va: 't', ...p });
export const mkStory = (paras: Para[], frames: string[]): Story => ({ id: uid(), paras, frames });
export const para = (t: string, s = 'body', a?: Partial<Attr>): Para => ({ s, runs: [{ t }], ...(a ? { a } : {}) });
export const STYLES = (l: { body: string; title: string; h1: string; h2: string; cap: string }, lang: string): Style[] => [
  { id: 'body', name: l.body, base: null, a: { font: 'Inter', style: 'Regular', size: 9.5, lead: 14, after: 5, lang, hyph: true } }, { id: 'title', name: l.title, base: 'body', a: { style: 'Bold', size: 32, lead: 36, after: 10, track: -15, hyph: false, keep: true } },
  { id: 'h1', name: l.h1, base: 'body', a: { style: 'SemiBold', size: 18, lead: 22, before: 14, after: 6, hyph: false, keep: true } }, { id: 'h2', name: l.h2, base: 'body', a: { style: 'SemiBold', size: 12, lead: 15, before: 9, after: 3, hyph: false, keep: true } }, { id: 'caption', name: l.cap, base: 'body', a: { size: 7.5, lead: 10, after: 2, hyph: false } }];
export function mkDoc(p: Partial<Doc>, names: { layer: string; parent: string; styles: Parameters<typeof STYLES>[0] }, lang: string): Doc {
  const pid = uid(), facing = !!p.facing, L = mkLayer(names.layer); return { v: 1, w: 210 * MM, h: 297 * MM, facing, start: 1, unit: 'mm', bleed: 3 * MM, m: { t: 15 * MM, b: 15 * MM, i: 15 * MM, o: 15 * MM }, cols: 1, gut: 5 * MM, base: { start: 15 * MM, step: 14 }, pages: [mkPage(pid)], parents: [{ id: pid, name: names.parent, pages: facing ? [mkPage(), mkPage()] : [mkPage()] }], stories: {}, ps: STYLES(names.styles, lang), cs: [], sw: SWATCHES(), layers: [L], assets: {}, ...p };
}
// ---------- dizin: nesne nerede? ----------
export interface Where { it: Item; page: Page; pi: number; par: Parent | null } // pi: sayfa sırası; ana sayfada parents[..].pages içindeki sıra
const idx = new WeakMap<Doc, Map<string, Where>>();
export function where(d: Doc, id: string): Where | undefined { const T = tableOf(id), w = lookup(d, T ?? id); if (!w || !isTable(w.it)) return T ? undefined : w; const L = live(d, w.it), it = T ? L.cells.get(id) : L.it; return it && { ...w, it }; }
function lookup(d: Doc, id: string): Where | undefined { let m = idx.get(d); if (!m) { m = new Map(); for (const [pi, page] of d.pages.entries()) for (const it of page.items) m.set(it.id, { it, page, pi, par: null }); for (const par of d.parents) for (const [pi, page] of par.pages.entries()) for (const it of page.items) m.set(it.id, { it, page, pi, par }); idx.set(d, m); } return m.get(id); }
export const isText = (i: Item | undefined): i is Item & { c: TextC } => i?.c?.k === 'text';
export const isImg = (i: Item | undefined): i is Item & { c: ImgC } => i?.c?.k === 'img';
export const pageLabel = (d: Doc, i: number) => String(d.start + i);
// ---------- dizgi, önbellekli ----------
const spreadOf = new WeakMap<Doc, Map<number, { pages: number[]; x: number[] }>>();
export function spreadAt(d: Doc, pi: number) { let m = spreadOf.get(d); if (!m) { m = new Map(); for (const s of spreads(d)) for (const p of s.pages) m.set(p, s); spreadOf.set(d, m); } return m.get(pi)!; }
function wrapsFor(d: Doc, w: Where, viaPage: number | null): { list: Wrap[]; deps: unknown[] } {
  const f = w.it, list: Wrap[] = [], deps: unknown[] = [], back = inv(itemMat(f)), fb = bounds(f); if (tableOf(f.id)) return { list, deps }; const add = (items: Item[], dx: number) => { for (const o0 of items) { const o = o0.wrap ? fresh(d, o0) : o0; if (!o.wrap || o.id === f.id || o.hide) continue; if (!d.layers.find(l => l.id === o.layer)?.on) continue; const b = bounds(o); if (!hits({ x: b.x + dx - o.woff, y: b.y - o.woff, w: b.w + 2 * o.woff, h: b.h + 2 * o.woff }, fb)) continue; deps.push(o, dx); const m = mul(back, mul([1, 0, 0, 1, dx, 0], itemMat(o))); list.push({ poly: (o.wrap === 'shape' ? outline(o) : [[0, 0], [o.w, 0], [o.w, o.h], [0, o.h]] as [number, number][]).map(([x, y]) => at(m, x, y)), off: o.woff }); } };
  if (w.par && viaPage === null) add(w.page.items, 0);
  else { const pi = viaPage ?? w.pi, s = spreadAt(d, pi), k = s.pages.indexOf(pi); s.pages.forEach((p, j) => { const dx = s.x[j] - s.x[k]; add(d.pages[p].items, dx); const pp = parentPage(d, p); if (pp) add(pp.items.filter(i => !d.pages[p].hidden.includes(i.id)), dx); }); }
  return { list, deps };
}
const figs = new WeakMap<Doc, Map<string, string>>(), fig = new WeakMap<Story, boolean>(), hasFig = (s: Story) => { let v = fig.get(s); if (v === undefined) fig.set(s, v = s.paras.some(p => p.runs.some(r => r.t.includes(FIG)))); return v; };
/** Şekil numaraları: sayfa sırası, sayfada satır satır (yarım santim içindekiler aynı satır). */
export function figures(d: Doc): Map<string, string> {
  let m = figs.get(d); if (m) return m; m = new Map(); let n = 0; for (const p of d.pages) { const l = p.items.filter(i => isText(i) && !i.hide && d.stories[i.c.story]?.frames[0] === i.id && hasFig(d.stories[i.c.story])).sort((a, b) => a.y - b.y); let row: Item[] = []; const end = () => { for (const i of row.sort((a, b) => a.x - b.x)) m!.set((i.c as TextC).story, String(++n)); row = []; }; for (const i of l) { if (row.length && i.y - row[0].y > 14) end(); row.push(i); } end(); } figs.set(d, m); return m;
}
const cache = new Map<string, { k: unknown[]; v: Layout }>();
/** viaPage: ana sayfadaki metnin hangi sayfada göründüğü (sayfa numarası için). */
export function layout(d: Doc, sid: string, viaPage: number | null = null): Layout {
  const st = d.stories[sid]; if (!st) return { lines: [], over: -1 }; const W = st.frames.map(f => where(d, f)).filter((w): w is Where => !!w && isText(w.it)), deps: unknown[] = [st, d.ps, d.cs, fonts.epoch, d.base.start, d.base.step];
  const fr: Frame[] = W.map(w => { const r = wrapsFor(d, w, viaPage); deps.push(w.it, ...r.deps); return { it: w.it, wraps: r.list, pageY: w.it.y }; }), w0 = W[0], page = viaPage !== null ? pageLabel(d, viaPage) : w0 && !w0.par ? pageLabel(d, w0.pi) : w0?.par ? w0.par.name.slice(0, 1).toUpperCase() : ''; const no = hasFig(st) ? figures(d).get(sid) : undefined; deps.push(page, d.pages.length, no);
  const k = sid + ':' + (viaPage ?? ''), c = cache.get(k); if (c && c.k.length === deps.length && c.k.every((x, i) => x === deps[i])) return c.v; const v = compose(d, st, fr, { page, count: String(d.pages.length), fig: no }); if (cache.size > 4000) cache.clear(); cache.set(k, { k: deps, v }); return v;
}
export { isLeft };
