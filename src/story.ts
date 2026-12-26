// Metin düzenleme: konum, paragraflar arasında 1 karakterlik ayraçla düz bir sayıdır. Bütün işlevler yeni nesne verir.
import type { CharA, PA, Para, ParaA, Run, Story } from './types';
import { CHAR_KEYS } from './attrs';
export const plen = (p: Para) => { let n = 0; for (const r of p.runs) n += r.t.length; return n; };
export const slen = (s: Pick<Story, 'paras'>) => s.paras.reduce((n, p) => n + plen(p) + 1, -1);
export const ptext = (p: Para) => p.runs.map(r => r.t).join('');
export const stext = (s: Pick<Story, 'paras'>) => s.paras.map(ptext).join('\n');
export function locate(s: Pick<Story, 'paras'>, pos: number): { p: number; o: number; start: number } { let st = 0; for (let i = 0; i < s.paras.length; i++) { const n = plen(s.paras[i]); if (pos <= st + n || i === s.paras.length - 1) return { p: i, o: Math.max(0, Math.min(n, pos - st)), start: st }; st += n + 1; } return { p: 0, o: 0, start: 0 }; }
const same = (a: Run, b: Run) => a.cs === b.cs && JSON.stringify(a.a ?? {}) === JSON.stringify(b.a ?? {});
const tidy = (runs: Run[]): Run[] => { const out: Run[] = []; for (const r of runs) { if (!r.t) continue; const l = out.at(-1); if (l && same(l, r)) out[out.length - 1] = { ...l, t: l.t + r.t }; else out.push(r); } return out.length ? out : [{ ...(runs[0] ?? { t: '' }), t: '' }]; };
export function cut(p: Para, o: number): [Run[], Run[]] { const a: Run[] = [], b: Run[] = []; let n = 0; for (const r of p.runs) { const e = n + r.t.length; if (e <= o) a.push(r); else if (n >= o) b.push(r); else { a.push({ ...r, t: r.t.slice(0, o - n) }); b.push({ ...r, t: r.t.slice(o - n) }); } n = e; } if (!a.length) a.push({ ...p.runs[0], t: '' }); if (!b.length) b.push({ ...p.runs.at(-1)!, t: '' }); return [a, b]; }
/** Konumdaki yazının biçimi: solundaki karakter. */
export function runAt(s: Story, pos: number): Run { const l = locate(s, pos), p = s.paras[l.p]; let n = 0; for (const r of p.runs) { n += r.t.length; if (l.o <= n && (l.o > 0 || n > 0)) return r; } return p.runs.at(-1)!; }
/** [a, b) aralığını paragraf parçaları olarak verir (kopyalama). */
export function slice(s: Story, a: number, b: number): Para[] { const A = locate(s, a), B = locate(s, b), out: Para[] = []; for (let i = A.p; i <= B.p; i++) { let p = s.paras[i]; if (i === B.p) p = { ...p, runs: tidy(cut(p, B.o)[0]) }; if (i === A.p) p = { ...p, runs: tidy(cut(p, A.o)[1]) }; out.push(p); } return out; }
export function remove(s: Story, a: number, b: number): Story { if (a >= b) return s; const A = locate(s, a), B = locate(s, b), pa = s.paras[A.p]; const m: Para = { ...pa, runs: tidy([...cut(pa, A.o)[0], ...cut(s.paras[B.p], B.o)[1]]) }; return { ...s, paras: [...s.paras.slice(0, A.p), m, ...s.paras.slice(B.p + 1)] }; }
export function insertParas(s: Story, pos: number, ps: Para[], plain = false): { s: Story; end: number } {
  if (!ps.length) return { s, end: pos }; const L = locate(s, pos), p = s.paras[L.p], [a, b] = cut(p, L.o), n = ps.reduce((x, q) => x + plen(q) + 1, -1), sty = (q: Para): Para => { if (!plain) return q; const { a: x, ...r } = p; if (!x) return { ...r, runs: q.runs }; const { brk: _, ...y } = x; return { ...r, a: y, runs: q.runs }; }; let mid: Para[];
  if (ps.length === 1) mid = [{ ...p, runs: tidy([...a, ...ps[0].runs, ...b]) }];
  else { const whole = L.o === 0; mid = [{ ...(whole && !plain ? ps[0] : p), runs: tidy([...a, ...ps[0].runs]) }, ...ps.slice(1, -1).map(sty), { ...(plain || plen(p) === L.o ? sty(ps.at(-1)!) : p), runs: tidy([...ps.at(-1)!.runs, ...b]) }]; }
  return { s: { ...s, paras: [...s.paras.slice(0, L.p), ...mid, ...s.paras.slice(L.p + 1)] }, end: pos + n };
}
/** Düz metin; \n yeni paragraf açar. */
export function insertText(s: Story, pos: number, text: string, like: Run = runAt(s, pos)): { s: Story; end: number } { const k = (t: string): Run => ({ ...like, t }); return insertParas(s, pos, text.replace(/\r\n?/g, '\n').split('\n').map(t => ({ s: '', runs: [k(t)] })), true); }
const clean = <T extends object>(o: T): T | undefined => { const e = Object.entries(o).filter(([, v]) => v !== undefined); return e.length ? Object.fromEntries(e) as T : undefined; };
/** Seçili karakterlere özellik ya da biçem uygular. cs '' = biçemi kaldır; undefined değer = geçersiz kılmayı kaldır. */
export function charFmt(s: Story, a: number, b: number, patch: Partial<CharA> | null, cs?: string): Story {
  const f = (r: Run): Run => { const n: Run = { ...r }; if (cs !== undefined) { if (cs) n.cs = cs; else delete n.cs; delete n.a; } if (patch) { const x = clean({ ...n.a, ...patch }); if (x) n.a = x; else delete n.a; } return n; };
  let st = 0; return { ...s, paras: s.paras.map(p => { const n = plen(p), A = a - st, B = b - st; st += n + 1; if (B < 0 || A > n || (A === n && B > n && n > 0) || (A >= B && n > 0)) return p; if (!n) return { ...p, runs: [f(p.runs[0])] }; const [x, rest] = cut(p, Math.max(0, A)), [y, z] = cut({ ...p, runs: rest }, Math.min(n, B) - Math.max(0, A)); return { ...p, runs: tidy([...x, ...y.map(r => r.t ? f(r) : r), ...z]) }; }) };
}
export function paraFmt(s: Story, a: number, b: number, patch: PA | null, style?: string, wipe = false): Story {
  const A = locate(s, a).p, B = locate(s, b).p; return { ...s, paras: s.paras.map((p, i) => { if (i < A || i > B) return p; let x: PA = style !== undefined && wipe ? {} : { ...p.a }; if (patch) x = { ...x, ...patch }; const n: Para = { ...p, s: style ?? p.s, a: clean(x) }; if (!n.a) delete n.a; if (style !== undefined && wipe) n.runs = tidy(p.runs.map(r => r.cs ? { t: r.t, cs: r.cs } : { t: r.t })); return n; }) };
}
export const splitAttr = (a: PA): [Partial<CharA>, Partial<ParaA>] => { const c: Record<string, unknown> = {}, p: Record<string, unknown> = {}; for (const [k, v] of Object.entries(a)) ((CHAR_KEYS as readonly string[]).includes(k) ? c : p)[k] = v; return [c, p]; };
const WORD = /[\p{L}\p{N}\p{M}_'’]/u;
export function wordAt(s: Story, pos: number): [number, number] { const l = locate(s, pos), t = ptext(s.paras[l.p]); let a = l.o, b = l.o; const w = (i: number) => WORD.test(t[i] ?? ''); if (!w(b) && w(a - 1)) b = a; const kind = w(b) || w(a - 1); if (!kind) return [l.start + a, l.start + Math.min(t.length, a + 1)]; while (a > 0 && w(a - 1)) a--; while (b < t.length && w(b)) b++; return [l.start + a, l.start + b]; }
export function wordMove(s: Story, pos: number, dir: 1 | -1): number { const t = stext(s); let i = pos; const w = (k: number) => WORD.test(t[k] ?? ''); if (dir > 0) { while (i < t.length && w(i)) i++; while (i < t.length && !w(i)) { i++; if (t[i - 1] === '\n') break; } } else { while (i > 0 && !w(i - 1)) { i--; if (t[i] === '\n') break; } while (i > 0 && w(i - 1)) i--; } return i; }
/** Bileşik karakterlerin (emoji, aksan) ortasında durmasın. */
const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
export function step(s: Story, pos: number, dir: 1 | -1): number { const l = locate(s, pos), t = ptext(s.paras[l.p]); if (dir > 0 ? l.o >= t.length : l.o <= 0) return Math.max(0, Math.min(slen(s), pos + dir)); const a = Math.max(0, l.o - 24), sub = t.slice(a, l.o + 24); let prev = 0; for (const g of seg.segment(sub)) { const e = g.index + g.segment.length; if (dir > 0 ? e > l.o - a : e >= l.o - a) return l.start + a + (dir > 0 ? e : g.index); prev = e; } return l.start + a + prev; }
