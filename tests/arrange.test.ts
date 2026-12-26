import { expect, test } from 'vitest';
import { arrange, columnsFor } from '../src/arrange';
import { match } from '../src/match';
const A = { x: 10, y: 20, w: 300, h: 200 };
test('hücreler alanı doldurur, taşan sonraki sayfaya geçer', () => { const p = arrange([1, 2, 1, 1, 1], A, { fit: 'fill', cols: 2, rows: 2, gap: 10, cap: 0 }); expect(p.map(x => x.length)).toEqual([4, 1]); expect(p[0][3]).toEqual({ x: 165, y: 125, w: 145, h: 95 }); });
test('sıralar kırpmaz ve genişliği doldurur', () => { const r = [1.5, 0.7, 1, 2, 1.3, 0.8], p = arrange(r, { ...A, h: 2000 }, { fit: 'rows', cols: 3, rows: 2, gap: 6, cap: 12 })[0]; p.forEach((b, i) => expect(b.w / b.h).toBeCloseTo(r[i], 6)); const y = [...new Set(p.map(b => b.y))]; expect(y.length).toBe(2); for (const v of y) { const l = p.filter(b => b.y === v); expect(Math.min(...l.map(b => b.x))).toBeCloseTo(10); expect(Math.max(...l.map(b => b.x + b.w))).toBeCloseTo(310); } });
test('sütun önerisi', () => { expect(columnsFor(Array(6).fill(1), { x: 0, y: 0, w: 300, h: 200 })).toBe(3); expect(columnsFor([1], A)).toBe(1); });
test('komut arama: Türkçe harf, sözcük başı önce', () => { const c = (label: string, disabled = false) => ({ label, group: 'Nesne', disabled }); const l = [c('Kılavuz oluştur…'), c('Izgaraya diz…'), c('Alt yazı ekle…', true)]; expect(match(l, 'izgara')[0].label).toBe('Izgaraya diz…'); expect(match(l, 'olustur kilavuz').length).toBe(1); expect(match(l, '').length).toBe(2); });
