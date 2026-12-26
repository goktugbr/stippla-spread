// .stpspread: zip içinde doc.json + assets/. Yerleştirilen dosyalar belgenin içinde taşınır.
import { strFromU8, strToU8, unzipSync, zip } from 'fflate';
import type { Doc } from './types';
import { isImg } from './doc';
const round = (_: string, v: unknown) => typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v;
export const used = (d: Doc) => new Set([...d.pages, ...d.parents.flatMap(p => p.pages)].flatMap(p => p.items.flatMap(i => isImg(i) ? [i.c.asset] : [])));
export async function pack(d: Doc, bytes: Map<string, Uint8Array>): Promise<Uint8Array> { const u = used(d), files: Record<string, [Uint8Array, { level: 0 | 6 }]> = {}, assets: Doc['assets'] = {}; for (const id of u) { const b = bytes.get(id); if (d.assets[id]) assets[id] = d.assets[id]; if (b) files['assets/' + id] = [b, { level: 0 }]; } files['doc.json'] = [strToU8(JSON.stringify({ app: 'stippla-spread', ...d, assets }, round)), { level: 6 }]; return new Promise((ok, no) => zip(files, { consume: false }, (e, z) => e ? no(e) : ok(z))); }
export function unpack(data: Uint8Array): { doc: Doc; bytes: Map<string, Uint8Array> } { const z = unzipSync(data), raw = z['doc.json']; if (!raw) throw new Error('format'); const { app, ...doc } = JSON.parse(strFromU8(raw)) as Doc & { app: string }; if (app !== 'stippla-spread' || doc.v !== 1 || !doc.pages?.length) throw new Error('format'); const bytes = new Map<string, Uint8Array>(); for (const id of Object.keys(doc.assets)) if (z['assets/' + id]) bytes.set(id, z['assets/' + id]); return { doc, bytes }; }
