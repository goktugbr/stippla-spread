// Alt yazılar: bağlı olduğu nesneyi izleyen metin çerçeveleri ve belge sırasına göre şekil numarası.
import type { Doc, Item, Page, Story } from './types';
import { FIG } from './types';
import { bounds } from './geom';
import { isText, layout, mkItem, mkStory, mkText, para, where } from './doc';
import { leadOf, paraAttr } from './attrs';
import { dropFrames } from './store';

const caps = new WeakMap<Page, Item[]>(), capsOf = (p: Page) => { let l = caps.get(p); if (!l) caps.set(p, l = p.items.filter(i => i.cap)); return l; };
/** Düzenleme sonrasında (önceki → yeni belge) alt yazıları nesneleriyle birlikte taşır; nesnesi silinen alt yazıyı siler. */
export function follow(was: Doc | null, d: Doc): Doc {
  if (!was || (was.pages === d.pages && was.parents === d.parents)) return d; const all = [...d.pages, ...d.parents.flatMap(p => p.pages)]; if (!all.some(p => capsOf(p).length)) return d;
  const put = new Map<string, Item>(), gone = new Set<string>(), home = new Map<string, string>(); // home: alt yazı → yeni sayfası
  for (const page of all) for (const c of capsOf(page)) {
    const a = where(was, c.cap!), b = where(d, c.cap!), own = where(was, c.id)?.it; if (!own || !a) continue; if (!b) { gone.add(c.id); continue; } const moved = b.page.id !== page.id; if ((a.it === b.it && !moved) || own.x !== c.x || own.y !== c.y || own.w !== c.w || own.h !== c.h) continue;
    const p = bounds(a.it), q = bounds(b.it), right = c.x >= p.x + p.w - 1, below = !right && c.y + c.h / 2 >= p.y + p.h / 2, dx = right ? q.x + q.w - p.x - p.w : q.x - p.x, dy = below ? q.y + q.h - p.y - p.h : q.y - p.y, w = !right && Math.abs(c.w - p.w) < 0.5 ? q.w : c.w; if (!dx && !dy && w === c.w && !moved) continue; put.set(c.id, { ...c, x: c.x + dx, y: c.y + dy, w }); if (moved) home.set(c.id, b.page.id);
  }
  if (!put.size && !gone.size) return d; const fix = (p: Page): Page => { const come = [...home].filter(([, to]) => to === p.id).map(([id]) => put.get(id)!); return come.length || p.items.some(i => put.has(i.id) || gone.has(i.id)) ? { ...p, items: [...p.items.filter(i => !gone.has(i.id) && (home.get(i.id) ?? p.id) === p.id).map(i => put.get(i.id) ?? i), ...come] } : p; };
  return dropFrames({ ...d, pages: d.pages.map(fix), parents: d.parents.map(m => m.pages.some(p => fix(p) !== p) ? { ...m, pages: m.pages.map(fix) } : m) }, gone);
}

export interface CapOpts { label: string; number: boolean; name: boolean; above: boolean; gap: number }
/** "avlu_kuzey-01.jpg" → "avlu kuzey 01" */
export const nice = (file: string) => file.replace(/\.[^.]*$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
/** Verilen nesnelere alt yazı ekler; yeni belgeyi ve alt yazı kimliklerini verir. Alt yazısı olan atlanır. */
export function addCaptions(d: Doc, ids: string[], o: CapOpts): { d: Doc; ids: string[] } {
  const has = new Set([...d.pages, ...d.parents.flatMap(p => p.pages)].flatMap(p => capsOf(p).map(i => i.cap!))), style = d.ps.find(s => s.id === 'caption')?.id ?? d.ps[0].id, add = new Map<string, Item[]>(), stories: Record<string, Story> = {}, out: string[] = [], lead = leadOf(paraAttr(d, { s: style, runs: [] }));
  for (const id of ids) { const w = where(d, id); if (!w || w.it.cap || has.has(id)) continue; const b = bounds(w.it), file = w.it.c?.k === 'img' && o.name ? nice(d.assets[w.it.c.asset]?.name ?? '') : '', head = [o.label.trim(), o.number ? FIG : ''].filter(Boolean).join(' '), it = mkItem(w.it.layer, { x: b.x, y: b.y + b.h + o.gap, w: b.w, h: lead * 6, cap: id }), st = mkStory([para([head && file ? head + '.' : head, file].filter(Boolean).join(' '), style)], [it.id]); it.c = mkText(st.id); stories[st.id] = st; add.set(w.page.id, [...add.get(w.page.id) ?? [], it]); out.push(it.id); }
  if (!out.length) return { d, ids: [] }; const put = (x: Doc, f: (p: Page) => Page): Doc => ({ ...x, pages: x.pages.map(f), parents: x.parents.map(m => ({ ...m, pages: m.pages.map(f) })) });
  const n = put({ ...d, stories: { ...d.stories, ...stories } }, p => add.has(p.id) ? { ...p, items: [...p.items, ...add.get(p.id)!] } : p);
  // Yükseklik metne göre: önce bol yer verilip dizilir.
  const h = new Map(out.map(id => { const i = where(n, id)!.it, L = isText(i) ? layout(n, i.c.story).lines : []; return [id, L.length ? Math.max(...L.map(l => l.bot)) + 1 : lead * 1.3]; }));
  return { d: put(n, p => add.has(p.id) ? { ...p, items: p.items.map(i => { const k = h.get(i.id); if (!k) return i; const b = bounds(where(n, i.cap!)!.it); return { ...i, h: k, y: o.above ? b.y - o.gap - k : i.y }; }) } : p), ids: out };
}
