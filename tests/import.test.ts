import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { unpackIndd } from '../src/indd';
import { insert, merge, mkTable, nextCell, remove, setEdge, unmerge } from '../src/table';
import { moved } from '../src/idml';
import { mkDoc, mkItem } from '../src/doc';
import { names } from '../src/templates';
test('indd okuyucusu dışarıya bağlı değil ve bozuk dosyada hata metni verir', async () => {
  const m = await WebAssembly.compile(readFileSync(new URL('../src/wasm/indd.wasm', import.meta.url))); expect(WebAssembly.Module.imports(m)).toEqual([]);
  const x = (await WebAssembly.instantiate(m, {})).exports as unknown as { memory: WebAssembly.Memory; alloc(n: number): number; convert(a: number, n: number): number; output(): number }, at = x.alloc(5000); new Uint8Array(x.memory.buffer, at, 5000).fill(7);
  const n = x.convert(at, 5000); expect(n).toBeLessThan(0); expect(new TextDecoder().decode(new Uint8Array(x.memory.buffer, x.output(), -n)).length).toBeGreaterThan(3);
});
test('taşınmış klasörde bağlantı bulunur', () => { expect(moved('C:\\D\\OKUL\\site\\pafta', 'C:/D/site/pafta/img/a.jpg'.split('/'))).toEqual(['C:\\D\\OKUL\\site\\pafta\\img\\a.jpg', 'C:\\D\\OKUL\\site\\pafta\\img\\a.jpg', 'C:\\D\\site\\pafta\\img\\a.jpg']); });
test('paket ayrılır', () => { const enc = new TextEncoder(), part = (b: Uint8Array) => [...new Uint8Array(new Uint32Array([b.length]).buffer), ...b]; const r = unpackIndd(new Uint8Array([...part(enc.encode('zip')), ...part(enc.encode('bir\niki')), ...part(enc.encode('u1 u2')), ...part(new Uint8Array([255, 216]))])); expect([new TextDecoder().decode(r.idml), r.warnings, [...r.previews.keys()], r.previews.get('u2')![0]]).toEqual(['zip', ['bir', 'iki'], ['u1', 'u2'], 255]); });
test('tabloda satır, sütun, birleştirme', () => {
  const d = mkDoc({}, names(), 'tr'), it = mkItem('l', {}), T = mkTable(it.id, 90, [[null, null, null], [null, null, null]], d.ps[0].id), doc = { ...d, stories: T.stories }, t = { ...it, c: T.c };
  const g = merge(doc, t, T.c.cells[0].id, 'c')!; expect(g.c.cells[0].cs).toBe(2); expect(g.gone).toEqual([T.c.cells[1].story]);
  const i = insert({ ...doc, stories: { ...T.stories, ...g.stories } }, { ...t, c: g.c }, 'c', 1); expect(i.c.cells[0].cs).toBe(3); expect(i.c.cells.length).toBe(6); expect(remove({ ...t, c: i.c }, 'c', 0).c.cells[0].cs).toBe(2);
  expect(unmerge(doc, { ...t, c: g.c }, T.c.cells[0].id)!.c.cells.length).toBe(6); expect(nextCell(T.c, T.c.cells[2].id, 1)).toBe(T.c.cells[3]); const e = setEdge(T.c, new Set([T.c.cells[0].id]), 1, () => null); expect([e.cells[0].e[1], e.cells[1].e[3], e.cells[2].e[3] === null]).toEqual([null, null, false]);
});
