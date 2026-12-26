// Yazı tipleri: HarfBuzz ile biçimlendirme, harf çizgileri ve kayıt.
import * as hb from 'harfbuzzjs';
export interface FaceInfo { family: string; style: string; weight: number; italic: boolean; path: string; index: number; coords?: Record<string, number>; embed: boolean }
export class Loaded {
  upem: number; asc: number; desc: number; cap: number; xh: number; private strs = new Map<number, string>(); private paths = new Map<number, Path2D>(); private known = new Map<number, number>(); feats: Set<string>; ul: [number, number]; so: [number, number];
  constructor(public info: FaceInfo, public data: Uint8Array, public face: hb.Face, public font: hb.Font) {
    this.upem = face.upem; font.setScale(this.upem, this.upem); if (info.coords) font.setVariations(Object.entries(info.coords).map(([k, v]) => new hb.Variation(k, v)));
    const e = font.hExtents(); this.asc = e.ascender || this.upem * 0.9; this.desc = Math.abs(e.descender) || this.upem * 0.2; if (this.asc + this.desc > this.upem * 1.7) { const k = this.upem * 1.7 / (this.asc + this.desc); this.asc *= k; this.desc *= k; }
    const m = (t: number, d: number) => font.getMetricPosition(t as never) || d; this.cap = m(hb.MetricsTag.CAP_HEIGHT, this.upem * 0.7); this.xh = m(hb.MetricsTag.X_HEIGHT, this.upem * 0.5); this.ul = [m(hb.MetricsTag.UNDERLINE_OFFSET, -this.upem * 0.1), m(hb.MetricsTag.UNDERLINE_SIZE, this.upem * 0.05)]; this.so = [m(hb.MetricsTag.STRIKEOUT_OFFSET, this.xh * 0.55), m(hb.MetricsTag.STRIKEOUT_SIZE, this.upem * 0.05)];
    this.feats = new Set(face.getTableFeatureTags('GSUB'));
  }
  gid(cp: number) { let g = this.known.get(cp); if (g === undefined) this.known.set(cp, g = this.font.nominalGlyph(cp) ?? 0); return g; }
  adv(g: number) { return this.font.glyphHAdvance(g); }
  /** Harf çizgisi, yazı tipi biriminde ve y yukarı. */
  svg(g: number) { let s = this.strs.get(g); if (s === undefined) this.strs.set(g, s = this.font.glyphToPath(g)); return s; }
  path(g: number) { let p = this.paths.get(g); if (!p) this.paths.set(g, p = new Path2D(this.svg(g))); return p; }
}
export interface G { g: number; c: number; adv: number; dx: number; dy: number }
let buf: hb.Buffer | null = null;
export function shape(f: Loaded, text: string, lang: string, feats: Record<string, number>): G[] {
  const b = buf ??= new hb.Buffer(); b.reset(); b.addText(text); b.setLanguage(lang); b.guessSegmentProperties(); b.setLanguage(lang); b.setDirection(hb.Direction.LTR); hb.shape(f.font, b, Object.entries(feats).map(([k, v]) => new hb.Feature(k, v)));
  const p = b.getGlyphPositions(); return b.getGlyphInfos().map((x, i) => ({ g: x.codepoint, c: x.cluster, adv: p[i].xAdvance, dx: p[i].xOffset, dy: p[i].yOffset }));
}
const key = (f: string, s: string) => `${f}\n${s}`.toLowerCase();
export const FALLBACK = 'Inter';
export class Registry {
  faces: FaceInfo[] = []; private byKey = new Map<string, FaceInfo>(); private fams = new Map<string, FaceInfo[]>(); private loaded = new Map<string, Loaded>(); private blobs = new Map<string, Promise<Uint8Array>>(); private pending = new Set<string>(); private failed = new Set<string>();
  epoch = 0; onload: () => void = () => { }; fetch: (i: FaceInfo) => Promise<Uint8Array> = async i => new Uint8Array(await (await fetch(i.path)).arrayBuffer()); private wait: (() => void)[] = [];
  add(l: FaceInfo[]) { for (const i of l) { const k = key(i.family, i.style); if (this.byKey.has(k)) continue; this.byKey.set(k, i); this.faces.push(i); const f = i.family.toLowerCase(), a = this.fams.get(f); a ? a.push(i) : this.fams.set(f, [i]); } this.epoch++; }
  put(i: FaceInfo, data: Uint8Array) { this.add([i]); this.make(this.byKey.get(key(i.family, i.style))!, data); }
  families() { return [...new Set(this.faces.map(f => f.family))].sort((a, b) => a.localeCompare(b)); }
  styles(family: string) { return [...this.fams.get(family.toLowerCase()) ?? []].sort((a, b) => a.weight - b.weight || +a.italic - +b.italic).map(f => f.style); }
  has(family: string, style?: string) { return style === undefined ? this.fams.has(family.toLowerCase()) : this.byKey.has(key(family, style)); }
  info(family: string, style: string): FaceInfo | undefined { const e = this.byKey.get(key(family, style)); if (e) return e; const l = this.fams.get(family.toLowerCase()); if (!l) return; const w = weightOf(style), it = /ital|obliq/i.test(style); return [...l].sort((a, b) => Math.abs(a.weight - w) + (a.italic === it ? 0 : 1000) - Math.abs(b.weight - w) - (b.italic === it ? 0 : 1000))[0]; }
  /** Kalın/italik eşini bulur; yoksa null. */
  toggled(family: string, style: string, what: 'bold' | 'italic'): string | null { const c = this.info(family, style); if (!c) return null; const want = what === 'bold' ? { w: c.weight >= 600 ? 400 : 700, it: c.italic } : { w: c.weight, it: !c.italic }; const l = (this.fams.get(family.toLowerCase()) ?? []).filter(f => f.italic === want.it && (what === 'italic' || (want.w >= 600) === (f.weight >= 600))); return l.sort((a, b) => Math.abs(a.weight - want.w) - Math.abs(b.weight - want.w))[0]?.style ?? null; }
  private make(i: FaceInfo, data: Uint8Array) { const face = new hb.Face(new hb.Blob(data), i.index), L = new Loaded(i, data, face, new hb.Font(face)); this.loaded.set(key(i.family, i.style), L); this.epoch++; return L; }
  /** Yüklüyse yazı tipini verir; değilse yüklemeyi başlatır ve yedeğini verir. */
  get(family: string, style: string): Loaded { const i = this.info(family, style); if (i) { const k = key(i.family, i.style), l = this.loaded.get(k); if (l) return l; void this.load(i); } else for (const f of [...STAND_IN.find(([r]) => r.test(family))?.[1] ?? [], FALLBACK]) { const j = this.info(f, style), l = j && this.loaded.get(key(j.family, j.style)); if (l) return l; if (j) { void this.load(j); break; } } return this.fallback(); }
  private fallback(): Loaded { return this.loaded.get(key(FALLBACK, 'Regular')) ?? this.loaded.values().next().value!; }
  private async load(i: FaceInfo) {
    const k = key(i.family, i.style); if (this.pending.has(k) || this.failed.has(k)) return; this.pending.add(k);
    try { let b = this.blobs.get(i.path); if (!b) { b = this.fetch(i); this.blobs.set(i.path, b); } this.make(i, await b); } catch (e) { console.warn('font', i.path, e); this.failed.add(k); this.epoch++; } this.pending.delete(k); this.onload(); if (!this.pending.size) { this.wait.forEach(f => f()); this.wait = []; }
  }
  settled(): Promise<void> { return this.pending.size ? new Promise(r => this.wait.push(r)) : Promise.resolve(); }
  /** Harfi içeren ilk yedek. */
  covering(cp: number, L: Loaded): Loaded { if (L.gid(cp)) return L; for (const [f, s] of [[FALLBACK, 'Regular'], ['Segoe UI', 'Regular'], ['Segoe UI Symbol', 'Regular'], ['Cambria Math', 'Regular'], ['Yu Gothic', 'Regular']]) { if (!this.has(f)) continue; const x = this.get(f, s); if (x.gid(cp)) return x; } return L; }
}
const NAMES: [RegExp, number][] = [[/thin|hairline/i, 100], [/extra ?light|ultra ?light/i, 200], [/light/i, 300], [/semi ?bold|demi/i, 600], [/extra ?bold|ultra ?bold/i, 800], [/bold/i, 700], [/black|heavy/i, 900], [/medium/i, 500]];
export const weightOf = (s: string) => NAMES.find(([r]) => r.test(s))?.[1] ?? 400;
/** Bilgisayarda olmayan yazı tipinin yerine, genişliği en yakın olan. */
const STAND_IN: [RegExp, string[]][] = [[/nimbus sans|helvetica|univers|myriad|liberation sans/i, ['Arial']], [/futura|avenir|century gothic/i, ['Jost', 'Century Gothic']], [/minion|garamond|times|nimbus roman/i, ['Times New Roman', 'Source Serif 4']]];
export const fonts = new Registry();
