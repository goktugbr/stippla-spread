import type { Unit } from './types';
export const PER: Record<Unit, number> = { pt: 1, mm: 72 / 25.4, cm: 720 / 25.4, in: 72, px: 0.75 };
let loc = 'en-GB'; export const setNumLang = (l: string) => { loc = l; };
export const num = (v: number, dp = 2) => (Math.abs(v) < 0.5 * 10 ** -dp ? 0 : v).toLocaleString(loc, { maximumFractionDigits: dp, useGrouping: false });
export const fmt = (pt: number, u: Unit) => `${num(pt / PER[u], u === 'in' ? 4 : 2)} ${u}`;
/** "12", "12,5 mm", "210/2", "a+5" gibi girdiler; birimsiz sayı def biriminde. Geçersizse null. */
export function parse(s: string, def: Unit): number | null {
  const t = s.trim().toLowerCase().replace(/,/g, '.').replace(/["”]/g, 'in').match(/\d*\.?\d+|[-+*/()]|mm|cm|in|pt|px|[^\s]/g); if (!t) return null; let i = 0;
  const atom = (): [number, boolean] => { if (t[i] === '-') { i++; const [v, u] = atom(); return [-v, u]; } if (t[i] === '+') { i++; return atom(); } if (t[i] === '(') { i++; const r = sum(); if (t[i++] !== ')') throw 0; return r; } const v = parseFloat(t[i++]); if (Number.isNaN(v)) throw 0; const u = t[i] as Unit; if (u in PER) { i++; return [v * PER[u], true]; } return [v, false]; };
  const prod = (): [number, boolean] => { let [a, u] = atom(); while (t[i] === '*' || t[i] === '/') { const o = t[i++], [b, w] = atom(); a = o === '*' ? a * b : a / b; u ||= w; } return [a, u]; };
  const sum = (): [number, boolean] => { let [a, u] = prod(); while (t[i] === '+' || t[i] === '-') { const o = t[i++], [b, w] = prod(); if (u !== w) { if (!u) a *= PER[def]; } const bb = u !== w && !w ? b * PER[def] : b; a = o === '+' ? a + bb : a - bb; u ||= w; } return [a, u]; };
  try { const [v, u] = sum(); if (i < t.length || !Number.isFinite(v)) return null; return u ? v : v * PER[def]; } catch { return null; }
}
