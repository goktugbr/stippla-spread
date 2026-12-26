// Birçok görseli bir alana dizmek: eşit hücreler ya da kırpmadan, satırları dolduran sıralar.
import type { Box } from './types';
export type Fit = 'fill' | 'fit' | 'rows';
/** ratios: en/boy. cap: her görselin altında ayrılan yer. Her sayfa için kutular verir. */
export function arrange(ratios: number[], area: Box, o: { fit: Fit; cols: number; rows: number; gap: number; cap: number }): Box[][] {
  const out: Box[][] = [], per = Math.max(1, o.cols * o.rows); for (let k = 0; k < ratios.length; k += per) { const l = ratios.slice(k, k + per).map(r => Number.isFinite(r) && r > 0 ? r : 1); out.push(o.fit === 'rows' ? rows(l, area, o) : cells(l, area, o)); } return out;
}
function cells(l: number[], A: Box, o: { fit: Fit; cols: number; rows: number; gap: number; cap: number }): Box[] {
  const w = Math.max(1, (A.w - o.gap * (o.cols - 1)) / o.cols), h = Math.max(1, (A.h - o.gap * (o.rows - 1)) / o.rows - o.cap);
  return l.map((r, i) => { const x = A.x + i % o.cols * (w + o.gap), y = A.y + Math.floor(i / o.cols) * (h + o.cap + o.gap); if (o.fit === 'fill') return { x, y, w, h }; const k = Math.min(w, h * r); return { x: x + (w - k) / 2, y: y + (h - k / r) / 2, w: k, h: k / r }; });
}
/** Görsellerin sırası bozulmadan satırlara, toplam en/boy oranları birbirine en yakın olacak biçimde bölünür. */
function rows(l: number[], A: Box, o: { rows: number; gap: number; cap: number }): Box[] {
  const n = l.length, R = Math.min(o.rows, n), sum = [0]; for (const r of l) sum.push(sum.at(-1)! + r); const goal = sum[n] / R, best = Array.from({ length: R + 1 }, () => new Array<number>(n + 1).fill(Infinity)), cut = best.map(b => b.map(() => 0)); best[0][0] = 0;
  for (let r = 1; r <= R; r++) for (let j = r; j <= n; j++) for (let i = r - 1; i < j; i++) { const c = best[r - 1][i] + (sum[j] - sum[i] - goal) ** 2; if (c < best[r][j]) { best[r][j] = c; cut[r][j] = i; } }
  const lines: [number, number][] = []; for (let r = R, j = n; r > 0; r--) { const i = cut[r][j]; lines.unshift([i, j]); j = i; }
  const hs = lines.map(([a, b]) => (A.w - o.gap * (b - a - 1)) / (sum[b] - sum[a])), room = A.h - (R - 1) * o.gap - R * o.cap, k = Math.min(1, Math.max(0.01, room / hs.reduce((a, b) => a + b, 0))); let y = A.y; const out: Box[] = [];
  lines.forEach(([a, b], r) => { const h = hs[r] * k, w = (sum[b] - sum[a]) * h + o.gap * (b - a - 1); let x = A.x + (A.w - w) / 2; for (let i = a; i < b; i++) { out.push({ x, y, w: l[i] * h, h }); x += l[i] * h + o.gap; } y += h + o.cap + o.gap; }); return out;
}
/** Hücre oranı görsellerin ortanca oranına en yakın sütun sayısı. */
export function columnsFor(ratios: number[], A: Box): number { const n = ratios.length, m = [...ratios].sort((a, b) => a - b)[n >> 1] || 1; let best = 1, bd = Infinity; for (let c = 1; c <= n; c++) { const r = A.w / c / (A.h / Math.ceil(n / c)), d = Math.abs(Math.log(r / m)) + (Math.ceil(n / c) * c - n) / n * 0.3; if (d < bd - 1e-9) { bd = d; best = c; } } return best; }
