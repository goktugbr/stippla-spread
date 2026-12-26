// PDF çıktısı: gerçek metin (alt küme yazı tipleri), CMYK renkler, vektör PDF yerleştirme, taşma payı ve kesim işaretleri.
import { PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFString, degrees } from 'pdf-lib';
import { zlibSync } from 'fflate';
import type { AssetInfo, Doc, Item } from './types';
import { isImg, isText, layout, spreadAt } from './doc';
import { isTable, parts } from './table';
import { arrows, dashOf, decor, lineOps, order, shapeOps, strokeIns, type Op } from './render';
import { itemMat, spreads } from './geom';
import { pdfInk } from './colour';
import type { Loaded } from './fonts';
import type { Seg } from './compose';
import { subset } from './subset';
import { renderPdf, svgBitmap } from './media';

export interface PdfOpts { pages: number[]; spreads: boolean; bleed: boolean; marks: boolean; dpi: number; quality: number; title: string; progress?: (k: number) => void }
const n = (v: number) => { const s = v.toFixed(4); return s.includes('.') ? s.replace(/\.?0+$/, '') : s; };
const ops = (o: Op[]) => o.map(s => s[0] === 'M' ? `${n(s[1])} ${n(s[2])} m` : s[0] === 'L' ? `${n(s[1])} ${n(s[2])} l` : s[0] === 'C' ? `${s.slice(1).map(v => n(v as number)).join(' ')} c` : 'h').join('\n');
const svgOps = (d: string): string => { const t = d.match(/[MLQCZ]|-?[\d.]+(?:e-?\d+)?/g) ?? [], o: string[] = []; let i = 0, x = 0, y = 0; while (i < t.length) { const c = t[i++], v = () => +t[i++]; if (c === 'M') { x = v(); y = v(); o.push(`${n(x)} ${n(y)} m`); } else if (c === 'L') { x = v(); y = v(); o.push(`${n(x)} ${n(y)} l`); } else if (c === 'Q') { const a = v(), b = v(), X = v(), Y = v(); o.push(`${n(x + (a - x) * 2 / 3)} ${n(y + (b - y) * 2 / 3)} ${n(X + (a - X) * 2 / 3)} ${n(Y + (b - Y) * 2 / 3)} ${n(X)} ${n(Y)} c`); x = X; y = Y; } else if (c === 'C') { const q = [v(), v(), v(), v(), v(), v()]; o.push(q.map(n).join(' ') + ' c'); x = q[4]; y = q[5]; } else if (c === 'Z') o.push('h'); } return o.join('\n'); };
interface FontUse { name: string; ref: PDFRef; f: Loaded; used: Map<number, string>; outline: boolean }

export async function exportPdf(d: Doc, assets: Map<string, Uint8Array>, o: PdfOpts): Promise<Uint8Array> {
  const pdf = await PDFDocument.create(), cx = pdf.context; pdf.setTitle(o.title); pdf.setProducer('Stippla Spread'); pdf.setCreator('Stippla Spread');
  const fonts = new Map<Loaded, FontUse>(), gs = new Map<string, [string, PDFRef]>(), xo = new Map<string, { name: string; ref: PDFRef; m: number[] }>(); let serial = 0;
  // Önce hangi harfin hangi yazı tipinde kullanıldığını topla: gömülemeyenler baştan bilinsin.
  const sheets = o.spreads ? spreads(d).map(s => ({ pages: s.pages, x: s.x })).filter(s => s.pages.some(p => o.pages.includes(p))) : o.pages.map(p => { const s = spreadAt(d, p); return { pages: [p], x: [s.x[s.pages.indexOf(p)]] }; });
  const all = sheets.map(s => { const S = spreadAt(d, s.pages[0]); return order(d, S.pages, S.x).filter(q => !q.it.hide); });
  const segs = (i: Item, via: number | null) => isText(i) ? layout(d, i.c.story, via).lines.filter(l => l.it === i.id) : [];
  for (const l of all) for (const q of l) for (const ln of segs(q.it, q.via)) for (const s of ln.segs) { let u = fonts.get(s.f); if (!u) fonts.set(s.f, u = { name: 'F' + ++serial, ref: cx.nextRef(), f: s.f, used: new Map(), outline: false }); for (const [i, j, t] of clusters(s)) { const parts = j - i === 1 ? [t] : [...t.normalize('NFD')]; for (let k = i; k < j; k++) { const g = s.gl[k * 3]; if (!u.used.get(g)) u.used.set(g, parts.length === j - i ? parts[k - i] : ''); } } }
  for (const u of fonts.values()) await embedFont(cx, u);
  // ---------- görseller ----------
  const need = new Map<string, number>(); // görselin en büyük kullanımındaki piksel/pt
  for (const l of all) for (const { it } of l) if (isImg(it)) { const k = `${it.c.asset}:${it.c.pg}`; need.set(k, Math.max(need.get(k) ?? 0, Math.max(Math.abs(it.c.sx), Math.abs(it.c.sy)))); }
  // Aynı anda üç görsel: sıkıştırma tarayıcının kendi iş parçacıklarında yürür, bellek yine sınırlı kalır.
  let done = 0; const left = [...need.keys()].map(k => [k, 'X' + ++serial] as const).reverse(), work = async () => { for (let q = left.pop(); q; q = left.pop()) { const [k, name] = q, sc = need.get(k)!, [id, pg] = [k.slice(0, k.lastIndexOf(':')), +k.slice(k.lastIndexOf(':') + 1)], a = d.assets[id], data = assets.get(id); if (a && data) { const r = await embedAsset(pdf, a, data, pg, sc, o); xo.set(k, { name, ...r }); } o.progress?.(++done / (need.size + 1)); } };
  await Promise.all([work(), work(), work()]);
  const state = (i: Item) => { const k = `${i.o}/${i.mul}`; let r = gs.get(k); if (!r) gs.set(k, r = ['G' + ++serial, cx.register(cx.obj({ Type: 'ExtGState', ca: i.o, CA: i.o, BM: i.mul ? 'Multiply' : 'Normal' }))]); return r[0]; };
  const B = o.bleed ? d.bleed : 0, M = o.marks ? 20 : 0, pad = B + M;
  sheets.forEach((s, si) => {
    const W = d.w * s.pages.length, x0 = Math.min(...s.x), page = pdf.addPage([W + 2 * pad, d.h + 2 * pad]), out: string[] = []; page.setTrimBox(pad, pad, W, d.h); page.setBleedBox(M, M, W + 2 * B, d.h + 2 * B); page.setRotation(degrees(0));
    out.push('q', `${n(M)} ${n(M)} ${n(W + 2 * B)} ${n(d.h + 2 * B)} re W n`, `1 0 0 -1 ${n(pad - x0)} ${n(pad + d.h)} cm`);
    for (const { it, dx, via } of all[si]) {
      const m = itemMat(it); out.push('q', `${m.map((v, k) => n(k === 4 ? v + dx : v)).join(' ')} cm`); if (it.o < 1 || it.mul) out.push(`/${state(it)} gs`);
      if (it.fill && it.shape !== 'line') out.push(pdfInk(d, it.fill, false), ops(shapeOps(it)), 'f*');
      if (isTable(it)) { const T = parts(d, it); for (const f of T.fills) out.push(pdfInk(d, f.ink, false), `${n(f.x)} ${n(f.y)} ${n(f.w)} ${n(f.h)} re f`); for (const r of T.rules) out.push(pdfInk(d, r.e.ink, true), `${n(r.e.w)} w ${r.e.dash === 'dot' ? 1 : 0} J [${dashOf({ dash: r.e.dash, sw: r.e.w }).map(n).join(' ')}] 0 d ${n(r.x0)} ${n(r.y0)} m ${n(r.x1)} ${n(r.y1)} l S`); }
      if (isImg(it)) { const x = xo.get(`${it.c.asset}:${it.c.pg}`), a = d.assets[it.c.asset]; if (x && a) { const C = it.c, w = a.w * C.sx, h = a.h * C.sy, r = C.rot * Math.PI / 180, c = Math.cos(r), z = Math.sin(r); out.push('q', ops(shapeOps(it)), 'W* n', `${n(c)} ${n(z)} ${n(-z)} ${n(c)} ${n(C.x + w / 2)} ${n(C.y + h / 2)} cm`, `${n(w)} 0 0 ${n(-h)} ${n(-w / 2)} ${n(h / 2)} cm`, `${x.m.map(v => String(+v.toFixed(8))).join(' ')} cm`, `/${x.name} Do`, 'Q'); } }
      for (const l of segs(it, via)) { for (const g of l.segs) { out.push(pdfInk(d, g.a.ink, false)); text(out, g, l.x, l.y, fonts.get(g.f)!); for (const [a, b, y, w] of decor(g)) out.push(`${n(l.x + a)} ${n(l.y + y - w / 2)} ${n(b - a)} ${n(w)} re f`); } if (l.rule) out.push(pdfInk(d, l.segs[0]?.a.ink ?? { s: 'black', t: 100 }, false), `${n(l.rule.x0)} ${n(l.rule.y - l.rule.w / 2)} ${n(l.rule.x1 - l.rule.x0)} ${n(l.rule.w)} re f`); }
      if (it.stroke && it.sw > 0) { out.push(pdfInk(d, it.stroke, true), `${n(it.sw)} w 4 M ${it.dash === 'dot' ? 1 : 0} J [${dashOf(it).map(n).join(' ')}] 0 d`, ops(it.shape === 'line' ? lineOps(it) : shapeOps(it, strokeIns(it))), 'S'); const A = arrows(it); if (A.length) out.push(pdfInk(d, it.stroke, false), ...A.map(a => ops(a) + '\nf')); }
      out.push('Q');
    }
    out.push('Q'); if (o.marks) marks(out, pad, B, W, d.h, s.pages.map((_, j) => pad + j * d.w));
    page.node.set(PDFName.of('Contents'), cx.register(cx.flateStream(out.join('\n'))));
    const res = { Font: Object.fromEntries([...fonts.values()].filter(u => !u.outline).map(u => [u.name, u.ref])), XObject: Object.fromEntries([...xo.values()].map(x => [x.name, x.ref])), ExtGState: Object.fromEntries([...gs.values()]) }; page.node.set(PDFName.of('Resources'), cx.obj(res));
  });
  o.progress?.(1); return pdf.save({ useObjectStreams: true });
}
function text(out: string[], s: Seg, X: number, Y: number, u: FontUse) {
  const size = s.k * s.f.upem, sx = s.a.sx / 100;
  if (u.outline) { for (let k = 0; k < s.gl.length; k += 3) { const p = svgOps(s.f.svg(s.gl[k])); if (p) out.push('q', `${n(s.k * sx)} 0 0 ${n(-s.k)} ${n(X + s.gl[k + 1])} ${n(Y - s.gl[k + 2] - s.dy)} cm`, p, 'f', 'Q'); } return; }
  const run = (i: number, end: number) => { while (i < end) { const y0 = s.gl[i + 2], x0 = s.gl[i + 1]; let pen = x0, hexs = '', tj = ''; while (i < end && s.gl[i + 2] === y0) { const d = (s.gl[i + 1] - pen) / (size * sx) * 1000; if (Math.abs(d) > 0.5) { if (hexs) tj += `<${hexs}>`; hexs = ''; tj += n(-d); pen = s.gl[i + 1]; } hexs += h4(s.gl[i]); pen += width(s.f, s.gl[i]) / 1000 * size * sx; i += 3; } if (hexs) tj += `<${hexs}>`; out.push(`${n(sx)} 0 0 -1 ${n(X + x0)} ${n(Y - y0 - s.dy)} Tm [${tj}] TJ`); } };
  // Parçalardan kurulan harf (u + ¨) ya da birden çok karaktere denk gelen işaret: kopyalama ve arama için asıl metni yanına yaz.
  let from = 0; out.push('BT', `/${u.name} ${n(size)} Tf`);
  for (const [i, j, t] of clusters(s)) if (t && (j - i > 1 || u.used.get(s.gl[i * 3]) !== t)) { run(from * 3, i * 3); out.push(`/Span << /ActualText < feff${utf16(t)} > >> BDC`); run(i * 3, j * 3); out.push('EMC'); from = j; }
  run(from * 3, s.gl.length); out.push('ET');
}
const h4 = (v: number) => v.toString(16).padStart(4, '0'), utf16 = (t: string) => Array.from({ length: t.length }, (_, i) => h4(t.charCodeAt(i))).join('');
/** Aynı karaktere ait işaretler: [ilk, son + 1, metin]. */
function clusters(s: Seg): [number, number, string][] { const r: [number, number, string][] = []; for (let k = 0; k < s.tx.length; k++) if (s.tx[k] || !r.length) r.push([k, k + 1, s.tx[k]]); else r[r.length - 1][1] = k + 1; return r; }
const width = (f: Loaded, g: number) => Math.round(f.adv(g) / f.upem * 1000);
async function embedFont(cx: PDFDocument['context'], u: FontUse) {
  const { f } = u, S = f.info.embed ? await subset(f.data, f.info.index, u.used.keys(), f.info.coords).catch(() => null) : null; if (!S) { u.outline = true; return; }
  const k = 1000 / f.upem, tagN = Array.from({ length: 6 }, (_, i) => String.fromCharCode(65 + (u.ref.objectNumber * 7919 + i * 31 + f.info.weight) % (26 - i))).join(''), base = `${tagN}+${`${f.info.family}-${f.info.style}`.normalize('NFKD').replace(/[^A-Za-z0-9-]/g, '')}`;
  const file = cx.register(S.kind === 'ttf' ? cx.flateStream(S.data, { Length1: S.data.length }) : cx.flateStream(S.data, { Subtype: 'CIDFontType0C' }));
  const desc = cx.register(cx.obj({ Type: 'FontDescriptor', FontName: base, Flags: 4, FontBBox: [-1000, Math.round(-f.desc * k * 1.5), 3000, Math.round(f.asc * k * 1.5)], ItalicAngle: f.info.italic ? -12 : 0, Ascent: Math.round(f.asc * k), Descent: Math.round(-f.desc * k), CapHeight: Math.round(f.cap * k), StemV: 80, [S.kind === 'ttf' ? 'FontFile2' : 'FontFile3']: file }));
  const ids = [...u.used.keys()].sort((a, b) => a - b), W = cx.obj([]); for (const g of ids) { W.push(PDFNumber.of(g)); W.push(cx.obj([width(f, g)])); }
  const cid = cx.register(cx.obj({ Type: 'Font', Subtype: S.kind === 'ttf' ? 'CIDFontType2' : 'CIDFontType0', BaseFont: base, CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Identity'), Supplement: 0 }, FontDescriptor: desc, DW: 0, W, ...(S.kind === 'ttf' ? { CIDToGIDMap: 'Identity' } : {}) }));
  const rows = ids.filter(g => u.used.get(g)).map(g => `<${h4(g)}> <${utf16(u.used.get(g)!)}>`), blocks: string[] = []; for (let i = 0; i < rows.length; i += 100) { const b = rows.slice(i, i + 100); blocks.push(`${b.length} beginbfchar\n${b.join('\n')}\nendbfchar`); }
  const uni = cx.register(cx.flateStream(`/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <0000> <ffff> endcodespacerange\n${blocks.join('\n')}\nendcmap CMapName currentdict /CMap defineresource pop end end`));
  cx.assign(u.ref, cx.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: base, Encoding: 'Identity-H', DescendantFonts: [cid], ToUnicode: uni }));
}
// ---------- görsel gömme: m birim kareyi (0-1, y yukarı) doldurur ----------
async function embedAsset(pdf: PDFDocument, a: AssetInfo, data: Uint8Array, pg: number, sc: number, o: PdfOpts): Promise<{ ref: PDFRef; m: number[] }> {
  if (a.mime === 'application/pdf') {
    try {
      const src = await PDFDocument.load(data, { updateMetadata: false }), p = src.getPage(pg - 1), b = p.getCropBox(), r = ((p.getRotation().angle % 360) + 360) % 360, e = await pdf.embedPage(p, { left: b.x, bottom: b.y, right: b.x + b.width, top: b.y + b.height }), w = 1 / b.width, h = 1 / b.height;
      return { ref: e.ref, m: r === 90 ? [0, -w, h, 0, 0, 1] : r === 180 ? [-w, 0, 0, -h, 1, 1] : r === 270 ? [0, w, -h, 0, 1, 0] : [w, 0, 0, h, 0, 0] };
    } catch (e) { console.warn('pdf, görsel olarak', a.name, e); const c = await renderPdf(data, pg, Math.min((o.dpi || 300) / 72 * sc, 9000 / Math.max(a.w, a.h))); return { ref: await raster(pdf, c, o.quality), m: [1, 0, 0, 1, 0, 0] }; }
  }
  const I = [1, 0, 0, 1, 0, 0]; if (a.mime === 'image/svg+xml') { const b = await svgBitmap(data, Math.min(8000, Math.max(a.w, a.h) * sc * (o.dpi || 300) / 72)), c = canvas(b, b.width, b.height); return { ref: await raster(pdf, c, o.quality), m: I }; }
  const ppi = a.px / (a.w * sc) * 72, k = o.dpi && ppi > o.dpi * 1.15 ? o.dpi / ppi : 1; const J = a.mime === 'image/jpeg' ? jpegInfo(data) : null;
  if (J && k === 1 && J.orient === 1) { const cs = J.icc ? pdf.context.obj(['ICCBased', pdf.context.register(pdf.context.flateStream(J.icc, { N: J.n }))]) : J.n === 1 ? 'DeviceGray' : J.n === 4 ? 'DeviceCMYK' : 'DeviceRGB'; return { ref: pdf.context.register(PDFRawStream.of(pdf.context.obj({ Type: 'XObject', Subtype: 'Image', Width: J.w, Height: J.h, BitsPerComponent: 8, ColorSpace: cs, Filter: 'DCTDecode', Interpolate: true, ...(J.n === 4 && J.adobe ? { Decode: [1, 0, 1, 0, 1, 0, 1, 0] } : {}) }), data)), m: I }; }
  const w = Math.max(1, Math.round(a.px * k)), h = Math.max(1, Math.round(a.py * k)), bm = await createImageBitmap(new Blob([data as BlobPart], { type: a.mime }), { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' }), c = canvas(bm, w, h); bm.close(); if (J) return { ref: dct(pdf, await jpeg(c, o.quality), w, h), m: I }; return { ref: await raster(pdf, c, o.quality), m: I };
}
const canvas = (s: CanvasImageSource, w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d', { willReadFrequently: true })!.drawImage(s, 0, 0, w, h); return c; };
const deflate = async (b: Uint8Array) => new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
const jpeg = async (c: HTMLCanvasElement, q: number) => new Uint8Array(await (await new Promise<Blob>((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('jpeg')), 'image/jpeg', q))).arrayBuffer());
const dct = (pdf: PDFDocument, j: Uint8Array, w: number, h: number, mask?: PDFRef) => pdf.context.register(PDFRawStream.of(pdf.context.obj({ Type: 'XObject', Subtype: 'Image', Width: w, Height: h, BitsPerComponent: 8, ColorSpace: 'DeviceRGB', Filter: 'DCTDecode', Interpolate: true, ...(mask ? { SMask: mask } : {}) }), j));
/** Çizim gibi iyi sıkışan görseller kayıpsız, fotoğraflar JPEG; saydamlık ayrı maske. */
async function raster(pdf: PDFDocument, c: HTMLCanvasElement, q: number): Promise<PDFRef> {
  const g = c.getContext('2d')!, im = g.getImageData(0, 0, c.width, c.height), N = im.width * im.height, px = im.data, rgb = new Uint8Array(N * 3), al = new Uint8Array(N); let clear = false; for (let i = 0; i < N; i++) { const A = px[i * 4 + 3]; al[i] = A; if (A < 255) clear = true; rgb[i * 3] = A ? px[i * 4] : 255; rgb[i * 3 + 1] = A ? px[i * 4 + 1] : 255; rgb[i * 3 + 2] = A ? px[i * 4 + 2] : 255; }
  const cx = pdf.context, d = { Type: 'XObject', Subtype: 'Image', Width: im.width, Height: im.height, BitsPerComponent: 8, Filter: 'FlateDecode' }, mask = clear ? cx.register(PDFRawStream.of(cx.obj({ ...d, ColorSpace: 'DeviceGray' }), await deflate(al))) : undefined;
  if (!clear || N < 4e6) { const probe = zlibSync(rgb.subarray(0, Math.min(rgb.length, 3e6)), { level: 3 }); if (probe.length < Math.min(rgb.length, 3e6) * 0.12 || N < 40000) return cx.register(PDFRawStream.of(cx.obj({ ...d, ColorSpace: 'DeviceRGB', ...(mask ? { SMask: mask } : {}) }), await deflate(rgb))); }
  // Yarı saydam kenarlar JPEG'de kararmasın: renkler opak yazılır, saydamlık maskeden gelir.
  if (clear) { for (let i = 0; i < N; i++) { if (!al[i]) px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = 255; px[i * 4 + 3] = 255; } g.putImageData(im, 0, 0); }
  return dct(pdf, await jpeg(c, q), im.width, im.height, mask);
}
export function jpegInfo(b: Uint8Array): { w: number; h: number; n: number; adobe: boolean; orient: number; icc: Uint8Array | null } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); let o = 2, r: { w: number; h: number; n: number } | null = null, adobe = false, orient = 1; const icc: [number, Uint8Array][] = [], str = (a: number, l: number) => String.fromCharCode(...b.subarray(a, a + l));
  try { while (o < b.length && b[o] === 0xFF) { const m = b[o + 1]; if (m === 0xFF) { o++; continue; } if (m === 0xDA) break; const L = v.getUint16(o + 2); if (m >= 0xC0 && m <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(m)) { if (b[o + 4] !== 8) return null; r = { h: v.getUint16(o + 5), w: v.getUint16(o + 7), n: b[o + 9] }; } if (m === 0xEE && str(o + 4, 5) === 'Adobe') adobe = true; if (m === 0xE2 && str(o + 4, 11) === 'ICC_PROFILE') icc.push([b[o + 16], b.slice(o + 18, o + 2 + L)]); if (m === 0xE1 && str(o + 4, 4) === 'Exif') { const s = o + 10, le = b[s] === 0x49, d = s + v.getUint32(s + 4, le), c = v.getUint16(d, le); for (let i = 0; i < c; i++) if (v.getUint16(d + 2 + i * 12, le) === 0x112) orient = v.getUint16(d + 10 + i * 12, le); } o += 2 + L; } } catch { return null; }
  if (!r) return null; icc.sort((a, c) => a[0] - c[0]); const all = icc.length ? new Uint8Array(icc.reduce((s, x) => s + x[1].length, 0)) : null; if (all) { let p = 0; for (const [, x] of icc) { all.set(x, p); p += x.length; } const sp = String.fromCharCode(...all.subarray(16, 20)); if ({ 'RGB ': 3, 'GRAY': 1, 'CMYK': 4 }[sp] !== r.n) return { ...r, adobe, orient, icc: null }; } return { ...r, adobe, orient, icc: all };
}
function marks(out: string[], pad: number, B: number, W: number, H: number, cuts: number[]) {
  const g = Math.max(B, 3) + 2, e = pad - 2, xs = [...cuts, pad + W], ys = [pad, pad + H], T = pad + H; out.push('q', '0 0 0 1 K 0.25 w [] 0 d'); // çizgiler taşma payının dışında başlar
  for (const x of xs) out.push(`${n(x)} ${n(pad - g)} m ${n(x)} ${n(pad - e)} l S`, `${n(x)} ${n(T + g)} m ${n(x)} ${n(T + e)} l S`); for (const y of ys) out.push(`${n(pad - g)} ${n(y)} m ${n(pad - e)} ${n(y)} l S`, `${n(pad + W + g)} ${n(y)} m ${n(pad + W + e)} ${n(y)} l S`); out.push('Q');
}
