// Görsel ve PDF yerleştirmeleri. Ekranda küçük kopya kullanılır; yakınlaşınca tam boyuta geçilir.
import * as pdfjs from 'pdfjs-dist';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { AssetInfo } from './types';
pdfjs.GlobalWorkerOptions.workerSrc = worker;
export const IMG: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml' };
export const extOf = (n: string) => n.split('.').pop()!.toLowerCase();
const pdfs = new WeakMap<Uint8Array, Promise<pdfjs.PDFDocumentProxy>>();
export const pdfDoc = (d: Uint8Array) => { let p = pdfs.get(d); if (!p) pdfs.set(d, p = pdfjs.getDocument({ data: d.slice(), cMapUrl: 'pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: 'pdfjs/standard_fonts/', wasmUrl: 'pdfjs/wasm/', iccUrl: 'pdfjs/iccs/' }).promise); return p; };
/** Çözünürlük bilgisi: JPEG JFIF/EXIF, PNG pHYs. Yoksa 0. */
export function dpiOf(b: Uint8Array): number {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); try {
    if (b[0] === 0x89) { let o = 8; while (o < b.length) { const n = v.getUint32(o), t = String.fromCharCode(...b.subarray(o + 4, o + 8)); if (t === 'pHYs') return b[o + 16] === 1 ? v.getUint32(o + 8) * 0.0254 : 0; if (t === 'IDAT') return 0; o += 12 + n; } }
    if (b[0] === 0xFF && b[1] === 0xD8) { let o = 2, r = 0; while (o < b.length && b[o] === 0xFF && b[o + 1] !== 0xDA) { const n = v.getUint16(o + 2); if (b[o + 1] === 0xE0 && b[o + 4] === 0x4A) { const u = b[o + 11], x = v.getUint16(o + 12); r = u === 1 ? x : u === 2 ? x * 2.54 : 0; } if (b[o + 1] === 0xE1 && b[o + 4] === 0x45) { const s = o + 10, le = b[s] === 0x49, ifd = s + v.getUint32(s + 4, le), c = v.getUint16(ifd, le); let x = 0, u = 2; for (let i = 0; i < c; i++) { const e = ifd + 2 + i * 12, t = v.getUint16(e, le); if (t === 0x11A) { const q = s + v.getUint32(e + 8, le); x = v.getUint32(q, le) / (v.getUint32(q + 4, le) || 1); } if (t === 0x128) u = v.getUint16(e + 8, le); } if (x) return u === 3 ? x * 2.54 : x; } o += 2 + n; } return r; }
  } catch { /* bozuk başlık */ } return 0;
}
async function svgBitmap(data: Uint8Array, max: number): Promise<ImageBitmap> { const u = URL.createObjectURL(new Blob([data as BlobPart], { type: 'image/svg+xml' })), im = new Image(); im.src = u; await im.decode(); const w = im.naturalWidth || 600, h = im.naturalHeight || 400, k = max / Math.max(w, h), c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k); c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u); return createImageBitmap(c); }
export async function inspect(name: string, data: Uint8Array): Promise<AssetInfo> {
  const x = extOf(name); if (x === 'pdf') { const d = await pdfDoc(data), v = (await d.getPage(1)).getViewport({ scale: 1 }); return { name, mime: 'application/pdf', w: v.width, h: v.height, px: 0, py: 0, pages: d.numPages }; }
  const mime = IMG[x]; if (!mime) throw new Error('format'); if (x === 'svg') { const u = URL.createObjectURL(new Blob([data as BlobPart], { type: mime })), im = new Image(); im.src = u; try { await im.decode(); } finally { URL.revokeObjectURL(u); } return { name, mime, w: (im.naturalWidth || 600) * 0.75, h: (im.naturalHeight || 400) * 0.75, px: 0, py: 0, pages: 1 }; }
  const b = await createImageBitmap(new Blob([data as BlobPart], { type: mime })), dpi = dpiOf(data) || 72, k = 72 / (dpi < 20 || dpi > 2400 ? 72 : dpi), r = { name, mime, w: b.width * k, h: b.height * k, px: b.width, py: b.height, pages: 1 }; b.close(); return r;
}
export const pageSize = async (data: Uint8Array, n: number): Promise<[number, number]> => { const v = (await (await pdfDoc(data)).getPage(n)).getViewport({ scale: 1 }); return [v.width, v.height]; };
export async function renderPdf(data: Uint8Array, pg: number, scale: number): Promise<HTMLCanvasElement> { const p = await (await pdfDoc(data)).getPage(pg), v = p.getViewport({ scale }), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(v.width)); c.height = Math.max(1, Math.round(v.height)); await p.render({ canvas: null, canvasContext: c.getContext('2d')!, viewport: v, background: 'rgba(0,0,0,0)' }).promise; return c; }
interface Slot { have: { src: CanvasImageSource & { width: number; height: number }; px: number } | null; want: number; busy: boolean; used: number }
const SMALL = 1600, FULL_MAX = 6000;
export class Media {
  private slots = new Map<string, Slot>(); private n = 0; constructor(private bytes: (id: string) => { data: Uint8Array; info: AssetInfo } | null, private onload: () => void) { }
  clear() { this.slots.clear(); }
  get pending() { for (const s of this.slots.values()) if (s.busy) return true; return false; }
  /** Uygun boyutta görsel; daha iyisi gerekiyorsa arka planda hazırlar. */
  get = (id: string, pg: number, pxPerPt: number): { src: CanvasImageSource; w: number; h: number } | null => {
    const a = this.bytes(id); if (!a) return null; const k = `${id}:${pg}`; let s = this.slots.get(k); if (!s) this.slots.set(k, s = { have: null, want: 0, busy: false, used: 0 }); s.used = ++this.n;
    const vec = !a.info.px, long = Math.max(a.info.w, a.info.h), nat = Math.max(a.info.px, a.info.py), need = long * pxPerPt; const want = vec ? Math.min(FULL_MAX, Math.max(400, 2 ** Math.ceil(Math.log2(need * 1.05)))) : need <= SMALL ? Math.min(SMALL, nat) : Math.min(nat, need <= SMALL * 2 ? SMALL * 2 : 12000);
    if (!s.busy && (!s.have || want > s.have.px * 1.01)) { s.busy = true; void this.make(a, pg, want).then(src => { s!.have = { src, px: want }; s!.busy = false; this.trim(); this.onload(); }, e => { console.warn('image', a.info.name, e); s!.busy = false; s!.have ??= { src: document.createElement('canvas'), px: 1e9 }; }); }
    return s.have ? { src: s.have.src, w: s.have.src.width, h: s.have.src.height } : null;
  };
  private async make(a: { data: Uint8Array; info: AssetInfo }, pg: number, px: number) { if (a.info.mime === 'application/pdf') { const [w, h] = await pageSize(a.data, pg); return renderPdf(a.data, pg, px / Math.max(w, h)); } if (a.info.mime === 'image/svg+xml') return svgBitmap(a.data, px); const b = new Blob([a.data as BlobPart], { type: a.info.mime }), wide = a.info.px >= a.info.py; return px >= Math.max(a.info.px, a.info.py) ? createImageBitmap(b) : createImageBitmap(b, { ...(wide ? { resizeWidth: px } : { resizeHeight: px }), resizeQuality: 'high' }); }
  /** Büyük kopyalar için yaklaşık 700 MB sınır. */
  private trim() { const sz = (s: Slot) => s.have ? s.have.src.width * s.have.src.height * 4 : 0; let sum = 0; for (const s of this.slots.values()) sum += sz(s); if (sum < 7e8) return; for (const [k, s] of [...this.slots].filter(([, s]) => s.have && !s.busy && s.have.px > SMALL).sort((a, b) => a[1].used - b[1].used)) { if (sum < 5e8 || s.used > this.n - 40) break; sum -= sz(s); this.slots.delete(k); } }
}
export { svgBitmap };
