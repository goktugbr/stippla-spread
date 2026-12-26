// PDF'e yalnız kullanılan harfler girsin: harfbuzz-subset (wasm).
import url from 'harfbuzzjs/dist/harfbuzz-subset.wasm?url';
type X = Record<string, (...a: number[]) => number> & { memory: WebAssembly.Memory };
let mod: Promise<X> | null = null;
const load = () => mod ??= (async () => { const i = await WebAssembly.instantiate(await (await fetch(url)).arrayBuffer(), {}); const x = i.instance.exports as unknown as X; x._initialize?.(); return x; })();
export interface Font2 { kind: 'ttf' | 'cff'; data: Uint8Array }
const tag = (s: string) => ((s.charCodeAt(0) << 24) | (s.charCodeAt(1) << 16) | (s.charCodeAt(2) << 8) | s.charCodeAt(3)) >>> 0;
/** Harf numaraları korunur. Gömülemeyecek türler için null döner (çağıran harfleri çizgiye çevirir). */
export async function subset(data: Uint8Array, index: number, gids: Iterable<number>, coords?: Record<string, number>): Promise<Font2 | null> {
  const x = await load(), p = x.malloc(data.length); new Uint8Array(x.memory.buffer).set(data, p); const blob = x.hb_blob_create(p, data.length, 2, 0, 0), face = x.hb_face_create(blob, index), inp = x.hb_subset_input_create_or_fail(); x.hb_blob_destroy(blob);
  try {
    const gs = x.hb_subset_input_glyph_set(inp); for (const g of gids) x.hb_set_add(gs, g); x.hb_subset_input_set_flags(inp, 0x1 | 0x2 | 0x40 | 0x200); const drop = x.hb_subset_input_set(inp, 3); for (const t of ['GSUB', 'GPOS', 'GDEF', 'kern', 'morx', 'DSIG', 'name', 'STAT', 'meta', 'SVG ', 'COLR', 'CPAL', 'CBDT', 'CBLC', 'sbix']) x.hb_set_add(drop, tag(t));
    if (coords) for (const [t, v] of Object.entries(coords)) x.hb_subset_input_pin_axis_location(inp, face, tag(t), v);
    const out = x.hb_subset_or_fail(face, inp); if (!out) return null; const b = x.hb_face_reference_blob(out), n = x.hb_blob_get_length(b), q = x.hb_blob_get_data(b, 0), bytes = new Uint8Array(x.memory.buffer).slice(q, q + n); x.hb_blob_destroy(b); x.hb_face_destroy(out);
    const cff = table(bytes, 'CFF '); if (cff) return cidKeyed(cff) ? null : { kind: 'cff', data: cff }; return table(bytes, 'glyf') ? { kind: 'ttf', data: bytes } : null;
  } finally { x.hb_subset_input_destroy(inp); x.hb_face_destroy(face); x.free(p); }
}
export function table(b: Uint8Array, name: string): Uint8Array | null { const v = new DataView(b.buffer, b.byteOffset, b.byteLength), n = v.getUint16(4); for (let i = 0; i < n; i++) { const o = 12 + i * 16; if (String.fromCharCode(...b.subarray(o, o + 4)) === name) return b.slice(v.getUint32(o + 8), v.getUint32(o + 8) + v.getUint32(o + 12)); } return null; }
/** CFF'nin üst sözlüğünde ROS işleci (12 30) varsa numaralar harf numarası değildir. */
function cidKeyed(c: Uint8Array): boolean {
  const idx = (o: number): [number, number, number] => { const n = (c[o] << 8) | c[o + 1]; if (!n) return [o + 2, 0, 0]; const z = c[o + 2], off = (k: number) => { let v = 0; for (let j = 0; j < z; j++) v = (v << 8) | c[o + 3 + k * z + j]; return v; }, d = o + 2 + (n + 1) * z; return [d + off(n), d + off(0), d + off(1)]; };
  const [t] = idx(c[2]), [, a, b] = idx(t); for (let i = a; i < b;) { const x = c[i]; if (x === 12) { if (c[i + 1] === 30) return true; i += 2; } else if (x === 28) i += 3; else if (x === 29) i += 5; else if (x === 30) { i++; while ((c[i] & 15) !== 15 && c[i] >> 4 !== 15) i++; i++; } else if (x >= 247 && x <= 254) i += 2; else i++; } return false;
}
