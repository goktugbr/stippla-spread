import type { Doc, Item, Page, Para, Parent, Story } from './types';
import { uid } from './types';
import { isText, where, type Where } from './doc';
import { slen } from './story';
import { follow } from './captions';
import { isTable, refit, tableOf } from './table';
export interface TextSel { story: string; a: number; b: number } // a: çapa, b: imleç
interface Snap { doc: Doc; page: number; parent: string | null; sel: Set<string>; text: TextSel | null }
export interface Clip { items: Item[]; stories: Record<string, Story>; w: number; h: number }
/** Belge değişmezdir: her değişiklik yeni nesneler üretir, geri alma eski belgeyi geri koyar. */
export class Store {
  doc!: Doc; bytes = new Map<string, Uint8Array>(); path: string | null = null; name = '';
  page = 0; parent: string | null = null; layer = ''; sel = new Set<string>(); text: TextSel | null = null; // parent: düzenlenen ana sayfa
  private undoS: Snap[] = []; private redoS: Snap[] = []; private saved: Doc | null = null; private tag = ''; private subs = new Set<(d: boolean) => void>(); private last: Doc | null = null;
  on(f: (docChanged: boolean) => void) { this.subs.add(f); return () => { this.subs.delete(f); }; }
  emit() { const c = this.last !== this.doc; this.last = this.doc; this.subs.forEach(f => f(c)); }
  open(doc: Doc, bytes: Map<string, Uint8Array>, path: string | null, name: string, saved = false) { this.doc = doc; this.bytes = bytes; this.path = path; this.name = name; this.undoS = []; this.redoS = []; this.sel = new Set(); this.text = null; this.tag = ''; this.page = 0; this.parent = null; this.layer = doc.layers.at(-1)!.id; this.saved = saved ? doc : null; this.last = null; this.emit(); }
  get dirty() { return this.doc !== this.saved; } get canUndo() { return this.undoS.length > 0; } get canRedo() { return this.redoS.length > 0; }
  markSaved(d = this.doc) { this.saved = d; this.emit(); }
  private snap(): Snap { return { doc: this.doc, page: this.page, parent: this.parent, sel: this.sel, text: this.text }; }
  /** Aynı etiketli art arda değişiklikler tek geri alma adımıdır (kaydırıcı, sürükleme, yazma). */
  commit(doc: Doc, tag = '', then?: () => void) { if (doc === this.doc) { if (then) { then(); this.emit(); } return; } if (!tag || tag !== this.tag) { this.undoS.push(this.snap()); if (this.undoS.length > 300) this.undoS.shift(); } this.tag = tag; this.redoS = []; this.doc = follow(this.doc, doc); then?.(); this.fix(); this.emit(); }
  seal() { this.tag = ''; }
  private swap(a: Snap[], b: Snap[]) { const s = a.pop(); if (!s) return; b.push(this.snap()); this.doc = s.doc; this.page = s.page; this.parent = s.parent; this.sel = s.sel; this.text = s.text; this.tag = ''; this.fix(); this.emit(); }
  undo() { this.swap(this.undoS, this.redoS); } redo() { this.swap(this.redoS, this.undoS); }
  private fix() { const d = this.doc; this.page = Math.max(0, Math.min(d.pages.length - 1, this.page)); if (this.parent && !d.parents.some(p => p.id === this.parent)) this.parent = null; if (!d.layers.some(l => l.id === this.layer)) this.layer = d.layers.at(-1)!.id; if (this.sel.size && [...this.sel].some(i => !where(d, i))) this.sel = new Set([...this.sel].filter(i => where(d, i))); if (this.text) { const s = d.stories[this.text.story]; if (!s || !s.frames.length) this.text = null; else { const n = slen(s); if (this.text.a > n || this.text.b > n) this.text = { ...this.text, a: Math.min(n, this.text.a), b: Math.min(n, this.text.b) }; } } }
  get P(): Parent | null { return this.parent ? this.doc.parents.find(p => p.id === this.parent) ?? null : null; }
  /** Açık görünümdeki sayfalar: ana sayfa düzenleniyorsa onun sayfaları. */
  get pages(): Page[] { return this.P?.pages ?? this.doc.pages; }
  select(ids: Iterable<string>) { this.sel = new Set(ids); this.text = null; this.seal(); this.emit(); }
  setText(t: TextSel | null) { this.text = t; if (t) this.sel = new Set(); this.seal(); this.emit(); }
  goPage(i: number, parent: string | null = null) { this.page = i; if (parent !== this.parent) { this.parent = parent; this.sel = new Set(); this.text = null; } this.emit(); }
  withPages(f: (p: Page, i: number) => Page, d = this.doc): Doc { return this.P ? { ...d, parents: d.parents.map(m => m.id === this.parent ? { ...m, pages: m.pages.map(f) } : m) } : { ...d, pages: d.pages.map(f) }; }
  /** Nesneleri bulundukları sayfada değiştirir. */
  mapItems(ids: Set<string>, g: (i: Item) => Item, d = this.doc): Doc { const f = (i: Item) => { const n = g(i); return isTable(i) && isTable(n) ? refit(d, i, n) : n; }; return this.withPages(p => p.items.some(i => ids.has(i.id)) ? { ...p, items: p.items.map(i => ids.has(i.id) ? f(i) : i) } : p, d); }
  patch(p: Partial<Item> | ((i: Item) => Partial<Item>), tag = '') { this.commit(this.mapItems(this.sel, i => ({ ...i, ...(typeof p === 'function' ? p(i) : p) })), tag); }
  setStory(s: Story, tag = '', text?: TextSel | null) { this.commit({ ...this.doc, stories: { ...this.doc.stories, [s.id]: s } }, tag, text === undefined ? undefined : () => { this.text = text; }); }
  get picked(): Where[] { return [...this.sel].map(i => where(this.doc, i)).filter((w): w is Where => !!w); }
  addItems(pi: number, items: Item[], stories: Record<string, Story> = {}, d = this.doc): Doc { return this.withPages((p, i) => i === pi ? { ...p, items: [...p.items, ...items] } : p, { ...d, stories: { ...d.stories, ...stories } }); }
  /** Nesneleri siler; metin zincirleri kalan çerçevelerden akar. */
  without(ids: Set<string>, d = this.doc): Doc { return dropFrames({ ...d, pages: d.pages.map(p => p.items.some(i => ids.has(i.id)) ? { ...p, items: p.items.filter(i => !ids.has(i.id)) } : p), parents: d.parents.map(m => ({ ...m, pages: m.pages.map(p => p.items.some(i => ids.has(i.id)) ? { ...p, items: p.items.filter(i => !ids.has(i.id)) } : p) })) }, ids); }
}
export function dropFrames(d: Doc, gone: Set<string>): Doc { const ids = { has: (f: string) => gone.has(tableOf(f) ?? f) }; let st = d.stories; for (const s of Object.values(d.stories)) if (s.frames.some(f => ids.has(f))) { const frames = s.frames.filter(f => !ids.has(f)); st = { ...st }; if (frames.length) st[s.id] = { ...s, frames }; else delete st[s.id]; } return st === d.stories ? d : { ...d, stories: st }; }
/** Yeni kimliklerle kopya. Zincirin tamamı kopyalanıyorsa metin tek kalır; bir kısmıysa her çerçeve kendi görünen metnini alır. */
export function cloneItems(items: Item[], stories: Record<string, Story>, visible: (story: string, frame: string) => Para[]): { items: Item[]; stories: Record<string, Story> } {
  const ids = new Map(items.map(i => [i.id, uid()])), groups = new Map<string, string>(), out: Record<string, Story> = {}, sm = new Map<string, string>();
  const res = items.map(i => { const n: Item = { ...i, id: ids.get(i.id)!, g: i.g.map(g => groups.get(g) ?? (groups.set(g, uid()), groups.get(g)!)) }; delete n.from; if (i.cap) { const to = ids.get(i.cap); if (to) n.cap = to; else delete n.cap; } if (isText(i)) { const s = stories[i.c.story]; if (!s) return n; const whole = s.frames.every(f => ids.has(f)); let id = whole ? sm.get(s.id) : undefined; if (!id) { id = uid(); if (whole) sm.set(s.id, id); out[id] = { ...s, id, frames: whole ? s.frames.map(f => ids.get(f)!) : [n.id], paras: whole ? s.paras : visible(s.id, i.id) }; } n.c = { ...i.c, story: id }; } else if (isTable(i)) n.c = { ...i.c, cells: i.c.cells.map(c => { const cell = { ...c, id: `${n.id}/${uid()}`, story: uid() }; out[cell.story] = { ...stories[c.story], id: cell.story, frames: [cell.id] }; return cell; }) }; return n; });
  return { items: res, stories: out };
}
