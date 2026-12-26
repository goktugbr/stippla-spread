// Yerleştirilen dosyaların diskteki asıllarını izler: değişen render yenilenir, taşınan dosya bulunur.
import type { AssetInfo, Doc, ImgC, Item } from './types';
import { uid } from './types';
import { disk } from './platform';
import { bring } from './rasters';
import { used } from './io';
import { isImg } from './doc';
import type { Editor } from './editor';
/** Yalnızca yerel sürücü: belgedeki bir ağ adresine kendiliğinden bağlanılmaz. */
const local = (p: string | undefined): p is string => !!p && /^[a-z]:[\\/]/i.test(p);
export type LinkState = 'ok' | 'stale' | 'gone' | 'low' | 'inside';
/** Yeni gelen dosyalara yolunu ve değişme zamanını yazar. */
export async function stamp(list: { info: AssetInfo; path: string | null | undefined }[]) { const l = list.filter(x => local(x.path ?? undefined)); if (!l.length) return; const m = await disk.stat(l.map(x => x.path!)); l.forEach((x, i) => { x.info.path = x.path!; if (m[i] !== null) x.info.mt = m[i]!; }); }
export class Links {
  private now = new Map<string, number | null>(); private busy = false;
  constructor(private E: Editor) { }
  private ids() { const d = this.E.d; return d ? [...used(d)].filter(id => local(d.assets[id]?.path)) : []; }
  /** Diske bakar; durum değiştiyse true. */
  async poll(): Promise<boolean> { if (this.busy) return false; const ids = this.ids(), paths = [...new Set(ids.map(i => this.E.d.assets[i].path!))]; if (!paths.length) return false; this.busy = true; try { const m = await disk.stat(paths); let ch = false; paths.forEach((p, i) => { if (this.now.get(p) !== m[i]) { this.now.set(p, m[i]); ch = true; } }); return ch; } finally { this.busy = false; } }
  state(a: AssetInfo | undefined, has: boolean): LinkState { if (!a || !has) return 'gone'; const m = local(a.path) ? this.now.get(a.path) : undefined; if (a.low) return typeof m === 'number' ? 'stale' : 'low'; if (m === undefined) return 'inside'; return m === null ? 'gone' : a.mt === undefined || m !== a.mt ? 'stale' : 'ok'; }
  stale(): string[] { const d = this.E.d; return this.ids().filter(id => this.state(d.assets[id], true) === 'stale'); }
  /** Görselleri diskteki dosyadan yeniler; yer ve boy korunur. at: kimlik → yeni yol. */
  async refresh(ids: string[], at: Record<string, string> = {}): Promise<{ done: number; bad: string[] }> {
    const got = new Map<string, { id: string; info: AssetInfo }>(), bad: string[] = []; for (const id of ids) { const a = this.E.d.assets[id], path = at[id] ?? a?.path; if (!a || !local(path)) continue; try { const [mt] = await disk.stat([path]), r = await bring(path.split(/[\\/]/).pop()!, await disk.read(path)), n = uid(); r.info.path = path; if (mt !== null) r.info.mt = mt; this.now.set(path, mt); this.E.s.bytes.set(n, r.data); got.set(id, { id: n, info: r.info }); } catch (e) { console.warn('link', path, e); bad.push(a.name); } }
    if (got.size) this.E.s.commit(swapAssets(this.E.d, got)); return { done: got.size, bad };
  }
  /** Klasörde (ve alt klasörlerinde) aynı adlı dosyaları arar. */
  async relink(dir: string): Promise<{ done: number; bad: string[] }> { const d = this.E.d, want = [...used(d)].filter(id => ['gone', 'low'].includes(this.state(d.assets[id], this.E.s.bytes.has(id)))), f = await disk.find(dir, [...new Set(want.map(id => d.assets[id].name))]), at: Record<string, string> = {}; for (const id of want) { const p = f[d.assets[id].name.toLowerCase()]; if (p) at[id] = p; } const r = await this.refresh(Object.keys(at), at); return { done: r.done, bad: want.filter(i => !at[i]).map(i => d.assets[i].name).concat(r.bad) }; }
}
/** Aynı oranlı yeni dosya sayfada aynı boyda kalır; oranı değiştiyse genişliği korunur, ortalanır. */
export function swapAssets(d: Doc, m: Map<string, { id: string; info: AssetInfo }>): Doc {
  const f = (i: Item): Item => { if (!isImg(i)) return i; const n = m.get(i.c.asset), o = n && d.assets[i.c.asset]; if (!n || !o) return i; const c: ImgC = i.c, kx = o.w / n.info.w, same = Math.abs(o.w / o.h / (n.info.w / n.info.h) - 1) < 0.01, ky = same ? o.h / n.info.h : kx, sy = c.sy * ky, cy = c.y + o.h * c.sy / 2; return { ...i, c: { ...c, asset: n.id, pg: Math.min(c.pg, n.info.pages), sx: c.sx * kx, sy, y: cy - n.info.h * sy / 2 } }; };
  const pg = <T extends { items: Item[] }>(p: T): T => p.items.some(i => isImg(i) && m.has(i.c.asset)) ? { ...p, items: p.items.map(f) } : p; return { ...d, assets: { ...d.assets, ...Object.fromEntries([...m.values()].map(n => [n.id, n.info])) }, pages: d.pages.map(pg), parents: d.parents.map(p => ({ ...p, pages: p.pages.map(pg) })) };
}
