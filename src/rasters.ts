// Tarayıcının açamadığı görsel dosyaları (TIFF, PSD) PNG'ye çevirir. PDF tabanlı .ai dosyaları PDF olarak alınır.
import * as UTIF from 'utif2';
import type { AssetInfo } from './types';
import { cmyk } from './colour';
import { extOf, IMG, inspect } from './media';

export const PICTURES = [...Object.keys(IMG), 'pdf', 'tif', 'tiff', 'psd', 'psb', 'ai'];
interface Pixels { w: number; h: number; rgba: Uint8ClampedArray; dpi: number }

/** Dosyayı yerleştirilecek hâle getirir: tarayıcının açabildiği veri ve bilgisi. */
export async function bring(name: string, data: Uint8Array): Promise<{ info: AssetInfo; data: Uint8Array }> {
  const ext = extOf(name);
  if (ext === 'ai') return { info: { ...await inspect(name + '.pdf', data), name }, data };
  if (!/^(tiff?|psd|psb)$/.test(ext)) return { info: await inspect(name, data), data };
  const png = await toPng(ext.startsWith('t') ? readTiff(data) : readPsd(data));
  return { info: { ...await inspect(name + '.png', png), name }, data: png };
}

function readTiff(data: Uint8Array): Pixels {
  const buf = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  const pages = UTIF.decode(buf), size = (p: UTIF.IFD) => ((p.t256 as number[])?.[0] ?? 0) * ((p.t257 as number[])?.[0] ?? 0);
  const page = [...pages].sort((a, b) => size(b) - size(a))[0];
  if (!page) throw new Error('tiff');
  UTIF.decodeImage(buf, page);
  const rgba = UTIF.toRGBA8(page), ratio = (page.t282 as (number | number[])[] | undefined)?.[0] ?? 0, res = Array.isArray(ratio) ? ratio[0] / (ratio[1] || 1) : ratio, unit = (page.t296 as number[])?.[0] ?? 2;
  return { w: page.width, h: page.height, rgba: new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength), dpi: unit === 3 ? res * 2.54 : unit === 2 ? res : 0 };
}

/** PSD'nin birleştirilmiş görüntüsü. Katmanlar okunmaz. */
export function readPsd(b: Uint8Array): Pixels {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (v.getUint32(0) !== 0x38425053) throw new Error('psd');
  const big = v.getUint16(4) === 2, channels = v.getUint16(12), h = v.getUint32(14), w = v.getUint32(18), depth = v.getUint16(22), mode = v.getUint16(24);
  if ((depth !== 8 && depth !== 16) || ![1, 2, 3, 4].includes(mode) || w * h > 2.6e8) throw new Error('psd');
  let o = 26;
  const palette = b.subarray(o + 4, o + 4 + v.getUint32(o));
  o += 4 + v.getUint32(o);
  // Çözünürlük: kaynak 1005
  let dpi = 0;
  const resEnd = o + 4 + v.getUint32(o);
  for (let r = o + 4; r + 12 <= resEnd;) {
    const id = v.getUint16(r + 4), nameLen = (b[r + 6] + 2) & ~1, size = v.getUint32(r + 6 + nameLen), at = r + 10 + nameLen;
    if (id === 1005) dpi = v.getUint32(at) / 65536;
    r = at + size + (size & 1);
  }
  o = resEnd;
  // Katman sayısı eksi ise ilk ek kanal saydamlıktır.
  const lm = big ? Number(v.getBigUint64(o)) : v.getUint32(o), head = big ? 8 : 4;
  const layerInfo = lm > head + 2 ? (big ? Number(v.getBigUint64(o + head)) : v.getUint32(o + head)) : 0;
  const seeThrough = layerInfo > 0 && v.getInt16(o + 2 * head) < 0;
  o += head + lm;
  const inks = ({ 1: 1, 2: 1, 3: 3, 4: 4 } as Record<number, number>)[mode], used = Math.min(channels, inks + (seeThrough ? 1 : 0));
  const comp = v.getUint16(o), step = depth / 8, row = w * step, planes: Uint8Array[] = [];
  o += 2;
  if (comp === 0) for (let c = 0; c < used; c++) {
    const src = b.subarray(o + c * row * h, o + (c + 1) * row * h);
    planes.push(step === 1 ? src : src.filter((_, i) => !(i & 1)));
  } else if (comp === 1) {
    const cell = big ? 4 : 2, len = (i: number) => big ? v.getUint32(o + i * 4) : v.getUint16(o + i * 2);
    let p = o + cell * h * channels;
    for (let c = 0; c < used; c++) {
      const out = new Uint8Array(w * h), line = new Uint8Array(row);
      for (let y = 0; y < h; y++) {
        const end = p + len(c * h + y);
        let x = 0;
        while (p < end && x < row) {
          const n = v.getInt8(p++);
          if (n >= 0) { line.set(b.subarray(p, p + Math.min(n + 1, row - x)), x); p += n + 1; x += n + 1; }
          else if (n > -128) { line.fill(b[p++], x, Math.min(row, x + 1 - n)); x += 1 - n; }
        }
        p = end;
        if (step === 1) out.set(line, y * w); else for (let i = 0; i < w; i++) out[y * w + i] = line[i * 2];
      }
      planes.push(out);
    }
  } else throw new Error('psd');
  const rgba = new Uint8ClampedArray(w * h * 4), alpha = seeThrough ? planes[inks] : undefined;
  for (let i = 0, q = 0; i < w * h; i++, q += 4) {
    const a = alpha ? alpha[i] : 255;
    let c: ArrayLike<number>;
    if (mode === 4) c = cmyk(1 - planes[0][i] / 255, 1 - planes[1][i] / 255, 1 - planes[2][i] / 255, 1 - planes[3][i] / 255);
    else if (mode === 3) c = [planes[0][i], planes[1][i], planes[2][i]];
    else if (mode === 2) { const k = planes[0][i]; c = [palette[k], palette[k + 256], palette[k + 512]]; }
    else c = [planes[0][i], planes[0][i], planes[0][i]];
    // Birleştirilmiş görüntü beyazla karışıktır; beyazı geri çıkar.
    for (let k = 0; k < 3; k++) rgba[q + k] = a && a < 255 ? (c[k] - 255 + a) * 255 / a : c[k];
    rgba[q + 3] = a;
  }
  return { w, h, rgba, dpi };
}

async function toPng(p: Pixels): Promise<Uint8Array> {
  const c = new OffscreenCanvas(p.w, p.h);
  c.getContext('2d')!.putImageData(new ImageData(p.rgba as Uint8ClampedArray<ArrayBuffer>, p.w, p.h), 0, 0);
  const png = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
  return p.dpi >= 20 && p.dpi <= 2400 ? withDpi(png, p.dpi) : png;
}
/** IHDR'den sonra pHYs parçası ekler. */
export function withDpi(png: Uint8Array, dpi: number): Uint8Array {
  const chunk = new Uint8Array(21), v = new DataView(chunk.buffer), ppm = Math.round(dpi / 0.0254);
  v.setUint32(0, 9); chunk.set([0x70, 0x48, 0x59, 0x73], 4); v.setUint32(8, ppm); v.setUint32(12, ppm); chunk[16] = 1; v.setUint32(17, crc(chunk.subarray(4, 17)));
  const out = new Uint8Array(png.length + 21);
  out.set(png.subarray(0, 33)); out.set(chunk, 33); out.set(png.subarray(33), 54);
  return out;
}
function crc(b: Uint8Array): number {
  let c = -1;
  for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? c >>> 1 ^ 0xEDB88320 : c >>> 1; }
  return (c ^ -1) >>> 0;
}
